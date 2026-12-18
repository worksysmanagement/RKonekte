import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST, DELETE } from "@/app/api/admin/signatures/route";
import { requireSignatureRight } from "@/lib/auth/signature-rights";

const db = vi.hoisted(() => ({
  users: [{ organization_id: "tenant", id: "b", role: "ORGANIZATION_ADMIN", status: "ACTIVE" }],
  signature_delegations: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/auth/guard", () => ({
  requireTenantUser: async () => ({ organizationId: "tenant", user: { id: "a" } }),
  AuthError: class extends Error {},
  handleApiError: (err: Error) => { throw err; },
}));
vi.mock("@/lib/services/tab-permissions", () => ({
  resolveTabPermissions: async () => ({ role: "ORGANIZATION_ADMIN" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: () => ({
    from(table: keyof typeof db) {
      let rows: Record<string, unknown>[] = db[table];
      let changes: Record<string, unknown> | undefined;
      return {
        eq(key: string, value: string) { rows = rows.filter(r => r[key] === value); return this; },
        neq(key: string, value: string) { rows = rows.filter(r => r[key] !== value); return this; },
        insert(row: Record<string, unknown>) { db.signature_delegations.push(row); rows = [row]; return this; },
        update(fields: Record<string, unknown>) { changes = fields; return this; },
        select() {
          if (changes) {
            for (const row of rows) Object.assign(row, changes);
            return { data: rows, single: () => ({ data: rows[0] }) };
          }
          return this;
        },
        maybeSingle() { return { data: rows[0] ?? null }; },
        single() {
          if (changes) Object.assign(rows[0], changes);
          return { data: rows[0] };
        },
      };
    },
  }),
}));

it("enregistre, modifie et révoque les droits d’un autre compte", async () => {
  const save = (grant: boolean) => POST(new NextRequest("https://example.test/api", {
    method: "POST",
    body: JSON.stringify({
      userId: "b", canSignSignatureAuth: grant, canSignLeaves: !grant,
      canSignSalaryRaises: false, canSignAuthorizations: false,
    }),
  }));
  const rights = ["leave", "salary", "authorization", "spending"] as const;
  for (const right of rights) {
    await expect(requireSignatureRight("tenant", "b", right)).resolves.toBeUndefined();
  }
  const empty = await POST(new NextRequest("https://example.test/api", {
    method: "POST",
    body: JSON.stringify({
      userId: "b", canSignSignatureAuth: false, canSignLeaves: false,
      canSignSalaryRaises: false, canSignAuthorizations: false,
    }),
  }));
  expect(empty.status).toBe(200);
  for (const right of rights) {
    await expect(requireSignatureRight("tenant", "b", right)).rejects.toThrow();
  }
  const result = await save(true);
  const { delegation } = await result.json();
  await expect(requireSignatureRight("tenant", "b", "authorization")).resolves.toBeUndefined();
  await expect(requireSignatureRight("tenant", "b", "leave")).rejects.toThrow();
  await save(false);
  expect(db.signature_delegations).toHaveLength(1);
  await expect(requireSignatureRight("tenant", "b", "authorization")).rejects.toThrow();
  await expect(requireSignatureRight("tenant", "b", "leave")).resolves.toBeUndefined();
  const removed = await DELETE(new NextRequest("https://example.test/api?id=" + delegation.id, { method: "DELETE" }));
  expect(removed.status).toBe(200);
  await expect(requireSignatureRight("tenant", "b", "leave")).rejects.toThrow();
});
