import { NextRequest, NextResponse } from "next/server";
import { getSession, createSubscriptionPortalToken } from "@/lib/auth/session";
import { resolveAppOrigin } from "@/lib/notifications/email";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  if (session.role !== "ORGANIZATION_ADMIN" || !session.organizationId) {
    return NextResponse.json({ error: "Accès réservé à l'administrateur de l'entreprise." }, { status: 403 });
  }

  try {
    const token = await createSubscriptionPortalToken({
      purpose: "SUBSCRIPTION_PAYMENT_PORTAL",
      organizationId: session.organizationId,
      organizationName: session.organizationName || "Mon Entreprise",
      userId: session.id,
      userName: session.name,
      userEmail: session.email,
    });
    const origin = resolveAppOrigin(req.headers);
    const portalUrl = new URL(
      `/subscription/payment?token=${encodeURIComponent(token)}`,
      origin
    );
    return NextResponse.redirect(portalUrl);
  } catch (err) {
    console.error("Unable to create subscription payment portal link:", err);
    return NextResponse.json({ error: "Impossible d'ouvrir le formulaire de paiement." }, { status: 500 });
  }
}
