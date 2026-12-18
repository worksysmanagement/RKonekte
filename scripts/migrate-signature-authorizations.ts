import fs from "fs";
import path from "path";
import { Buffer } from "node:buffer";
import { Client } from "pg";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type LegacyRequest = {
  id: string;
  organizationId?: string;
  status?: string;
  submittedAt?: string;
  [key: string]: unknown;
};

async function uploadPdfResumable(
  supabaseUrl: string,
  accessToken: string,
  bucketName: string,
  storagePath: string,
  bytes: Buffer
) {
  const toBase64 = (value: string) => Buffer.from(value).toString("base64");
  const start = await fetch(`${supabaseUrl}/storage/v1/upload/resumable`, {
    method: "POST",
    headers: {
      apikey: accessToken,
      Authorization: `Bearer ${accessToken}`,
      "Tus-Resumable": "1.0.0",
      "Upload-Length": String(bytes.length),
      "Upload-Metadata": [
        `bucketName ${toBase64(bucketName)}`,
        `objectName ${toBase64(storagePath)}`,
        `contentType ${toBase64("application/pdf")}`,
        `cacheControl ${toBase64("3600")}`,
      ].join(","),
      "x-upsert": "true",
    },
  });
  if (!start.ok) throw new Error(`TUS initiation failed (${start.status}).`);
  const location = start.headers.get("location");
  if (!location) throw new Error("TUS did not return an upload URL.");
  const uploadUrl = new URL(location, supabaseUrl).toString();
  let offset = 0;
  const chunkSize = 5 * 1024 * 1024;
  while (offset < bytes.length) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    const response = await fetch(uploadUrl, {
      method: "PATCH",
      headers: {
        apikey: accessToken,
        Authorization: `Bearer ${accessToken}`,
        "Tus-Resumable": "1.0.0",
        "Upload-Offset": String(offset),
        "Content-Type": "application/offset+octet-stream",
      },
      body: Uint8Array.from(chunk).buffer,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`TUS upload failed (${response.status}): ${detail}`);
    }
    offset = Number(response.headers.get("upload-offset") || offset + chunk.length);
  }
}

async function migrateSignatureAuthorizations() {
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (!password && !process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL ou SUPABASE_DB_PASSWORD requis.");
  }

  const client = process.env.DATABASE_URL
    ? new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 10000,
      })
    : new Client({
        host: "aws-0-us-east-1.pooler.supabase.com",
        port: 6543,
        user: "postgres.ldpravbrnpwwdurlqdyq",
        password,
        database: "postgres",
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 10000,
      });

  console.log("Connecting to Supabase PostgreSQL for signature request migration...");
  await client.connect();
  console.log("Connected. Creating the shared table and importing existing requests...");
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.signature_authorization_requests (
        id TEXT PRIMARY KEY,
        organization_id TEXT REFERENCES public.organizations(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL,
        request_data JSONB NOT NULL,
        pdf_storage_path TEXT
      );
      ALTER TABLE public.signature_authorization_requests
        ADD COLUMN IF NOT EXISTS pdf_storage_path TEXT;
      CREATE INDEX IF NOT EXISTS signature_auth_org_created_idx
        ON public.signature_authorization_requests(organization_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS signature_auth_org_status_idx
        ON public.signature_authorization_requests(organization_id, status);
      ALTER TABLE public.signature_authorization_requests ENABLE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS service_role_signature_authorization_requests
        ON public.signature_authorization_requests;
      CREATE POLICY service_role_signature_authorization_requests
        ON public.signature_authorization_requests
        FOR ALL TO service_role USING (true) WITH CHECK (true);
    `);

    const supabase = getSupabaseAdminClient();
    const bucketName = "signature-authorization-pdfs";
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
    const accessToken =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      "";
    const { error: bucketError } = await supabase.storage.createBucket(bucketName, {
      public: false,
      fileSizeLimit: "25MB",
      allowedMimeTypes: ["application/pdf"],
    });
    if (bucketError && !bucketError.message.toLowerCase().includes("already exists")) {
      throw new Error(`Impossible de préparer le stockage des PDF: ${bucketError.message}`);
    }

    const legacyPath = path.join(process.cwd(), "data", "signature-authorizations.json");
    if (!fs.existsSync(legacyPath)) {
      console.log("Table created; no local legacy request file to import.");
      return;
    }

    const legacyRequests = JSON.parse(fs.readFileSync(legacyPath, "utf8")) as LegacyRequest[];
    for (const request of legacyRequests) {
      if (!request?.id) continue;
      console.log(`Importing ${request.id}...`);
      if (request.organizationId) {
        const { rows: organizations } = await client.query(
          "SELECT id FROM public.organizations WHERE id = $1 LIMIT 1",
          [request.organizationId]
        );
        if (!organizations.length) {
          await supabase.storage.from(bucketName).remove([
            `${request.organizationId}/${request.id}.pdf`,
          ]);
          console.log(`Skipped ${request.id}: its organization no longer exists.`);
          continue;
        }
      }
      const { rows: existingRows } = await client.query(
        `SELECT pdf_storage_path FROM public.signature_authorization_requests WHERE id = $1`,
        [request.id]
      );
      const pdfUrl = (request.pdfUrl || "") as string;
      let pdfStoragePath: string | null = existingRows[0]?.pdf_storage_path || null;
      if (!pdfStoragePath && pdfUrl.startsWith("data:")) {
        const separatorIndex = pdfUrl.indexOf(",");
        if (separatorIndex < 0) throw new Error(`PDF invalide pour ${request.id}.`);
        const bytes = Buffer.from(pdfUrl.slice(separatorIndex + 1), "base64");
        pdfStoragePath = `${request.organizationId || "unassigned"}/${request.id}.pdf`;
        console.log(`Uploading ${request.id} PDF (${(bytes.length / (1024 * 1024)).toFixed(2)} MB)...`);
        await uploadPdfResumable(supabaseUrl, accessToken, bucketName, pdfStoragePath, bytes);
      }
      const requestData: Record<string, unknown> = {
        ...request,
        status: request.status || "PENDING",
      };
      if (pdfStoragePath) delete requestData.pdfUrl;

      await client.query(
        `INSERT INTO public.signature_authorization_requests
          (id, organization_id, status, created_at, request_data, pdf_storage_path)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         ON CONFLICT (id) DO UPDATE SET
           organization_id = COALESCE(EXCLUDED.organization_id, signature_authorization_requests.organization_id),
           status = signature_authorization_requests.status,
           request_data = signature_authorization_requests.request_data || EXCLUDED.request_data ||
             jsonb_build_object('status', signature_authorization_requests.status),
           pdf_storage_path = COALESCE(EXCLUDED.pdf_storage_path, signature_authorization_requests.pdf_storage_path)`,
        [
          request.id,
          request.organizationId || null,
          request.status || "PENDING",
          request.submittedAt || new Date().toISOString(),
          JSON.stringify(requestData),
          pdfStoragePath,
        ]
      );
      console.log(`Imported ${request.id}.`);
    }
    console.log(`Imported up to ${legacyRequests.length} legacy signature requests.`);
    const { rows: importedRows } = await client.query(
      `SELECT id, status FROM public.signature_authorization_requests
       WHERE organization_id IN (SELECT DISTINCT organization_id FROM public.signature_authorization_requests)
       ORDER BY id`
    );
    console.log(`Shared request statuses: ${importedRows.map((row) => `${row.id}=${row.status}`).join(", ")}`);
  } finally {
    await client.end();
  }
}

migrateSignatureAuthorizations().catch((error) => {
  console.error("Signature authorization migration failed:", error);
  process.exitCode = 1;
});
