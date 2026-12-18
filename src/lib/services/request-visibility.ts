import { createHash } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type Kind = "LEAVE" | "SIGNATURE";

export async function hideRequest(org: string, user: string, kind: Kind, id: string) {
  if (!user) throw new Error("Compte manquant.");
  const db = getSupabaseAdminClient();
  const table = kind === "LEAVE" ? "leave_requests" : "signature_authorization_requests";
  const { data, error } = await db.from(table).select("id")
    .eq("organization_id", org).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return false;

  // Une seule entrée par compte et demande, même en cas de double clic.
  const key = createHash("sha256").update(JSON.stringify([org, user, kind, id])).digest("hex");
  const { error: writeError } = await db.from("audit_logs").upsert({
    id: `hidden-${key}`,
    organization_id: org,
    user_id: user,
    action: `${kind}_HIDDEN`,
    metadata: JSON.stringify({ requestId: id }),
    created_at: Date.now(),
  }, { onConflict: "id", ignoreDuplicates: true });
  if (writeError) throw writeError;
  return true;
}

export async function hiddenRequestIds(org: string, user: string, kind: Kind) {
  if (!user) throw new Error("Compte manquant.");
  const db = getSupabaseAdminClient();
  const ids = new Set<string>();
  const size = 500;
  for (let start = 0; ; start += size) {
    const { data, error } = await db.from("audit_logs").select("metadata")
      .eq("organization_id", org).eq("user_id", user).eq("action", `${kind}_HIDDEN`)
      .order("id").range(start, start + size - 1);
    if (error) throw error;
    for (const row of data ?? []) ids.add(JSON.parse(row.metadata).requestId);
    if (!data || data.length < size) return ids;
  }
}
