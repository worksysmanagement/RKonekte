import { salaryAmount } from "@/lib/utils/salary-amount";
import { requireSignatureRight } from "@/lib/auth/signature-rights";
import { NextRequest, NextResponse } from "next/server";
import { requireTenantUser, handleApiError } from "@/lib/auth/guard";
import {
  listSalaryAdjustments,
  createSalaryAdjustment,
} from "@/lib/services/salary-adjustments";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const { organizationId, user } = await requireTenantUser();

    // Check if user has permission to view salary revisions (Admin/Secretary only by default)
    const isEmployee =
      user.role === "EMPLOYEE" ||
      user.role === "COLLABORATEUR" ||
      user.role === "CASHIER" ||
      user.role === "CAISSIER";

    if (isEmployee) {
      return NextResponse.json(
        { error: "Accès non autorisé. La gestion salariale est réservée aux administrateurs." },
        { status: 403 }
      );
    }

    const adjustments = await listSalaryAdjustments(organizationId);
    return NextResponse.json(
      { success: true, adjustments },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { organizationId, user } = await requireTenantUser();

    const isEmployee =
      user.role === "EMPLOYEE" ||
      user.role === "COLLABORATEUR" ||
      user.role === "CASHIER" ||
      user.role === "CAISSIER";

    if (isEmployee) {
      return NextResponse.json(
        { error: "Action interdite : seuls les administrateurs peuvent attribuer ou réviser un salaire." },
        { status: 403 }
      );
    }

    const body = await req.json();
    await requireSignatureRight(organizationId, user.id, "salary");

    if (!body.employeeName || !body.employeeNumber) {
      return NextResponse.json(
        { error: "Le nom et le matricule de l'employé sont obligatoires." },
        { status: 400 }
      );
    }

    const salary = salaryAmount(body.newSalary);
    const previous = salaryAmount(body.previousSalary || "0");
    if (salary === null || salary <= 0 || previous === null) {
      return NextResponse.json(
        { error: "Vérifiez les montants. Le nouveau salaire doit être supérieur à zéro." },
        { status: 400 }
      );
    }

    if (!["USD", "HTG"].includes(body.currency) || !/^\d{4}-\d{2}-\d{2}$/.test(body.effectiveDate) ||
        !Number.isFinite(Date.parse(body.effectiveDate)) ||
        new Date(body.effectiveDate).toISOString().slice(0, 10) !== body.effectiveDate) {
      return NextResponse.json({ error: "Devise ou date d’effet invalide." }, { status: 400 });
    }
    if (!body.signatureDataUrl?.startsWith("data:image/")) {
      return NextResponse.json({ error: "La signature de la direction est requise." }, { status: 400 });
    }
    const attributedBy = user.name || "Direction Générale";

    if (body.sendEmail === true && (typeof body.email !== "string" || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(body.email.trim()))) {
      return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
    }
    const adjustment = await createSalaryAdjustment(
      organizationId,
      {
        employeeId: body.employeeId,
        employeeName: body.employeeName,
        employeeNumber: body.employeeNumber,
        department: body.department,
        branch: body.branch,
        companyName: body.companyName,
        email: body.email,
        previousSalary: String(previous),
        newSalary: String(salary),
        currency: body.currency || "HTG",
        effectiveDate: body.effectiveDate,
        reason: body.reason,
        signatureDataUrl: body.signatureDataUrl,
        sendEmail: body.sendEmail === true,
      },
      attributedBy
    );

    return NextResponse.json({
      success: true,
      adjustment,
      emailSent: adjustment.emailSent,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
