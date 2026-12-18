import { expect, it, vi } from "vitest";
import { createSalaryAdjustment } from "@/lib/services/salary-adjustments";

const send = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true, id: "email-id" }));
vi.mock("fs", () => ({ default: {
  existsSync: () => true, readFileSync: () => "[]", writeFileSync: vi.fn(),
} }));
vi.mock("@/lib/services/organizations", () => ({ getOrganizationById: vi.fn() }));
vi.mock("@/lib/notifications/email", () => ({
  sendEmail: send, generateSalaryRevisionEmail: () => ({ subject: "Test", html: "Test" }),
}));

it.each([undefined, false, true])("envoi automatique uniquement sur demande explicite (%s)", async sendEmail => {
  send.mockClear();
  const item = await createSalaryAdjustment("org", {
    employeeName: "Test", employeeNumber: "001", companyName: "Test",
    previousSalary: "100", newSalary: "120", email: "test@example.invalid", sendEmail,
  }, "Admin");
  expect(send).toHaveBeenCalledTimes(sendEmail ? 1 : 0);
  expect(item.emailSent).toBe(sendEmail === true);
  expect(item.email).toBe(sendEmail ? "test@example.invalid" : undefined);
});

it("garde les diagnostics d’envoi côté serveur", async () => {
  send.mockResolvedValueOnce({ success: false, error: "SMTP EAUTH 535" });
  const item = await createSalaryAdjustment("org", {
    employeeName: "Test", employeeNumber: "001", companyName: "Test",
    previousSalary: "100", newSalary: "120", email: "test@example.invalid", sendEmail: true,
  }, "Admin");
  expect(item.emailSent).toBe(false);
  expect(item).not.toHaveProperty("emailError");
  expect(item).not.toHaveProperty("emailMessageId");
});
