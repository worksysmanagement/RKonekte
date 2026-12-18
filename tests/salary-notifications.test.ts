import { afterEach, expect, it, vi } from "vitest";
import { sendWhatsAppMessage } from "@/lib/notifications/whatsapp";
import { sendEmail } from "@/lib/notifications/email";

const sendMail = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));
const mail = { to: "person@example.invalid", subject: "Test", html: "Test", resendOnly: true };
const message = { toPhone: "+50900000000", messageText: "Test" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("ne considère pas un lien WhatsApp comme un envoi", async () => {
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "");
  expect((await sendWhatsAppMessage(message)).success).toBe(false);
});

it("exige une référence de prise en charge WhatsApp", async () => {
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "fake");
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "test");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ messages: [{ id: "wa123" }] })));
  expect((await sendWhatsAppMessage(message)).success).toBe(false);
  expect(await sendWhatsAppMessage(message)).toMatchObject({ success: true, messageId: "wa123" });
});

it("utilise Resend pour les salaires sans basculer sur SMTP", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: "mail123" }))
    .mockResolvedValueOnce(Response.json({ message: "restricted" }, { status: 403 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("RESEND_API_KEY", "fake");
  vi.stubEnv("RESEND_FROM", "onboarding@resend.dev");
  vi.stubEnv("SMTP_HOST", "smtp.example.invalid");
  vi.stubEnv("SMTP_USER", "user@example.invalid");
  vi.stubEnv("SMTP_PASS", "fake");
  expect(await sendEmail(mail)).toMatchObject({ success: true, id: "mail123" });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual([mail.to]);
  expect((await sendEmail(mail)).success).toBe(false);
  vi.stubEnv("RESEND_API_KEY", "");
  expect((await sendEmail(mail)).success).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(sendMail).not.toHaveBeenCalled();
});
