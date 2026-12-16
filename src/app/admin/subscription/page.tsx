import { redirect } from "next/navigation";
import { getSession, createSubscriptionPortalToken } from "@/lib/auth/session";

export default async function AdminSubscriptionRedirectPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "ORGANIZATION_ADMIN" || !session.organizationId) {
    redirect("/admin/dashboard");
  }

  const token = await createSubscriptionPortalToken({
    purpose: "SUBSCRIPTION_PAYMENT_PORTAL",
    organizationId: session.organizationId,
    organizationName: session.organizationName || "Mon Entreprise",
    userId: session.id,
    userName: session.name,
    userEmail: session.email,
  });

  redirect(`/subscription/payment?token=${encodeURIComponent(token)}`);
}
