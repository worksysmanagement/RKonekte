import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireTenantUser, handleApiError } from "@/lib/auth/guard";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { resolveTabPermissions } from "@/lib/services/tab-permissions";
import { canViewTab } from "@/lib/types/roles";
import { requireSignatureRight } from "@/lib/auth/signature-rights";
import { z } from "zod";

async function requireManager(context: Awaited<ReturnType<typeof requireTenantUser>>, edit: boolean) {
  const { role, permissions } = await resolveTabPermissions(context.user, true);
  if (role !== "ORGANIZATION_ADMIN" || !canViewTab(permissions?.users, "signatures", true) ||
      (edit && permissions?.users?.edit === false)) {
    throw new AuthError("Vous ne pouvez pas gérer les droits de signature.", 403);
  }
}

export async function GET(req: NextRequest) {
  try {
    const context = await requireTenantUser();
    const { organizationId, user } = context;
    const right = req.nextUrl.searchParams.get("check");
    if (right === "authorization" || right === "leave" || right === "salary") {
      await requireSignatureRight(organizationId, user.id, right);
      return NextResponse.json({ allowed: true }, { headers: { "Cache-Control": "private, no-store" } });
    }
    await requireManager(context, false);
    const db = getSupabaseAdminClient();
    const [accounts, delegations] = await Promise.all([
      db.from("users").select("id,name,email,role,status").eq("organization_id", organizationId).order("name"),
      db.from("signature_delegations").select("*").eq("organization_id", organizationId).order("created_at", { ascending: false }),
    ]);
    if (accounts.error || delegations.error) throw new AuthError("Impossible de charger les habilitations.", 503);
    const users = accounts.data ?? [];
    const signers = (delegations.data ?? []).flatMap(d => {
      const account = users.find(u => u.id === d.user_id);
      if (!account) return [];
      return [{
        id: d.id, userId: account.id, userName: account.name, userEmail: account.email,
        role: account.role, isCurrentUser: account.id === user.id,
        status: account.status === "ACTIVE" ? d.status : "SUSPENDED",
        canSignLeaves: d.can_sign_leaves, canSignSalaryRaises: d.can_sign_salary_raises,
        canSignAuthorizations: d.can_sign_authorizations, canSignSignatureAuth: d.can_sign_signature_auth,
        signatureUrl: d.signature_url ?? null,
      }];
    });
    return NextResponse.json({
      success: true, signers,
      availableUsers: users.filter(u => u.id !== user.id && u.status === "ACTIVE" && u.role === "ORGANIZATION_ADMIN"),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

const delegationSchema = z.object({
  userId: z.string().min(1),
  canSignLeaves: z.boolean(),
  canSignSalaryRaises: z.boolean(),
  canSignAuthorizations: z.boolean(),
  canSignSignatureAuth: z.boolean(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).default("ACTIVE"),
});

export async function POST(req: NextRequest) {
  try {
    const context = await requireTenantUser();
    await requireManager(context, true);
    const { organizationId, user } = context;
    const parsed = delegationSchema.safeParse(await req.json());
    if (!parsed.success) throw new AuthError("Habilitation invalide.", 400);
    const body = parsed.data;
    if (body.userId === user.id) throw new AuthError("Vous ne pouvez pas modifier vos propres habilitations.", 403);
    const db = getSupabaseAdminClient();
    const { data: target, error } = await db.from("users").select("id").eq("organization_id", organizationId)
      .eq("id", body.userId).eq("status", "ACTIVE").eq("role", "ORGANIZATION_ADMIN").maybeSingle();
    if (error || !target) throw new AuthError("Administrateur actif introuvable.", 404);
    const now = Date.now();
    const values = {
      can_sign_leaves: body.canSignLeaves, can_sign_salary_raises: body.canSignSalaryRaises,
      can_sign_authorizations: body.canSignAuthorizations, can_sign_signature_auth: body.canSignSignatureAuth,
      status: body.status, updated_at: now,
    };
    const table = () => db.from("signature_delegations");
    const existing = await table().select("id").eq("organization_id", organizationId).eq("user_id", target.id).maybeSingle();
    if (existing.error) throw new AuthError("Impossible de vérifier la délégation.", 503);
    const query = existing.data
      ? table().update(values).eq("organization_id", organizationId).eq("id", existing.data.id)
      : table().insert({ ...values, id: "sig-" + crypto.randomUUID(), organization_id: organizationId, user_id: target.id, created_at: now });
    const saved = await query.select("id").single();
    if (saved.error || !saved.data) throw new AuthError("L’habilitation n’a pas été enregistrée.", 503);
    return NextResponse.json({ success: true, delegation: saved.data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const context = await requireTenantUser();
    await requireManager(context, true);
    const { organizationId, user } = context;
    const params = req.nextUrl.searchParams;
    const id = params.get("id");
    const reset = params.get("reset") === "true";
    if (!reset && !id) throw new AuthError("Identifiant de délégation requis.", 400);
    // L’absence de réglage donne les droits par défaut. Conserver les refus explicites.
    let query = getSupabaseAdminClient().from("signature_delegations").update({
      status: "SUSPENDED", updated_at: Date.now(),
      can_sign_leaves: false, can_sign_salary_raises: false,
      can_sign_authorizations: false, can_sign_signature_auth: false,
    })
      .eq("organization_id", organizationId).neq("user_id", user.id);
    if (id) query = query.eq("id", id);
    const { data, error } = await query.select("id");
    if (error || (!reset && !data?.length)) throw new AuthError("Impossible de révoquer cette habilitation.", 409);
    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err);
  }
}
