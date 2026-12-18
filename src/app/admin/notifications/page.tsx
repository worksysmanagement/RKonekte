"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { Check, CheckCheck, Search, Trash2 } from "lucide-react";
import { showSystemToast } from "@/components/ui/SystemToast";

import { useNotifications, type NotificationItem } from "@/components/admin/NotificationContext";

// Silhouettes sur une grille de 20 unités, avec découpes en transparence.
const categories = {
  LEAVE: ["Congés", "M5 1h2v2h6V1h2v2h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h1z M4 8v8h12V8z M6 10h3v3H6z"],
  SIGNATURE: ["Signatures", "M14 1l5 5-2 2-5-5z M11 4l5 5-2 6-10 3 5-5a1.8 1.8 0 1 0-1-1l-5 5 2-10z"],
  EXCHANGE: ["Échanges administratifs", "M4 3h12l3 9v4a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-4z M5.4 5l-2 6H8a2 2 0 0 0 4 0h4.6l-2-6z"],
  FINANCIAL: ["Opérations financières", "M10 1l9 5v1H1V6z M3 9h3v6H3z M8.5 9h3v6h-3z M14 9h3v6h-3z M1 16.5h18v2H1z"],
  SYSTEM: ["Abonnement et système", "M9 1h2v2a6 6 0 0 1 5 6v3l2 3H2l2-3V9a6 6 0 0 1 5-6z M8 16.5h4a2 2 0 0 1-4 0"],
  SALARY_RAISE: ["Augmentations", "M1 4h18v12H1z M7 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M3 9h2v2H3z M15 9h2v2h-2z"],
  ADMIN_ANNOUNCEMENT: ["Événements", "M1 7h5l10-5v15L6 12H1z M3 13h3l2 5H5z M17.5 7a3 3 0 0 1 0 5z"],
  HR_DECISION: ["Décisions RH", "M3 1h9l5 5v13H3z M11 2.5V7h4.5z M5 12l4 4 6-6-1.4-1.4L9 13.2l-2.6-2.6z"],
} as const;

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export default function AdminNotificationsPage() {
  const { notifications, loading, currentUserRole, markAllAsRead, markSingleAsRead, dismiss } = useNotifications();

  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const isEmployee =
    currentUserRole === "EMPLOYEE" ||
    currentUserRole === "COLLABORATEUR" ||
    currentUserRole === "CASHIER" ||
    currentUserRole === "CAISSIER" ||
    currentUserRole?.toLowerCase().includes("employ") ||
    currentUserRole?.toLowerCase().includes("collab") ||
    currentUserRole?.toLowerCase().includes("caissier") ||
    currentUserRole?.toLowerCase().includes("cashier") ||
    currentUserRole?.toLowerCase().includes("operat");

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => n.unread).length;
  }, [notifications]);

  const handleDeleteNotification = (n: NotificationItem) => {
    if (!confirm("Retirer cette notification de votre compte uniquement ?")) return;
    dismiss([n.id]);
    showSystemToast("Notification retirée de votre espace.");
  };

  const clearAllNotifications = () => {
    if (!confirm("Retirer toutes les notifications de votre compte uniquement ?")) return;
    dismiss(notifications.map(n => n.id));
    showSystemToast("Notifications retirées de votre espace.");
  };

  const available = (Object.keys(categories) as NotificationItem["category"][])
    .filter(key => notifications.some(n => n.category === key));
  const selectedCategory = available.find(key => key === category) ?? "";
  const query = normalize(searchQuery.trim());
  const filtered = notifications.filter(n =>
    (!unreadOnly || n.unread) &&
    (!selectedCategory || n.category === selectedCategory) &&
    (!query || normalize([n.title, n.description, n.meta, n.timestamp, categories[n.category][0]].join(" ")).includes(query))
  );

  return (
    <section className="text-[#062653]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
        <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
          {unreadCount > 0 && (
            <button onClick={markAllAsRead} className="flex cursor-pointer items-center gap-2 py-2 hover:underline">
              <CheckCheck className="size-4 text-emerald-600" /> Tout marquer comme lu
            </button>
          )}
          {!isEmployee && notifications.length > 0 && (
            <button onClick={clearAllNotifications} className="cursor-pointer py-2 text-slate-500 hover:text-red-700">
              Tout effacer
            </button>
          )}
        </div>
      </header>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-slate-200">
        <div className="flex gap-6 self-stretch">
          {[false, true].map(unread => (
            <button
              key={String(unread)}
              aria-pressed={unreadOnly === unread}
              onClick={() => setUnreadOnly(unread)}
              className={`-mb-px cursor-pointer border-b-2 py-3 text-sm font-medium ${
                unreadOnly === unread ? "border-[#062653] text-[#062653]" : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {unread ? "Non lues" : "Toutes"}
              <span className="ml-2 text-xs tabular-nums text-slate-500">{unread ? unreadCount : notifications.length}</span>
            </button>
          ))}
        </div>
        <div className="order-first flex w-full flex-col gap-2 sm:flex-row lg:order-last lg:mb-3 lg:w-auto">
          <select
            aria-label="Filtrer par catégorie"
            value={selectedCategory}
            onChange={e => setCategory(e.target.value)}
            className="min-w-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="">Toutes les catégories</option>
            {available.map(key => <option key={key} value={key}>{categories[key][0]}</option>)}
          </select>
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Rechercher une notification"
              placeholder="Nom, référence, statut…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="h-full w-full min-w-0 rounded-md border border-slate-200 py-2 pl-9 pr-3 text-xs lg:w-60"
            />
          </label>
        </div>
      </div>

      {loading || !filtered.length ? (
        <div role="status" className="py-16 text-center text-sm text-slate-500">
          {loading ? "Chargement…" : !notifications.length ? "Aucune notification" :
            query || selectedCategory ? "Aucun résultat pour ces filtres" : "Toutes les notifications ont été lues."}
          {!loading && (query || selectedCategory) && (
            <button
              onClick={() => { setCategory(""); setSearchQuery(""); setUnreadOnly(false); }}
              className="mx-auto mt-3 block cursor-pointer text-xs text-emerald-700 underline"
            >
              Réinitialiser les filtres
            </button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {filtered.map(n => {
            const [label, iconPath] = categories[n.category];
            return (
              <li key={n.id} className="group flex items-center gap-2 py-3 pr-1 hover:bg-slate-50 sm:gap-5 sm:py-4">
                <Link
                  href={n.link}
                  onClick={() => markSingleAsRead(n.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4"
                >
                  <span className="flex w-2 shrink-0 justify-center">
                    {n.unread && <span className="size-1.5 rounded-full bg-[#FF7900]" />}
                    <span className="sr-only">{n.unread ? "Non lue" : "Lue"}</span>
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"
                    className={`size-[18px] shrink-0 ${n.unread ? "text-[#254568]" : "text-slate-400"}`}>
                    <path fillRule="evenodd" d={iconPath} />
                  </svg>
                  <div className="min-w-0 flex-1">
                    <p className={`break-words text-sm group-hover:underline ${n.unread ? "font-semibold" : "font-normal text-slate-700"}`}>
                      {n.title}
                    </p>
                    <p className="mt-1 break-words text-xs leading-5 text-slate-500" title={n.description}>
                      {n.description}
                    </p>
                    <span className="mt-1 block text-[11px] text-slate-500 sm:hidden">{n.timestamp}</span>
                  </div>
                  <span className="hidden text-xs tabular-nums text-slate-500 sm:block">{n.timestamp}</span>
                </Link>
                <div className="flex w-16 shrink-0 items-center justify-end">
                  {n.unread && (
                    <button
                      title="Marquer comme lue"
                      aria-label={`Marquer comme lue — ${n.title}`}
                      onClick={() => markSingleAsRead(n.id)}
                      className="cursor-pointer rounded-md p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                    >
                      <Check className="size-4" />
                    </button>
                  )}
                  <button
                    title="Retirer la notification"
                    aria-label={`Retirer — ${label} — ${n.title}`}
                    onClick={() => handleDeleteNotification(n)}
                    className="cursor-pointer rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
