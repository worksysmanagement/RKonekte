import { NextRequest, NextResponse } from "next/server";
import { requireTenantUser, handleApiError } from "@/lib/auth/guard";
import {
  getLeaveRequestById,
  deleteLeaveRequest,
  archiveLeaveRequestByEmployee,
} from "@/lib/services/leave-requests";
import { getAuditLogsForRequest } from "@/lib/services/audit";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { organizationId } = await requireTenantUser();
    const { id } = await params;

    const request = await getLeaveRequestById(id, organizationId);
    if (!request) {
      return NextResponse.json({ error: "Demande de congé introuvable" }, { status: 404 });
    }

    const { auditLogs, notifications } = await getAuditLogsForRequest(id, organizationId);

    return NextResponse.json({
      request,
      auditLogs,
      notifications,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { organizationId, user } = await requireTenantUser();
    const { id } = await params;

    const roleLower = (user.role || "").toLowerCase();
    const isEmployee =
      roleLower.includes("employ") ||
      roleLower.includes("collab") ||
      roleLower.includes("caissier") ||
      roleLower.includes("cashier");

    if (isEmployee) {
      const request = await getLeaveRequestById(id, organizationId);
      if (!request) {
        return NextResponse.json({ error: "Demande introuvable ou non autorisée." }, { status: 404 });
      }

      const employeeNumberMatches = Boolean(
        user.employeeNumber &&
          request.employeeNumber?.trim().toLowerCase() === user.employeeNumber.trim().toLowerCase()
      );
      const emailMatches = Boolean(
        user.email &&
          request.contactEmail?.trim().toLowerCase() === user.email.trim().toLowerCase()
      );
      if (!employeeNumberMatches && !emailMatches) {
        return NextResponse.json({ error: "Vous ne pouvez supprimer que vos propres demandes." }, { status: 404 });
      }
    }

    if (isEmployee) {
      const archived = await archiveLeaveRequestByEmployee(id, organizationId);
      if (!archived) {
        return NextResponse.json({ error: "Demande introuvable ou déjà supprimée." }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        actionTaken: "ARCHIVED_FOR_ADMIN",
        message: "Demande retirée de l'espace Direction.",
      });
    }

    const result = await deleteLeaveRequest(id, organizationId, user.id, user.name);
    return NextResponse.json({
      success: true,
      actionTaken: result.actionTaken,
      message:
        result.actionTaken === "ARCHIVED_FOR_ADMIN"
          ? "Demande retirée de l'espace administration (restée approuvée pour le collaborateur)."
          : "Demande supprimée et enregistrée comme refusée pour le collaborateur.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
