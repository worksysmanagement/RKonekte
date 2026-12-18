import fs from "fs";
import path from "path";
import { Buffer } from "node:buffer";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

export interface SignatureAuthRequest {
  id: string;
  organizationId?: string;
  applicantUserId?: string;
  applicantName: string;
  applicantRole: string;
  employeeNumber?: string;
  branch?: string;
  pdfUrl?: string;
  pdfFileName: string;
  pdfFileSize?: string;
  description: string;
  submittedAt: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  authorizedBy?: string;
  authorizedRole?: string;
  authorizedAt?: string;
  signatureUrl?: string;
  // Legacy optional fields for backwards compatibility
  documentType?: string;
  documentReference?: string;
  amount?: string;
  currency?: string;
}

export const SAMPLE_PDF_DATA_URL =
  "data:application/pdf;base64,JVBERi0xLjQKJeLjz9MKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgNTk1IDg0Ml0vQ29udGVudHMgNCAwIFI+PmVuZG9iago0IDAgb2JqPDwvTGVuZ3RoIDU1Pj5zdHJlYW0KQVQKL0YxIDI0IFRmCjEwMCA3NTAgVGQKKEF1dG9yaXNhdGlvbiBkZSBTaWduYXR1cmUgUktvbmVrdGUpIFRqCkVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDUKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDE4IDAwMDAwIG4gCjAwMDAwMDAwNjggMDAwMDAgbiAKMDAwMDAwMDEyNSAwMDAwMCBuIAowMDAwMDAwMjE5IDAwMDAwIG4gCnRyYWlsZXIKPDwvU2l6ZSA1L1Jvb3QgMSAwIFI+PgpzdGFydHhyZWYKMzI1CiUlRU9G";

export const SAMPLE_ADMIN_SIGNATURE =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 260 90' fill='none'><path d='M20,65 C45,15 75,80 110,35 C135,5 155,75 190,40 C210,20 230,70 245,30' stroke='%23062653' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'/><path d='M70,55 C120,50 170,52 230,50' stroke='%23062653' stroke-width='2.5' stroke-linecap='round'/></svg>";

const DEFAULT_SIGNATURE_REQUESTS: SignatureAuthRequest[] = [
  {
    id: "SIG-2026-001",
    applicantName: "Fatou Traore",
    applicantRole: "Comptable",
    employeeNumber: "EB-SIEGE-102",
    branch: "Siège Principal",
    pdfFileName: "Ordre_Virement_VIR-SOGE-2026-089.pdf",
    pdfFileSize: "142 Ko",
    pdfUrl: SAMPLE_PDF_DATA_URL,
    description: "Virement bancaire fournisseur pour achat de matériel bureautique et fournitures de bureau du trimestre.",
    submittedAt: "2026-03-26",
    status: "PENDING",
  },
  {
    id: "SIG-2026-002",
    applicantName: "Marc Bamba",
    applicantRole: "Responsable Achats",
    employeeNumber: "EB-SIEGE-205",
    branch: "Siège Principal",
    pdfFileName: "Contrat_Maintenance_CTR-SERV-2026-014.pdf",
    pdfFileSize: "285 Ko",
    pdfUrl: SAMPLE_PDF_DATA_URL,
    description: "Contrat annuel de maintenance des serveurs et réseaux informatiques de l'entreprise.",
    submittedAt: "2026-03-24",
    status: "APPROVED",
    authorizedBy: "Direction Générale",
    authorizedAt: "2026-03-25",
    signatureUrl: SAMPLE_ADMIN_SIGNATURE,
  },
  {
    id: "SIG-2026-003",
    applicantName: "Rodjensky Emmanuel Piton",
    applicantRole: "Développeur",
    employeeNumber: "EB-SIEGE-884",
    branch: "Siège Principal",
    pdfFileName: "Rapport Lecture.pdf",
    pdfFileSize: "505 Ko",
    pdfUrl: SAMPLE_PDF_DATA_URL,
    description: "C est ok",
    submittedAt: "2026-10-24",
    status: "PENDING",
  },
];

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "signature-authorizations.json");

let memoryCache: SignatureAuthRequest[] | null = null;
const SIGNATURE_PDF_BUCKET = "signature-authorization-pdfs";

function isSupabaseConfigured() {
  return Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_SECRET_KEY ||
        process.env.SUPABASE_SERVICE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
  );
}

function mapSupabaseRequest(row: any): SignatureAuthRequest {
  const request = typeof row.request_data === "string"
    ? JSON.parse(row.request_data)
    : row.request_data;
  return { ...request, organizationId: row.organization_id || request.organizationId };
}

