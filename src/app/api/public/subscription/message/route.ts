import { NextResponse } from "next/server";
import { getPlatformSubscriptionSettings } from "@/lib/services/subscriptions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getPlatformSubscriptionSettings();
    return NextResponse.json(
      { message: settings.autoMessageBody || "" },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (err) {
    console.error("Unable to load public subscription message:", err);
    return NextResponse.json(
      { error: "Impossible de charger le message d'abonnement." },
      { status: 503, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }
}
