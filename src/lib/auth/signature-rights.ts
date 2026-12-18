import { AuthError } from "@/lib/auth/guard";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { canViewTab, type TabPermission } from "@/lib/types/roles";

const rights = {
  leave: ["can_sign_leaves", "requests", "leaves"],
  salary: ["can_sign_salary_raises", "requests", "salary_raise"],
  authorization: ["can_sign_signature_auth", "requests", "signature_auth"],
  spending: ["can_sign_authorizations", "financial_ops", "accounts"],
} as const;

export type SignatureRight = keyof typeof rights;

export async function requireSignatureRight(org: string, userId: string, right: SignatureRight) {
  const db = getSupabaseAdminClient();
  const [column, section, tab] = rights[right];
  const [account, delegation] = await Promise.all([
    db.from("users").select("role,status,permissions").eq("organization_id", org).eq("id", userId).maybeSingle(),
    db.from("signature_delegations").select("status,can_sign_leaves,can_sign_salary_raises,can_sign_signature_auth,can_sign_authorizations")
      .eq("organization_id", org).eq("user_id", userId).maybeSingle(),
  ]);
  if (account.error || delegation.error) {
    throw new AuthError("Impossible de vérifier vos droits de signature. Réessayez.", 503);
  }
  const user = account.data;
  let permissions: Record<string, TabPermission> | null;
  try {
    const raw = user?.permissions;
    permissions = typeof raw === "string" ? JSON.parse(raw.trim() || "null") : raw;
  } catch {
    throw new AuthError("Impossible de vérifier les accès du compte.", 503);
  }
  if (user?.status !== "ACTIVE" || user.role !== "ORGANIZATION_ADMIN" ||
      !canViewTab(permissions?.[section], tab, true) ||
      (delegation.data != null && (delegation.data.status !== "ACTIVE" || delegation.data[column] !== true))) {
    throw new AuthError(right === "spending"
      ? "Vous n’êtes pas autorisé à valider ce décaissement."
      : right === "authorization"
        ? "Vous pouvez consulter ce document, mais vous n’êtes pas autorisé à le signer ni à refuser la demande."
        : "Vous n’êtes pas autorisé à signer ce document.", 403, "SIGNATURE_FORBIDDEN");
  }
}