async function uploadSignaturePdf(supabase: any, pdfUrl: string, storagePath: string) {
  if (!pdfUrl.startsWith("data:")) return null;
  const separatorIndex = pdfUrl.indexOf(",");
  if (separatorIndex < 0) throw new Error("Le PDF transmis est invalide.");
  const bytes = Buffer.from(pdfUrl.slice(separatorIndex + 1), "base64");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const accessToken =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "";
  const { error: removeError } = await supabase.storage
    .from(SIGNATURE_PDF_BUCKET)
    .remove([storagePath]);
  if (removeError) throw new Error(`Impossible de remplacer le PDF: ${removeError.message}`);
  if (bytes.length <= 5 * 1024 * 1024) {
    const { error } = await supabase.storage
      .from(SIGNATURE_PDF_BUCKET)
      .upload(storagePath, bytes, { contentType: "application/pdf", upsert: true });
    if (error) throw new Error(`Impossible de stocker le PDF: ${error.message}`);
    return storagePath;
  }
  const toBase64 = (value: string) => Buffer.from(value).toString("base64");
  const start = await fetch(`${supabaseUrl}/storage/v1/upload/resumable`, {
    method: "POST",
    headers: {
      apikey: accessToken,
      Authorization: `Bearer ${accessToken}`,
      "Tus-Resumable": "1.0.0",
      "Upload-Length": String(bytes.length),
      "Upload-Metadata": [
        `bucketName ${toBase64(SIGNATURE_PDF_BUCKET)}`,
        `objectName ${toBase64(storagePath)}`,
        `contentType ${toBase64("application/pdf")}`,
        `cacheControl ${toBase64("3600")}`,
      ].join(","),
      "x-upsert": "true",
    },
  });
  if (!start.ok) throw new Error(`Impossible de préparer le stockage du PDF (${start.status}).`);
  const location = start.headers.get("location");
  if (!location) throw new Error("Le stockage du PDF n'a pas retourné d'URL de transfert.");
  const uploadUrl = new URL(location, supabaseUrl).toString();
  let offset = 0;
  const chunkSize = 5 * 1024 * 1024;
  while (offset < bytes.length) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    const part = await fetch(uploadUrl, {
      method: "PATCH",
      headers: {
        apikey: accessToken,
        Authorization: `Bearer ${accessToken}`,
        "Tus-Resumable": "1.0.0",
        "Upload-Offset": String(offset),
        "Content-Type": "application/offset+octet-stream",
      },
      body: chunk,
    });
    if (!part.ok) {
      const detail = await part.text().catch(() => "");
      throw new Error(`Transfert du PDF interrompu (${part.status}): ${detail}`);
    }
    offset = Number(part.headers.get("upload-offset") || offset + chunk.length);
  }
  return storagePath;
}

async function getSignedPdfUrl(supabase: any, storagePath: string) {
  const { data, error } = await supabase.storage
    .from(SIGNATURE_PDF_BUCKET)
    .createSignedUrl(storagePath, 60 * 60);
  if (error || !data?.signedUrl) {
    throw new Error(`Impossible de générer le lien du PDF: ${error?.message || "Lien indisponible"}`);
  }
  return data.signedUrl as string;
}

function getSupabaseStore() {
  return getSupabaseAdminClient();
}

function safeWriteFileSync(filePath: string, data: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.writeFileSync(filePath, data, "utf-8");
      return;
    } catch (err: any) {
      if (attempt === 3) throw err;
      const end = Date.now() + 30;
      while (Date.now() < end) {}
    }
  }
}

function ensureFileInitialized(): SignatureAuthRequest[] {
  if (memoryCache !== null) {
    return memoryCache;
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf-8");
      if (raw && raw.trim()) {
        const parsed: SignatureAuthRequest[] = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          memoryCache = parsed;
          return parsed;
        }
      }
    }

    // Write initial defaults ONLY when the file does not exist or is empty
    safeWriteFileSync(DATA_FILE, JSON.stringify(DEFAULT_SIGNATURE_REQUESTS, null, 2));
    memoryCache = [...DEFAULT_SIGNATURE_REQUESTS];
    return memoryCache;
  } catch (err) {
    console.error("Failed to read/write signature authorizations file:", err);
    if (!memoryCache) {
      memoryCache = [...DEFAULT_SIGNATURE_REQUESTS];
    }
    return memoryCache;
  }
}

