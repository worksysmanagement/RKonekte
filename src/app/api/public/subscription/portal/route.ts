import { NextRequest, NextResponse } from "next/server";
import { verifySubscriptionPortalToken } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getOrganizationSubscriptionOverview, submitSubscriptionPaymentReference } from "@/lib/services/subscriptions";
import { resolveAppOrigin } from "@/lib/notifications/email";

async function getPortalContext(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  if (!token) return null;
  return verifySubscriptionPortalToken(token);
}

export async function GET(req: NextRequest) {
  const portal = await getPortalContext(req);
  if (!portal) {
    return NextResponse.json({ error: "Ce lien de paiement est invalide ou expiré." }, { status: 401 });
  }

  try {
    const overview = await getOrganizationSubscriptionOverview(portal.organizationId);
    if (overview.organization.status !== "ACTIVE") {
      return NextResponse.json({ error: "Le compte de cette entreprise n'est pas actif." }, { status: 403 });
    }

    return NextResponse.json({
      organization: {
        name: overview.organization.name,
        subscriptionExpiresAt: overview.organization.subscriptionExpiresAt,
      },
      plans: overview.plans,
      paymentAccounts: overview.paymentAccounts,
      pendingRenewal: overview.pendingRenewal
        ? {
            durationMonths: overview.pendingRenewal.durationMonths,
            amountExpected: overview.pendingRenewal.amountExpected,
            currency: overview.pendingRenewal.currency,
            paymentMethod: overview.pendingRenewal.paymentMethod,
            paymentReference: overview.pendingRenewal.paymentReference,
            proofFileName: overview.pendingRenewal.proofFileName,
            createdAt: overview.pendingRenewal.createdAt,
          }
        : null,
    });
  } catch (err: any) {
    console.error("Subscription payment portal load failed:", err);
    return NextResponse.json({ error: "Impossible de charger les informations de paiement. Réessayez dans quelques instants." }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const portal = await getPortalContext(req);
  if (!portal) {
    return NextResponse.json({ error: "Ce lien de paiement est invalide ou expiré." }, { status: 401 });
  }

  const rateLimit = checkRateLimit(`subscription_portal:${portal.organizationId}`, 5, 300);
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "Trop de tentatives. Réessayez dans quelques minutes." }, { status: 429 });
  }

  try {
    const body = await req.json();
    const overview = await getOrganizationSubscriptionOverview(portal.organizationId);
    if (overview.organization.status !== "ACTIVE") {
      return NextResponse.json({ error: "Le compte de cette entreprise n'est pas actif." }, { status: 403 });
    }

    const durationMonths = Number(body.durationMonths);
    if (!overview.plans.some((plan) => plan.durationMonths === durationMonths)) {
      return NextResponse.json({ error: "Veuillez choisir un plan valide." }, { status: 400 });
    }
    const paymentMethod = String(body.paymentMethod || "").trim();
    if (!overview.paymentAccounts.some((account) => account.label === paymentMethod)) {
      return NextResponse.json({ error: "Veuillez choisir un moyen de paiement disponible." }, { status: 400 });
    }

    const renewal = await submitSubscriptionPaymentReference({
      organizationId: portal.organizationId,
      durationMonths,
      paymentMethod,
      paymentReference: body.paymentReference ? String(body.paymentReference) : null,
      payerCompanyName: portal.organizationName,
      proofDataUrl: body.proofDataUrl ? String(body.proofDataUrl) : null,
      proofFileName: body.proofFileName ? String(body.proofFileName) : null,
      userId: portal.userId,
      userName: portal.userName,
      userEmail: portal.userEmail,
      origin: resolveAppOrigin(req.headers),
    });

    return NextResponse.json({
      success: true,
      message: "Votre demande et votre preuve de paiement ont été envoyées à RKonekte pour vérification manuelle.",
      renewal: {
        id: renewal.id,
        durationMonths: renewal.durationMonths,
        amountExpected: renewal.amountExpected,
        currency: renewal.currency,
        paymentMethod: renewal.paymentMethod,
        status: renewal.status,
      },
    });
  } catch (err: any) {
    console.error("Subscription payment portal submission failed:", err);
    return NextResponse.json(
      { error: err?.message || "Impossible d'envoyer votre demande de paiement." },
      { status: 400 }
    );
  }
}
