import fs from "fs";
import path from "path";
import {
  sendEmail,
  generateSalaryRevisionEmail,
} from "@/lib/notifications/email";
import { getOrganizationById } from "@/lib/services/organizations";

export interface SalaryAdjustment {
  id: string; // e.g. "SAL-2026-001"
  organizationId?: string;
  companyName?: string;
  employeeId?: string;
  employeeName: string;
  employeeNumber: string;
  department: string;
  branch: string;
  email?: string;
  previousSalary: string;
  newSalary: string;
  currency: string;
  effectiveDate: string;
  reason: string;
  attributedBy: string;
  signatureDataUrl?: string;
  createdAt: string;
  status: "APPLIED" | "PENDING";
  emailSent?: boolean;
  emailMessageId?: string;
  emailError?: string;
  lastNotifiedAt?: string;
}

export interface CreateSalaryAdjustmentInput {
  employeeId?: string;
  employeeName: string;
  employeeNumber: string;
  department?: string;
  branch?: string;
  companyName?: string;
  email?: string;
  previousSalary: string;
  newSalary: string;
  currency?: string;
  effectiveDate?: string;
  reason?: string;
  signatureDataUrl?: string;
  sendEmail?: boolean;
}

const DEFAULT_SALARY_ADJUSTMENTS: SalaryAdjustment[] = [
  {
    id: "SAL-2026-001",
    employeeName: "Alice Smith",
    employeeNumber: "TEC-001",
    department: "Développement",
    branch: "Siège Principal",
    previousSalary: "85 000",
    newSalary: "105 000",
    currency: "HTG",
    effectiveDate: "2026-04-01",
    reason: "Promotion au poste de Tech Lead et extension des responsabilités d'équipe.",
    attributedBy: "Direction Générale",
    createdAt: "2026-03-25",
    status: "APPLIED",
    emailSent: true,
  },
  {
    id: "SAL-2026-002",
    employeeName: "Jean Kouassi",
    employeeNumber: "WES-001",
    department: "Logistique",
    branch: "Succursale Delmas",
    previousSalary: "45 000",
    newSalary: "55 000",
    currency: "HTG",
    effectiveDate: "2026-04-01",
    reason: "Ajustement annuel suite à l'évaluation des performances positives.",
    attributedBy: "Direction Générale",
    createdAt: "2026-03-20",
    status: "APPLIED",
    emailSent: false,
  },
];

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "salary-adjustments.json");

let memoryCache: SalaryAdjustment[] | null = null;

function loadFromFileOrMemory(): SalaryAdjustment[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf-8");
      if (raw && raw.trim()) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            memoryCache = parsed;
            return parsed;
          }
        } catch (_) {}
      }
    }

    // Only create default sample items if the file doesn't exist at all yet
    fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_SALARY_ADJUSTMENTS, null, 2), "utf-8");
    memoryCache = [...DEFAULT_SALARY_ADJUSTMENTS];
    return memoryCache;
  } catch (err) {
    console.error("Failed to read/write salary adjustments file:", err);
    if (!memoryCache) {
      memoryCache = [];
    }
    return memoryCache;
  }
}

function ensureFileInitialized(): SalaryAdjustment[] {
  return loadFromFileOrMemory();
}

function persistToFile(items: SalaryAdjustment[]) {
  memoryCache = items;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(items, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist salary adjustments file:", err);
  }
}

function publicAdjustment(item: SalaryAdjustment): SalaryAdjustment {
  const { emailError, emailMessageId, ...adjustment } = item;
  // Les anciennes fiches sans référence d’envoi ont un statut inconnu.
  if (!emailError && !emailMessageId && item.emailSent) adjustment.emailSent = undefined;
  return adjustment;
}

export async function listSalaryAdjustments(organizationId?: string): Promise<SalaryAdjustment[]> {
  const all = loadFromFileOrMemory();
  if (!organizationId) return all.map(publicAdjustment);
  // Strictly isolate by organizationId (no cross-tenant leakage)
  return all.filter((item) => item.organizationId === organizationId).map(publicAdjustment);
}