function persistToFile(items: SignatureAuthRequest[]) {
  memoryCache = items;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    safeWriteFileSync(DATA_FILE, JSON.stringify(items, null, 2));
  } catch (err) {
    console.error("Error persisting signature requests to disk:", err);
  }
}

export async function listSignatureAuthRequests(
  organizationId?: string,
  filter?: {
    status?: string;
    employeeNumber?: string;
    applicantName?: string;
  }
): Promise<SignatureAuthRequest[]> {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseStore();
    let query = supabase
      .from("signature_authorization_requests")
      .select("request_data, organization_id, status, created_at, pdf_storage_path");
    if (organizationId) query = query.eq("organization_id", organizationId);
    const { data, error } = await query.limit(500);
    if (error) throw new Error(`Impossible de récupérer les demandes de signature: ${error.message}`);

    let filtered = (data || []).map(mapSupabaseRequest);
    if (filter?.status && filter.status !== "ALL") {
      filtered = filtered.filter((request) => request.status === filter.status);
    }
    if (filter?.employeeNumber || filter?.applicantName) {
      const filterNum = (filter.employeeNumber || "").toLowerCase().trim();
      const filterName = (filter.applicantName || "").toLowerCase().trim();
      filtered = filtered.filter((request) => {
        const requestNum = (request.employeeNumber || "").toLowerCase().trim();
        const requestName = (request.applicantName || "").toLowerCase().trim();
        return Boolean(
          (filterNum && requestNum && requestNum === filterNum) ||
          (filterName && requestName && (requestName.includes(filterName) || filterName.includes(requestName)))
        );
      });
    }
    return filtered.sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""));
  }

  const all = ensureFileInitialized();

  let filtered = all;
  if (organizationId) {
    // Strictly isolate by organizationId (no cross-tenant leakage)
    filtered = filtered.filter((r) => r.organizationId === organizationId);
  }

  if (filter?.status && filter.status !== "ALL") {
    filtered = filtered.filter((r) => r.status === filter.status);
  }

  if (filter?.employeeNumber || filter?.applicantName) {
    const filterNum = (filter.employeeNumber || "").toLowerCase().trim();
    const filterName = (filter.applicantName || "").toLowerCase().trim();

    filtered = filtered.filter((r) => {
      const rNum = (r.employeeNumber || "").toLowerCase().trim();
      const rName = (r.applicantName || "").toLowerCase().trim();

      if (filterNum && rNum && rNum === filterNum) return true;
      if (filterName && rName && (rName.includes(filterName) || filterName.includes(rName))) return true;
      return false;
    });
  }

  return filtered;
}

export async function getSignatureAuthPdfUrl(
  id: string,
  organizationId?: string
): Promise<string | null> {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseStore();
    const { data, error } = await supabase
      .from("signature_authorization_requests")
      .select("request_data, organization_id, pdf_storage_path")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`Impossible de récupérer le document: ${error.message}`);
    if (!data || (organizationId && data.organization_id !== organizationId)) return null;
    if (data.pdf_storage_path) return getSignedPdfUrl(supabase, data.pdf_storage_path);
    const request = mapSupabaseRequest(data);
    return request.pdfUrl || null;
  }

  const request = ensureFileInitialized().find(
    (item) => item.id === id && (!organizationId || !item.organizationId || item.organizationId === organizationId)
  );
  return request?.pdfUrl || null;
}

