import { createHash } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

export type NotificationState = { read: string[]; dismissed: string[] };

export async function getNotificationState(org: string, user: string): Promise<NotificationState> {
  const db = getSupabaseAdminClient();
  const result: NotificationState = { read: [], dismissed: [] };
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await db.from("audit_logs").select("action,metadata")
      .eq("organization_id", org).eq("user_id", user)
      .in("action", ["NOTIFICATION_READ", "NOTIFICATION_DISMISSED"])
      .order("id").range(offset, offset + size - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      const kind = row.action === "NOTIFICATION_READ" ? "read" : "dismissed";
      result[kind].push(JSON.parse(row.metadata).notificationId);
    }
    if (!data || data.length < size) return result;
  }
}

export async function saveNotificationState(org: string, user: string, kind: keyof NotificationState, ids: string[]) {
  const rows = [...new Set(ids)].map(notificationId => ({
    id: "notification-" + createHash("sha256").update(JSON.stringify([org, user, kind, notificationId])).digest("hex"),
    organization_id: org,
    user_id: user,
    action: kind === "read" ? "NOTIFICATION_READ" : "NOTIFICATION_DISMISSED",
    metadata: JSON.stringify({ notificationId }),
    created_at: Date.now(),
  }));
  const { error } = await getSupabaseAdminClient().from("audit_logs")
    .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw error;
}
