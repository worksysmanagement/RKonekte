import { requireSignatureRight } from "@/lib/auth/signature-rights";
import { hideRequest } from "@/lib/services/request-visibility";
import { NextRequest, NextResponse } from "next/server";
import { requireTenantUser, handleApiError } from "@/lib/auth/guard";
import {
  getSignatureAuthPdfUrl,
  listSignatureAuthRequests,
  updateSignatureAuthRequest,
  deleteSignatureAuthRequest,
} from "@/lib/services/signature-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const { user, organizationId } = await requireTenantUser();
    const resolvedParams = await Promise.resolve(context.params);
    const id = resolvedParams?.id ? decodeURIComponent(resolvedParams.id) : "";
    if (!id) return NextResponse.json({ error: "Identifiant manquant." }, { status: 400 });

    const roleLower = (user.role || "").toLowerCase();
    const isEmployee =
      roleLower.includes("employ") ||
      roleLower.includes("collab") ||
      roleLower.includes("caissier") ||
      roleLower.includes("cashier");
    if (isEmployee) {
      const ownedRequests = await listSignatureAuthRequests(organizationId, {
        employeeNumber: user.employeeNumber,
        applicantName: user.name,
      });
      if (!ownedRequests.some((request) => request.id === id)) {
        return NextResponse.json({ error: "Demande introuvable ou non autorisée." }, { status: 404 });
      }
    }

    const pdfUrl = await getSignatureAuthPdfUrl(id, organizationId);
    if (!pdfUrl) return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
    return NextResponse.json({ success: true, pdfUrl }, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const { user: session, organizationId } = await requireTenantUser();
    const { id } = await context.params;
    const body = await req.json();
    if (body.status !== "APPROVED" && body.status !== "REJECTED") {
      return NextResponse.json({ error: "Décision invalide." }, { status: 400 });
    }
    const approving = body.status === "APPROVED";
    await requireSignatureRight(organizationId, session.id, "authorization");
    if (approving) {
      if (!body.signatureUrl || !body.pdfUrl?.startsWith("data:application/pdf")) {
        return NextResponse.json({ error: "Signature et PDF signé requis." }, { status: 400 });
      }
    }
    const { data: current, error } = await getSupabaseAdminClient()
      .from("signature_authorization_requests")
      .select("status,owner:request_data->>applicantUserId,employee:request_data->>employeeNumber")
      .eq("organization_id", organizationId).eq("id", id).maybeSingle();
    if (error) throw error;
    if (!current || current.status !== "PENDING") {
      return NextResponse.json({ error: "Cette demande n’est plus en attente." }, { status: 409 });
    }
    if (current.owner === session.id || (!current.owner && session.employeeNumber &&
        current.employee?.trim().toLowerCase() === session.employeeNumber.trim().toLowerCase())) {
      return NextResponse.json({ error: "Vous ne pouvez pas traiter votre propre demande." }, { status: 403 });
    }
    const updates = {
      status: body.status,
      authorizedBy: session.name,
      authorizedRole: session.role,
      authorizedAt: new Date().toISOString().slice(0, 10),
      ...(approving ? { signatureUrl: body.signatureUrl, pdfUrl: body.pdfUrl } : {}),
    };

    const updated = await updateSignatureAuthRequest(id, updates, organizationId);
    if (!updated) {
      return NextResponse.json(
        { error: "Demande de signature introuvable ou non autorisée." },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, request: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const { user: session, organizationId } = await requireTenantUser();
    const roleLower = (session.role || "").toLowerCase();
    const isEmployee =
      roleLower.includes("employ") ||
      roleLower.includes("collab") ||
      roleLower.includes("caissier") ||
      roleLower.includes("cashier");

    const resolvedParams = await Promise.resolve(context.params);
    const id = resolvedParams?.id ? decodeURIComponent(resolvedParams.id) : "";

    if (!id) {
      return NextResponse.json({ error: "Identifiant manquant." }, { status: 400 });
    }

    if (isEmployee) {
      let employeeNumber = session.employeeNumber?.trim() || "";
      if (!employeeNumber && session.email) {
        const supabase = getSupabaseAdminClient();
        const { data: employee } = await supabase
          .from("employees")
          .select("employee_number")
          .eq("organization_id", organizationId)
          .ilike("email", session.email.trim())
          .maybeSingle();
        employeeNumber = employee?.employee_number?.trim() || "";
      }

      if (!employeeNumber) {
        return NextResponse.json({ error: "Impossible de relier votre compte à votre matricule." }, { status: 403 });
      }
      const normalizedEmployeeNumber = employeeNumber.toLowerCase();
      const ownedRequests = await listSignatureAuthRequests(organizationId, {
        employeeNumber,
      });
      const ownedRequest = ownedRequests.find((request) => request.id === id);
      const hasMatchingEmployeeNumber =
        ownedRequest?.employeeNumber?.trim().toLowerCase() === normalizedEmployeeNumber;
      if (!hasMatchingEmployeeNumber) {
        return NextResponse.json(
          { error: "Vous ne pouvez supprimer que vos propres demandes." },
          { status: 404 }
        );
      }
    }

    if (!isEmployee) {
      const hidden = await hideRequest(organizationId, session.id, "SIGNATURE", id);
      if (!hidden) return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
      return NextResponse.json({ success: true, actionTaken: "HIDDEN_FOR_ME" });
    }

    const deleted = await deleteSignatureAuthRequest(id, organizationId);
    if (!deleted) {
      return NextResponse.json(
        { error: "Demande de signature introuvable ou non autorisée." },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, message: "Demande supprimée avec succès." });
  } catch (err) {
    return handleApiError(err);
  }
}
