import { z } from "zod";
import { getNotificationState, saveNotificationState } from "@/lib/services/notification-state";
import { NextResponse } from "next/server";
import { requireTenantUser, handleApiError } from "@/lib/auth/guard";
import { resolveTabPermissions } from "@/lib/services/tab-permissions";
import { hiddenRequestIds } from "@/lib/services/request-visibility";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isEmployeeRole } from "@/lib/services/events";
import { isUserAdminRole, listReceivedDocuments } from "@/lib/services/administrative-exchanges";
import { canViewTab } from "@/lib/types/roles";

type Alert = {
  id: string;
  category: "LEAVE" | "SIGNATURE" | "EXCHANGE" | "FINANCIAL";
  title: string;
  description: string;
  meta: string;
  link: string;
  date: string | number;
  viewed?: boolean;
};

const labels: Record<string, string> = {
  PENDING: "En attente", APPROVED: "Approuvée", REJECTED: "Refusée", CANCELLED: "Annulée",
};

export async function GET() {
  try {
    const { user, organizationId } = await requireTenantUser();
    const { role, permissions } = await resolveTabPermissions(user, true);
    const admin = !isEmployeeRole(role) && /admin|pdg/i.test(role);
    const full = role === "ORGANIZATION_ADMIN";
    const enabled = canViewTab(permissions?.notifications, "center", true);
    const events = enabled && canViewTab(permissions?.events, "calendar", true);
    const items: Alert[] = [];
    const state = enabled ? getNotificationState(organizationId, user.id).catch(error => {
      console.warn("État des notifications indisponible", error);
      return null;
    }) : null;
    const response = async () => NextResponse.json({
      state: await state,
      scope: JSON.stringify([organizationId, user.id]), role, enabled, events, items,
    }, { headers: { "Cache-Control": "private, no-store" } });
    if (!enabled || !admin) return await response();

    const db = getSupabaseAdminClient();
    const jobs: Promise<void>[] = [];
    if (canViewTab(permissions?.requests, "leaves", true)) jobs.push((async () => {
      const [{ data, error }, hidden] = await Promise.all([
        db.from("leave_requests")
          .select("id,first_name,last_name,status,submitted_at,decided_at,request_number")
          .eq("organization_id", organizationId)
          .or("decision_comment.is.null,decision_comment.not.ilike.%[ADMIN_ARCHIVED]%")
          .order("submitted_at", { ascending: false }),
        hiddenRequestIds(organizationId, user.id, "LEAVE"),
      ]);
      if (error) throw error;
      for (const r of data ?? []) {
        if (hidden.has(r.id)) continue;
        const status = labels[r.status] ?? r.status;
        items.push({
          id: `leave-${r.id}-${r.status}`, category: "LEAVE",
          title: `Demande de congé — ${r.first_name} ${r.last_name}`,
          description: `${r.request_number} • ${status}`, meta: status,
          date: r.decided_at || r.submitted_at, link: `/admin/requests/${encodeURIComponent(r.id)}`,
        });
      }
    })());

    if (canViewTab(permissions?.requests, "signature_auth", true)) jobs.push((async () => {
      const [{ data, error }, hidden] = await Promise.all([
        db.from("signature_authorization_requests")
          .select("id,status,created_at,applicant:request_data->>applicantName,decision:request_data->>authorizedAt")
          .eq("organization_id", organizationId).order("created_at", { ascending: false }),
        hiddenRequestIds(organizationId, user.id, "SIGNATURE"),
      ]);
      if (error) throw error;
      for (const r of data ?? []) {
        if (hidden.has(r.id)) continue;
        const status = r.status === "APPROVED" ? "Signée et autorisée" :
          r.status === "PENDING" ? "À signer" : labels[r.status] ?? r.status;
        items.push({
          id: `signature-${r.id}-${r.status}`, category: "SIGNATURE",
          title: `Signature d’autorisation — ${r.applicant || r.id}`,
          description: `${r.id} • ${status}`, meta: `${status} • ${r.id}`,
          date: r.decision || r.created_at, link: "/admin/requests/signature-auth",
        });
      }
    })());

    const report = canViewTab(permissions?.financial_ops, "report", full);
    const accounts = (full || permissions?.financial_ops?.create) && canViewTab(permissions?.financial_ops, "accounts", full);
    if (report || accounts) jobs.push((async () => {
      const { data, error } = await db.from("bank_transactions")
        .select("id,type,amount,currency,account_name,bank_name,reference_number,created_at")
        .eq("organization_id", organizationId).in("type", ["DEPOSIT", "WITHDRAWAL"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      for (const t of data ?? []) {
        const operation = t.type === "DEPOSIT" ? "Dépôt" : "Retrait";
        items.push({
          id: `tx-${t.id}`, category: "FINANCIAL",
          title: `${operation} effectué — ${Number(t.amount).toLocaleString("fr-FR")} ${t.currency}`,
          description: `${t.reference_number || t.id} • ${t.bank_name} • ${t.account_name}`,
          meta: t.account_name || operation, date: t.created_at,
          link: `/admin/financial-operations?tab=${report ? "report" : "accounts"}`,
        });
      }
    })());

    if (isUserAdminRole(role) && canViewTab(permissions?.broadcast, "exchanges", full)) jobs.push((async () => {
      const documents = await listReceivedDocuments(organizationId, user.id);
      for (const doc of documents) {
        items.push({
          viewed: doc.status === "VIEWED" || doc.viewedAt != null,
          id: `exch-${doc.documentId}`, category: "EXCHANGE",
          title: `Document reçu — ${doc.fileName}`,
          description: `Envoyé par ${doc.senderName}`,
          meta: "Échanges administratifs", date: doc.deliveredAt || doc.createdAt,
          link: `/admin/exchanges?docId=${encodeURIComponent(doc.documentId)}`,
        });
      }
    })());

    const results = await Promise.allSettled(jobs);
    for (const result of results) {
      if (result.status === "rejected") console.error("Notifications indisponibles", result.reason);
    }
    return await response();
  } catch (error) {
    return handleApiError(error);
  }
}

const updateSchema = z.object({
  scope: z.string(),
  kind: z.enum(["read", "dismissed"]),
  ids: z.array(z.string().min(1).max(512)).min(1).max(500),
});

export async function PATCH(req: Request) {
  try {
    const { user, organizationId } = await requireTenantUser();
    const payload = updateSchema.safeParse(await req.json());
    if (!payload.success) return NextResponse.json({ error: "Notifications invalides." }, { status: 400 });
    const { scope, kind, ids } = payload.data;
    if (scope !== JSON.stringify([organizationId, user.id])) {
      return NextResponse.json({ error: "La session a changé." }, { status: 403 });
    }
    await saveNotificationState(organizationId, user.id, kind, ids);
    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err);
  }
}
