import { NextResponse } from "next/server";
import { handleApiError, requireAuth, requireTenantUser } from "@/lib/auth/guard";
import { resolveTabPermissions } from "@/lib/services/tab-permissions";

export async function GET() {
  try {
    const authSession = await requireAuth();
    let session = authSession;
    if (authSession.role !== "SUPER_ADMIN") {
      const tenant = await requireTenantUser();
      session = tenant.user;
    }

    return NextResponse.json(await resolveTabPermissions(session));
  } catch (err) {
    return handleApiError(err);
  }
}
