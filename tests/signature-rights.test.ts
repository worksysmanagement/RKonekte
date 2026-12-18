import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireSignatureRight } from "@/lib/auth/signature-rights";
import { PATCH } from "@/app/api/admin/signature-auth/[id]/route";
import { POST } from "@/app/api/admin/signatures/route";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  rights: {} as Record<string, unknown>,
  user: { id: "signer", role: "ORGANIZATION_ADMIN", name: "Admin", status: "ACTIVE", permissions: "" },
  save: vi.fn(),
  failed: false,
}));

vi.mock("@/lib/auth/guard", () => ({
  AuthError: class extends Error {
    constructor(message: string, public statusCode: number) { super(message); }
  },
  requireTenantUser: async () => ({ user: state.user, organizationId: "org" }),
  handleApiError: (err: { message: string; statusCode: number }) =>
    Response.json({ error: err.message }, { status: err.statusCode || 500 }),
}));
vi.mock("@/lib/services/tab-permissions", () => ({
  resolveTabPermissions: async () => ({ role: state.user.role }),
}));
vi.mock("@/lib/services/signature-auth", () => ({ updateSignatureAuthRequest: state.save }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: () => ({
    from(table: string) {
      const filters: Record<string, string> = {};
      return {
        select() { return this; },
        eq(key: string, value: string) { filters[key] = value; return this; },
        async maybeSingle() {
          if (filters.organization_id !== "org") return { data: null };
          if (table === "users") return { data: filters.id === "signer" ? state.user : null };
          if (table === "signature_authorization_requests") return { data: { status: "PENDING", owner: "other" } };
          if (state.failed) return { error: new Error("offline") };
          return { data: filters.user_id === "signer" ? state.rights : null };
        },
      };
    },
  }),
}));

const request = (body: object) => new NextRequest("https://example.test/api", {
  method: "POST", body: JSON.stringify(body),
});
const approve = () => PATCH(request({
  status: "APPROVED", authorizedBy: "Autre", signatureUrl: "signature", pdfUrl: "data:application/pdf;base64,AA==",
}), { params: Promise.resolve({ id: "doc" }) });

describe("Habilitations de signature", () => {
  beforeEach(() => {
    state.save.mockReset().mockResolvedValue({ id: "doc" });
    state.rights = { status: "ACTIVE", can_sign_signature_auth: true };
    Object.assign(state.user, { status: "ACTIVE", permissions: "" });
    state.failed = false;
  });

  it("distingue les quatre pouvoirs", async () => {
    for (const [right, column] of [
      ["leave", "can_sign_leaves"], ["salary", "can_sign_salary_raises"],
      ["authorization", "can_sign_signature_auth"], ["spending", "can_sign_authorizations"],
    ] as const) {
      state.rights = { status: "ACTIVE", [column]: true };
      await expect(requireSignatureRight("org", "signer", right)).resolves.toBeUndefined();
      await expect(requireSignatureRight("org", "signer", right === "leave" ? "salary" : "leave")).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it("refuse une habilitation d’un autre compte ou d’une autre entreprise", async () => {
    await expect(requireSignatureRight("org", "other", "authorization")).rejects.toMatchObject({ statusCode: 403 });
    await expect(requireSignatureRight("other", "signer", "authorization")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuse le PDF même avec le droit achats et sans passer par le bouton", async () => {
    state.rights = { status: "ACTIVE", can_sign_authorizations: true };
    const response = await approve();
    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("pas autorisé à le signer");
    expect(state.save).not.toHaveBeenCalled();
  });

  it("exige le droit de signature PDF pour refuser la demande", async () => {
    const reject = () => PATCH(request({ status: "REJECTED" }), { params: Promise.resolve({ id: "doc" }) });
    state.rights.can_sign_signature_auth = false;
    const response = await reject();
    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("ni à refuser");
    expect(state.save).not.toHaveBeenCalled();
    state.rights.can_sign_signature_auth = true;
    expect((await reject()).status).toBe(200);
    expect(state.save).toHaveBeenCalledOnce();
  });

  it("utilise le signataire connecté et applique immédiatement la révocation", async () => {
    expect((await approve()).status).toBe(200);
    expect(state.save).toHaveBeenCalledWith("doc", expect.objectContaining({ authorizedBy: "Admin" }), "org");
    state.rights.status = "SUSPENDED";
    expect((await approve()).status).toBe(403);
    expect(state.save).toHaveBeenCalledTimes(1);
  });

  it("bloque un onglet retiré, un compte désactivé ou une vérification impossible", async () => {
    state.user.permissions = JSON.stringify({ requests: { view: false } });
    expect((await approve()).status).toBe(403);
    state.user.permissions = "";
    state.user.status = "DISABLED";
    expect((await approve()).status).toBe(403);
    state.failed = true;
    expect((await approve()).status).toBe(503);
    expect(state.save).not.toHaveBeenCalled();
  });

  it("interdit de s’accorder ses propres droits", async () => {
    const result = await POST(request({
      userId: "signer", canSignLeaves: true, canSignSalaryRaises: true,
      canSignAuthorizations: true, canSignSignatureAuth: true,
    }));
    expect(result.status).toBe(403);
  });
});
