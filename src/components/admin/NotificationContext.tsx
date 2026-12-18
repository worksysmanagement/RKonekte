"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import type { NotificationState } from "@/lib/services/notification-state";
import { showSystemToast } from "@/components/ui/SystemToast";
import type { SubscriptionStateSummary } from "@/lib/utils/subscription";

export interface NotificationItem {
  id: string;
  category: "LEAVE" | "SIGNATURE" | "FINANCIAL" | "EXCHANGE" | "SYSTEM" |
    "ADMIN_ANNOUNCEMENT" | "SALARY_RAISE" | "HR_DECISION";
  title: string;
  description: string;
  link: string;
  meta: string;
  timestamp: string;
  unread: boolean;
}

type Entry = Omit<NotificationItem, "timestamp" | "unread"> & { date: string | number; viewed?: boolean };
type Feed = { state: NotificationState | null; scope: string; role: string; enabled: boolean; events: boolean; items: Entry[] };
type CalendarEvent = {
  id: string; title: string; description?: string; date: string; startTime?: string;
  isPersonal: boolean; notifyImmediate?: boolean; audienceTargetName?: string;
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });

function epoch(value: string | number) {
  return Number(value) || Date.parse(String(value)) || 0;
}

function stored(key: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); }
  catch { return new Set(); }
}

function useFeed(active: boolean, summary: SubscriptionStateSummary | null) {
  const [feed, setFeed] = useState<Feed>();
  const [loading, setLoading] = useState(active);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!active) return;
    const poll = () => { if (!document.hidden) refresh(); };
    const sync = (event: StorageEvent) => {
      if (event.key?.startsWith("rk_notifications:")) redraw(v => v + 1);
      if (event.key?.endsWith("_last_sync")) refresh();
    };
    const names = ["rkonekte_notification_update", "rkonekte_permissions_updated", "rkonekte_signature_updated", "focus"];
    names.forEach(name => window.addEventListener(name, refresh));
    window.addEventListener("storage", sync);
    const timer = window.setInterval(poll, 30000);
    return () => {
      names.forEach(name => window.removeEventListener(name, refresh));
      window.removeEventListener("storage", sync);
      window.clearInterval(timer);
    };
  }, [active, refresh]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      let received = false;
      try {
        const res = await fetch("/api/admin/notifications", { cache: "no-store", signal });
        if (!res.ok) throw new Error("Notifications indisponibles");
        const next: Feed = await res.json();
        if (signal.aborted) return;
        received = true;
        setFeed(next);
        setLoading(false);
        if (!next.events) return;
        const calendar = await fetch("/api/admin/events", { cache: "no-store", signal });
        if (!calendar.ok) return;
        const { events }: { events: CalendarEvent[] } = await calendar.json();
        const entries = events.filter(e => !e.isPersonal && e.notifyImmediate !== false)
          .map((e): Entry => ({
            id: "ev-" + e.id, category: "ADMIN_ANNOUNCEMENT", title: e.title,
            description: [e.description, e.date, e.startTime].filter(Boolean).join(" • "),
            meta: e.audienceTargetName || "Administration", date: e.date, link: "/admin/events",
          }));
        if (!signal.aborted) setFeed({ ...next, items: [...next.items, ...entries] });
      } catch (error) {
        if (!signal.aborted) {
          console.warn(error);
          setLoading(false);
          if (!received) setFeed(undefined);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [active, revision]);

  const prefix = "rk_notifications:" + feed?.scope;
  const read = feed ? stored(prefix + ":read") : new Set<string>();
  const dismissed = feed ? stored(prefix + ":dismissed") : new Set<string>();
  feed?.state?.read.forEach(id => read.add(id));
  feed?.state?.dismissed.forEach(id => dismissed.add(id));
  const items = [...(feed?.items ?? [])];
  if (feed?.enabled && feed.role === "ORGANIZATION_ADMIN" && summary?.shouldShowCountdownBanner &&
      !summary.isExpired && !summary.isAccessBlocked) {
    const days = summary.daysRemaining ?? 0;
    items.push({
      id: `sub-${summary.subscriptionExpiresAt}-${days}`, category: "SYSTEM",
      title: days ? `Votre plan se termine dans ${days} jour(s)` : "Votre plan se termine aujourd’hui",
      description: "Contactez l’administration RKonekte pour renouveler votre abonnement.",
      meta: "Abonnement", date: Date.now(), link: "/admin/notifications",
    });
  }
  const notifications = items.filter(n => !dismissed.has(n.id))
    .sort((a, b) => epoch(b.date) - epoch(a.date) || b.id.localeCompare(a.id))
    .map(n => ({
      ...n, unread: !n.viewed && !read.has(n.id),
      timestamp: dateFormat.format(epoch(n.date)),
    }));

  function save(kind: "read" | "dismissed", ids: string[]) {
    if (!feed || !ids.length) return;
    const key = prefix + ":" + kind;
    const values = stored(key);
    ids.forEach(id => values.add(id));
    try { localStorage.setItem(key, JSON.stringify([...values])); }
    catch (error) { console.warn("Stockage des notifications indisponible", error); }
    redraw(v => v + 1);
    void (async () => {
      for (let i = 0; i < ids.length; i += 500) {
        const res = await fetch("/api/admin/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: feed.scope, kind, ids: ids.slice(i, i + 500) }),
        });
        if (!res.ok) throw new Error();
      }
      refresh();
    })().catch(() => showSystemToast("Synchronisation des notifications impossible.", "error"));
  }
  return {
    notifications, loading, enabled: !!feed?.enabled, currentUserRole: feed?.role, refresh,
    markAllAsRead: () => save("read", notifications.filter(n => n.unread).map(n => n.id)),
    markSingleAsRead: (id: string) => save("read", [id]),
    dismiss: (ids: string[]) => save("dismissed", ids),
  };
}

const Context = createContext<ReturnType<typeof useFeed> | null>(null);

export function NotificationProvider({ children, active, summary }: {
  children: React.ReactNode; active: boolean; summary: SubscriptionStateSummary | null;
}) {
  const value = useFeed(active, summary);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useNotifications() {
  const value = useContext(Context);
  if (!value) throw new Error("NotificationProvider manquant");
  return value;
}