export async function createSalaryAdjustment(
  organizationId: string,
  input: CreateSalaryAdjustmentInput,
  attributedBy: string
): Promise<SalaryAdjustment> {
  const currentList = ensureFileInitialized();

  const nextSeq = currentList.length + 1;
  const year = new Date().getFullYear();
  const id = `SAL-${year}-${String(nextSeq).padStart(3, "0")}`;

  const todayStr = new Date().toISOString().split("T")[0];
  const effectiveDate = input.effectiveDate || todayStr;
  const currency = input.currency || "HTG";


  // Resolve enterprise/company name
  let companyName = input.companyName?.trim();
  if (!companyName && organizationId) {
    try {
      const org = await getOrganizationById(organizationId);
      if (org?.name) companyName = org.name;
    } catch (_) {}
  }
  if (!companyName) {
    companyName = "e-biznis";
  }

  let emailSent = false;
  let emailMessageId: string | undefined;
  let emailError: string | undefined;

  if (input.sendEmail === true && input.email?.trim()) {
    const { subject, html, text } = generateSalaryRevisionEmail({
      reference: id,
      employeeName: input.employeeName,
      previousSalary: input.previousSalary,
      newSalary: input.newSalary,
      currency,
      effectiveDate,
      reason: input.reason,
      decidedBy: attributedBy,
      companyName,
      branchName: input.branch,
    });

    try {
      const emailRes = await sendEmail({
        resendOnly: true,
        to: input.email.trim(),
        subject,
        html,
        text,
      });
      emailMessageId = emailRes.id;
      emailSent = emailRes.success && Boolean(emailMessageId);
      emailError = emailRes.error;
    } catch (err: any) {
      emailError = err?.message || "Erreur lors de l'envoi Email";
    }
  }

  const record: SalaryAdjustment = {
    id,
    organizationId,
    companyName,
    employeeId: input.employeeId,
    employeeName: input.employeeName.trim(),
    employeeNumber: input.employeeNumber.trim(),
    department: input.department?.trim() || "Direction",
    branch: input.branch?.trim() || "Non assignée",
    email: input.sendEmail === true ? input.email?.trim() : undefined,
    previousSalary: input.previousSalary.trim(),
    newSalary: input.newSalary.trim(),
    currency,
    effectiveDate,
    reason: input.reason?.trim() || "Revalorisation salariale administrative",
    attributedBy: attributedBy || "Direction Générale",
    signatureDataUrl: input.signatureDataUrl,
    createdAt: todayStr,
    status: "APPLIED",
    emailSent,
    emailMessageId,
    emailError,
    lastNotifiedAt: emailSent ? todayStr : undefined,
  };

  const updated = [record, ...currentList];
  persistToFile(updated);

  return publicAdjustment(record);
}

export async function resendSalaryNotification(
  organizationId: string,
  id: string,
): Promise<{ success: boolean; emailSent?: boolean; error?: string }> {
  const currentList = ensureFileInitialized();
  const idx = currentList.findIndex((item) => item.id === id && item.organizationId === organizationId);
  if (idx === -1) {
    return { success: false, error: "Révision salariale introuvable." };
  }

  const item = currentList[idx];
  const companyName = item.companyName || "e-biznis";
  if (!item.email) return { success: false, error: "Aucune adresse e-mail enregistrée." };
  const { subject, html, text } = generateSalaryRevisionEmail({
    reference: item.id,
    employeeName: item.employeeName,
    previousSalary: item.previousSalary,
    newSalary: item.newSalary,
    currency: item.currency,
    effectiveDate: item.effectiveDate,
    reason: item.reason,
    decidedBy: item.attributedBy,
    companyName,
    branchName: item.branch,
  });
  const emailRes = await sendEmail({
    resendOnly: true,
    to: item.email,
    subject,
    html,
    text,
  });
  item.emailMessageId = emailRes.id;
  item.emailError = emailRes.error;
  const emailSent = emailRes.success && Boolean(emailRes.id);
  item.emailSent = emailSent;
  if (emailSent) item.lastNotifiedAt = new Date().toISOString().split("T")[0];
  persistToFile(currentList);
  return emailSent ? { success: true, emailSent } : {
    success: false, emailSent, error: "E-mail non envoyé. Réessayez plus tard.",
  };

}

export async function deleteSalaryAdjustment(organizationId: string, id: string): Promise<boolean> {
  const currentList = loadFromFileOrMemory();
  const cleanId = id.trim().toLowerCase();
  const cleanOrgId = (organizationId || "").trim();
  const initialCount = currentList.length;

  // Strictly isolate deletion to matching organizationId
  const filtered = currentList.filter(
    (item) => !(item.id.trim().toLowerCase() === cleanId && (!cleanOrgId || !item.organizationId || item.organizationId === cleanOrgId))
  );

  if (filtered.length !== initialCount) {
    persistToFile(filtered);
    return true;
  }
  return false;
}
