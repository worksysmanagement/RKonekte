import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "@/app/api/admin/notifications/route";

const state = vi.hoisted(() => ({
  user: { id: "a", role: "ORGANIZATION_ADMIN", organizationId: "org", permissions: "" },
  queried: [] as string[],
  hidden: new Set<string>(),
  viewed: new Set<string>(),
  logs: [] as Record<string, string>[],
  status: "PENDING",
}));

vi.mock("@/lib/auth/guard", () => ({
  requireTenantUser: async () => ({ user: state.user, organizationId: "org" }),
  handleApiError: (error: Error) => { throw error; },
}));
vi.mock("@/lib/services/users", () => ({ getUserById: async () => state.user }));
vi.mock("@/lib/services/roles", () => ({}));
vi.mock("@/lib/services/events", () => ({ isEmployeeRole: (role: string) => role === "EMPLOYEE" }));
vi.mock("@/lib/services/administrative-exchanges", () => ({
  isUserAdminRole: () => true,
  listReceivedDocuments: async (org: string, id: string) => {
    state.queried.push("received");
    if (org !== "org") return [];
    return [{ documentId: "d", fileName: "Rapport.pdf", senderName: "Jean", status: state.viewed.has(id) ? "VIEWED" : "DELIVERED", deliveredAt: 3 }];
  },
}));
vi.mock("@/lib/services/request-visibility", () => ({
  hiddenRequestIds: async (_org: string, id: string) => id === "a" ? state.hidden : new Set(),
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: () => ({
    from(table: string) {
      if (table === "audit_logs") {
        let rows = state.logs;
        return {
          select() { return this; },
          eq(field: string, value: string) { rows = rows.filter(r => r[field] === value); return this; },
          in() { return this; }, order() { return this; },
          range() { return { data: rows }; },
          upsert(entries: Record<string, string>[]) { state.logs.push(...entries); return {}; },
        };
      }
      state.queried.push(table);
      const rows: Record<string, object[]> = {
        leave_requests: [{ id: "l", first_name: "Anne", last_name: "Jean", status: state.status, submitted_at: 1 }],
        signature_authorization_requests: [{ id: "s", applicant: "Anne Jean", status: "APPROVED", created_at: "2026-12-18" }],
        bank_transactions: ["DEPOSIT", "WITHDRAWAL"].map(type => ({ id: type, type, amount: 10, currency: "HTG", created_at: 2 })),
      };
      let scoped = false;
      return {
        select() { return this; }, or() { return this; }, in() { return this; },
        eq(field: string, value: string) {
          if (field === "organization_id" && value === "org") scoped = true;
          return this;
        },
        order() { return { data: scoped ? rows[table] : [] }; },
      };
    },
  }),
}));

async function items() {
  const { items } = await (await GET()).json();
  return items.sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id));
}

describe("Notifications administratives", () => {
  beforeEach(() => {
    Object.assign(state.user, { id: "a", role: "ORGANIZATION_ADMIN", permissions: "" });
    state.queried = [];
    state.hidden.clear();
    state.viewed.clear();
    state.logs = [];
    state.status = "PENDING";
  });

  it("affiche les mêmes alertes pour deux destinataires qui ont les mêmes accès", async () => {
    const first = await items();
    expect(first).toHaveLength(5);
    expect(first[0].title).toContain("Rapport.pdf");
    expect(first.map((n: { id: string }) => n.id)).toEqual(expect.arrayContaining([
      "leave-l-PENDING", "signature-s-APPROVED", "tx-DEPOSIT", "tx-WITHDRAWAL",
    ]));
    state.user.id = "b";
    expect(await items()).toEqual(first);
  });

  it("garde le document dans l’historique et distingue les consultations par destinataire", async () => {
    state.viewed.add("a");
    expect(await items()).toContainEqual(expect.objectContaining({ id: "exch-d", viewed: true }));
    state.user.id = "b";
    expect(await items()).toContainEqual(expect.objectContaining({
      id: "exch-d", viewed: false, link: "/admin/exchanges?docId=d",
    }));
  });

  it("enregistre la lecture et la suppression pour le seul compte connecté", async () => {
    const update = (kind: string) => PATCH(new Request("https://example.test/api/admin/notifications", {
      method: "PATCH",
      body: JSON.stringify({ kind, ids: ["exch-d"], scope: JSON.stringify(["org", "a"]) }),
    }));
    expect((await update("read")).status).toBe(200);
    expect((await (await GET()).json()).state).toEqual({ read: ["exch-d"], dismissed: [] });
    expect((await update("dismissed")).status).toBe(200);
    expect((await (await GET()).json()).state.dismissed).toEqual(["exch-d"]);
    state.user.id = "b";
    expect((await update("dismissed")).status).toBe(403);
    expect((await (await GET()).json()).state).toEqual({ read: [], dismissed: [] });
  });

  it("ne consulte que les sources autorisées", async () => {
    state.user.permissions = JSON.stringify({
      requests: { view: true, subTabs: ["signature_auth"] },
      broadcast: { view: false }, financial_ops: { view: false },
    });
    expect(await items()).toHaveLength(1);
    expect(state.queried).toEqual(["signature_authorization_requests"]);
  });

  it("isole le retrait personnel et signale chaque changement de statut", async () => {
    state.hidden.add("l");
    expect(await items()).toHaveLength(4);
    state.user.id = "b";
    state.status = "REJECTED";
    expect(await items()).toContainEqual(expect.objectContaining({ id: "leave-l-REJECTED", meta: "Refusée" }));
  });

  it("ne renvoie aucun détail administratif sans accès au centre ou pour un employé", async () => {
    state.user.permissions = JSON.stringify({ notifications: { view: false } });
    expect(await items()).toEqual([]);
    state.user.permissions = JSON.stringify({ requests: { view: true } });
    state.user.role = "EMPLOYEE";
    expect(await items()).toEqual([]);
    expect(state.queried).toEqual([]);
  });
});
