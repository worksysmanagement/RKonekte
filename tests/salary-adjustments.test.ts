import { describe, it, expect, vi } from "vitest";
import {
  listSalaryAdjustments,
  createSalaryAdjustment,
  resendSalaryNotification,
  deleteSalaryAdjustment,
} from "@/lib/services/salary-adjustments";
vi.mock("@/lib/services/organizations", () => ({ getOrganizationById: vi.fn() }));
vi.mock("fs", () => {
  let data = "[]";
  return { default: {
    existsSync: () => true, readFileSync: () => data,
    writeFileSync: (_path: string, value: string) => { data = value; },
  } };
});
import { generateSalaryRevisionEmail } from "@/lib/notifications/email";

describe("Salary Adjustment & Notification System", () => {
  const testOrgId = "test-org-salary-101";

  it("lists existing salary adjustments", async () => {
    const list = await listSalaryAdjustments();
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeGreaterThanOrEqual(0);
  });

  it("generates structured HTML email for salary revision notification", () => {
    const { subject, html, text } = generateSalaryRevisionEmail({
      reference: "SAL-2026-003",
      employeeName: "Jean Kouassi",
      previousSalary: "50 000",
      newSalary: "70 000",
      currency: "HTG",
      effectiveDate: "2026-11-01",
      reason: "Promotion Responsable Équipe",
      decidedBy: "Direction Générale",
    });

    expect(subject).toBe("RKonekte | Mise à jour de votre rémunération");
    expect(html).toContain("SAL-2026-003");
    expect(text).toContain("SAL-2026-003");
    expect(text).toContain("70 000 HTG");
    expect(text).not.toContain("<table");
    expect(html).toContain("Jean Kouassi");
    expect(html).toContain("70 000");
    expect(html).toContain("50 000");
    expect(html).toContain("Promotion Responsable Équipe");
  });

  it("creates a new salary adjustment with email tracking only", async () => {
    const created = await createSalaryAdjustment(
      testOrgId,
      {
        employeeName: "Marc Bamba",
        employeeNumber: "TEC-888",
        department: "Réseaux",
        branch: "Succursale Delmas",
        email: "marc.bamba@example.com",
        previousSalary: "60 000",
        newSalary: "80 000",
        currency: "HTG",
        effectiveDate: "2026-11-01",
        reason: "Revalorisation annuelle",
        sendEmail: true,
      },
      "Direction Générale"
    );

    expect(created.id).toMatch(/^SAL-\d{4}-\d{3}$/);
    expect(created.employeeName).toBe("Marc Bamba");
    expect(created.newSalary).toBe("80 000");
    expect(created).not.toHaveProperty("whatsappDirectUrl");
    expect(created.emailSent).toBe(true);

    // Resend notification
    const resendRes = await resendSalaryNotification(testOrgId, created.id);
    expect(resendRes.success).toBe(true);

    // Delete
    const deleted = await deleteSalaryAdjustment(testOrgId, created.id);
    expect(deleted).toBe(true);
  });
});