export async function createSignatureAuthRequest(
  data: Omit<SignatureAuthRequest, "id" | "submittedAt" | "status"> & {
    organizationId?: string;
  }
): Promise<SignatureAuthRequest> {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseStore();
    const existing = await listSignatureAuthRequests();
    const maxNumber = existing.reduce((max, request) => {
      const match = request.id?.match(/^SIG-2026-(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    const id = `SIG-2026-${String(Math.max(existing.length + 1, maxNumber + 1)).padStart(3, "0")}`;
    const submittedAt = new Date().toISOString().split("T")[0];
    const request: SignatureAuthRequest = {
      ...data,
      id,
      submittedAt,
      status: "PENDING",
      pdfUrl: data.pdfUrl || SAMPLE_PDF_DATA_URL,
      pdfFileName: data.pdfFileName || "Document.pdf",
      description: data.description.trim(),
    };
    let pdfStoragePath: string | null = null;
    if (request.pdfUrl?.startsWith("data:")) {
      pdfStoragePath = await uploadSignaturePdf(
        supabase,
        request.pdfUrl,
        `${request.organizationId || "unassigned"}/${request.id}.pdf`
      );
      request.pdfUrl = "";
    }
    const { error } = await supabase.from("signature_authorization_requests").insert({
      id,
      organization_id: request.organizationId || null,
      status: request.status,
      created_at: submittedAt,
      request_data: request,
      pdf_storage_path: pdfStoragePath,
    });
    if (error) throw new Error(`Impossible d'enregistrer la demande de signature: ${error.message}`);
    return request;
  }

  const current = ensureFileInitialized();

  const existingNumbers = current
    .map((r) => {
      const match = r.id?.match(/^SIG-2026-(\d+)$/);
      return match ? parseInt(match[1], 10) : 0;
    })
    .filter((n) => !isNaN(n) && n > 0);
  const maxNumber = existingNumbers.length > 0 ? Math.max(...existingNumbers) : 0;
  const nextIndex = Math.max(current.length + 1, maxNumber + 1);
  const newId = `SIG-2026-${String(nextIndex).padStart(3, "0")}`;
  const today = new Date().toISOString().split("T")[0];

  const newRequest: SignatureAuthRequest = {
    ...data,
    id: newId,
    submittedAt: today,
    status: "PENDING",
    pdfUrl: data.pdfUrl || SAMPLE_PDF_DATA_URL,
    pdfFileName: data.pdfFileName || "Document.pdf",
    description: data.description.trim(),
  };

  const updated = [newRequest, ...current];
  persistToFile(updated);

  return newRequest;
}

export async function updateSignatureAuthRequest(
  id: string,
  updates: Partial<SignatureAuthRequest>,
  organizationId?: string
): Promise<SignatureAuthRequest | null> {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseStore();
    const { data, error } = await supabase
      .from("signature_authorization_requests")
      .select("request_data, organization_id, pdf_storage_path")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`Impossible de lire la demande de signature: ${error.message}`);
    if (!data) return null;
    const current = mapSupabaseRequest(data);
    if (organizationId && current.organizationId && current.organizationId !== organizationId) return null;
    const updated = { ...current, ...updates };
    let pdfStoragePath = data.pdf_storage_path as string | null;
    if (updates.pdfUrl?.startsWith("data:")) {
      pdfStoragePath = await uploadSignaturePdf(
        supabase,
        updates.pdfUrl,
        `${current.organizationId || organizationId || "unassigned"}/${id}.pdf`
      );
      updated.pdfUrl = "";
    } else if (pdfStoragePath) {
      updated.pdfUrl = "";
    }
    const { error: updateError } = await supabase
      .from("signature_authorization_requests")
      .update({ status: updated.status, request_data: updated, pdf_storage_path: pdfStoragePath })
      .eq("id", id)
      .eq("organization_id", current.organizationId || organizationId);
    if (updateError) throw new Error(`Impossible d'enregistrer le statut de la demande: ${updateError.message}`);
    if (pdfStoragePath) {
      updated.pdfUrl = await getSignedPdfUrl(supabase, pdfStoragePath);
    }
    return updated;
  }

  const current = ensureFileInitialized();
  const index = current.findIndex((r) => r.id === id);
  if (index === -1) {
    return null;
  }

  // Strict tenant boundary check
  if (
    organizationId &&
    current[index].organizationId &&
    current[index].organizationId !== organizationId
  ) {
    return null;
  }

  const updatedItem: SignatureAuthRequest = {
    ...current[index],
    ...updates,
  };

  const updatedList = [...current];
  updatedList[index] = updatedItem;
  persistToFile(updatedList);

  return updatedItem;
}

export async function deleteSignatureAuthRequest(
  id: string,
  organizationId?: string
): Promise<boolean> {
  if (isSupabaseConfigured()) {
    const supabase = await getSupabaseStore();
    let query = supabase
      .from("signature_authorization_requests")
      .delete()
      .eq("id", id);
    if (organizationId) query = query.eq("organization_id", organizationId);
    const { data, error } = await query.select("id");
    if (error) throw new Error(`Impossible de supprimer la demande de signature: ${error.message}`);
    return Boolean(data?.length);
  }

  const current = ensureFileInitialized();
  const target = current.find((r) => r.id === id);
  if (!target) {
    return false;
  }

  // Strict tenant boundary check
  if (
    organizationId &&
    target.organizationId &&
    target.organizationId !== organizationId
  ) {
    return false;
  }

  const filtered = current.filter((r) => r.id !== id);
  if (filtered.length === current.length) {
    return false;
  }
  persistToFile(filtered);
  return true;
}
