"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  FileText,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Building,
  Briefcase,
  ShieldCheck,
  RefreshCw,
  Stamp,
  Plus,
  UploadCloud,
  FileUp,
  FileCheck,
  Eye,
  Download,
  ExternalLink,
  Trash2,
  X,
  FileSignature,
  Printer,
  Maximize2,
  Minimize2,
  PenTool,
  Sparkles,
  ArrowLeft,
} from "lucide-react";
import { showSystemToast } from "@/components/ui/SystemToast";
import {
  printPdfDocument,
  openPdfFullscreen,
  downloadPdfDocument,
  dataUrlToPdfBlob,
  formatPdfDisplayTitle,
  sanitizePdfFileName,
} from "@/lib/utils/pdf";
import { WordDocumentEditor, WordDocumentEditorRef } from "./WordDocumentEditor";

interface EmployeeProfile {
  id?: string;
  firstName: string;
  lastName: string;
  employeeNumber: string;
  department: string;
  position: string;
  branch: string;
  phone?: string;
  email: string;
}

export interface SignatureAuthRequest {
  id: string;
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

const STORAGE_KEY = "rkonekte_signature_auth_requests";
const PROFILE_STORAGE_KEY = "rkonekte_cached_employee_profile";

function deduplicateRequests(items: SignatureAuthRequest[]): SignatureAuthRequest[] {
  const byId = new Map<string, SignatureAuthRequest>();
  for (const item of items) {
    if (!item.id) continue;
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
    } else {
      // Si l'une des entrées a été signée ou refusée, conserver prioritairement ce statut officiel
      if (item.status === "APPROVED" || item.status === "REJECTED") {
        byId.set(item.id, item);
      } else if (existing.status !== "APPROVED" && existing.status !== "REJECTED") {
        byId.set(item.id, item);
      }
    }
  }
  return Array.from(byId.values());
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + " octets";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " Ko";
  return (bytes / (1024 * 1024)).toFixed(2) + " Mo";
}

function getCachedProfile(): EmployeeProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export interface EmployeeSignatureAuthViewProps {
  onBackToList?: () => void;
  onSubmitted?: () => void;
  hideHeaderTabs?: boolean;
}

export function EmployeeSignatureAuthView({
  onBackToList,
  onSubmitted,
  hideHeaderTabs = false,
}: EmployeeSignatureAuthViewProps = {}) {
  const [activeTab, setActiveTab] = useState<"form" | "history">("form");
  const [profile, setProfile] = useState<EmployeeProfile | null>(() => getCachedProfile());
  const [userName, setUserName] = useState<string>("");
  const [myRequests, setMyRequests] = useState<SignatureAuthRequest[]>([]);
  const [refreshingRequests, setRefreshingRequests] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(() => !getCachedProfile());
  const [deletingRequestId, setDeletingRequestId] = useState<string | null>(null);

  const handleDeleteRequest = async (id: string) => {
    if (!confirm(`Voulez-vous supprimer définitivement la demande ${id} ? Elle sera également retirée de l'espace de la Direction.`)) return;

    setDeletingRequestId(id);
    try {
      const response = await fetch(`/api/admin/signature-auth/${encodeURIComponent(id)}`, { method: "DELETE" });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "La demande n'a pas pu être supprimée.");

      const updated = myRequests.filter((request) => request.id !== id);
      setMyRequests(updated);
      try {
        const cachedRequests: SignatureAuthRequest[] = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedRequests.filter((request) => request.id !== id)));
        localStorage.setItem("rkonekte_signature_last_sync", Date.now().toString());
      } catch (_) {}
      window.dispatchEvent(new CustomEvent("rkonekte_signature_updated", { detail: { id, deleted: true } }));
      showSystemToast(`La demande ${id} a été supprimée.`);
    } catch (error) {
      showSystemToast(error instanceof Error ? error.message : "La demande n'a pas pu être supprimée.", "error");
    } finally {
      setDeletingRequestId(null);
    }
  };

  const visibleRequests = myRequests;

  // Mode de document : soit rédigé en ligne (style Word), soit téléversé en PDF
  const [documentSource, setDocumentSource] = useState<"editor" | "upload">("editor");
  const wordEditorRef = useRef<WordDocumentEditorRef | null>(null);
  const [editorTitle, setEditorTitle] = useState(
    "Demande d'autorisation de dépense et d'engagement de fonds"
  );
  const [companyName, setCompanyName] = useState<string>("e-biznis");
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);

  // Form State: PDF file + Motif de l'autorisation
  const [uploadedPdf, setUploadedPdf] = useState<{
    name: string;
    size: string;
    dataUrl: string;
  } | null>(null);
  const [description, setDescription] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submissionLockRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // PDF Preview Modal
  const [previewPdf, setPreviewPdf] = useState<{
    url: string;
    name: string;
    description?: string;
    status?: string;
    authorizedBy?: string;
    authorizedRole?: string;
    authorizedAt?: string;
    signatureUrl?: string;
  } | null>(null);
  const [isModalMaximized, setIsModalMaximized] = useState(true);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!previewPdf?.url) {
      setPreviewBlobUrl(null);
      return;
    }
    let url: string | null = null;
    try {
      if (previewPdf.url.startsWith("data:")) {
        const blob = dataUrlToPdfBlob(previewPdf.url);
        url = URL.createObjectURL(blob);
      } else {
        url = previewPdf.url;
      }
      setPreviewBlobUrl(url);
    } catch (_) {
      setPreviewBlobUrl(previewPdf.url);
    }
    return () => {
      if (url && url.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(url);
        } catch (_) {}
      }
    };
  }, [previewPdf?.url]);

  // Load employee profile & listen for profile updates
  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user?.name) {
          setUserName(data.user.name);
        }
      })
      .catch(() => {});

    fetch("/api/admin/organization")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.organization?.name) {
          setCompanyName(data.organization.name);
        }
        if (data?.organization?.logoUrl) {
          setCompanyLogo(data.organization.logoUrl);
        } else if (typeof window !== "undefined") {
          const cachedLogo = localStorage.getItem("rk_company_logo");
          if (cachedLogo) setCompanyLogo(cachedLogo);
        }
      })
      .catch(() => {});

    fetch("/api/admin/my-profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.profile) {
          setProfile(data.profile);
          try {
            localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(data.profile));
          } catch (_) {}
        }
      })
      .catch(() => {})
      .finally(() => setLoadingProfile(false));

    const handleProfileUpdate = (e: any) => {
      const p = e.detail || getCachedProfile();
      if (p) setProfile(p);
    };

    window.addEventListener("rkonekte_profile_updated", handleProfileUpdate);
    window.addEventListener("storage", handleProfileUpdate);
    return () => {
      window.removeEventListener("rkonekte_profile_updated", handleProfileUpdate);
      window.removeEventListener("storage", handleProfileUpdate);
    };
  }, []);

  // Load requests from server API with live synchronization & localStorage caching
  const loadRequests = useCallback(async (manualRefresh = false) => {
    if (manualRefresh) setRefreshingRequests(true);
    let serverErrorMessage = "";
    try {
      const q = new URLSearchParams();
      q.set("_t", Date.now().toString());
      if (profile?.employeeNumber) {
        q.set("employeeNumber", profile.employeeNumber);
      }
      const res = await fetch(`/api/admin/signature-auth?${q.toString()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.requests && Array.isArray(data.requests)) {
          const norm = (str?: string) =>
            (str || "").toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
          const myEmpNum = norm(profile?.employeeNumber);
          const myFullName = norm(`${profile?.firstName || ""} ${profile?.lastName || ""}`);
          const currentName = norm(userName);

          const myItems = (myEmpNum || myFullName || currentName)
            ? data.requests.filter((r: SignatureAuthRequest) => {
                const rNum = norm(r.employeeNumber);
                const rName = norm(r.applicantName);
                if (myEmpNum && rNum && myEmpNum === rNum) return true;
                if (myFullName && (rName.includes(myFullName) || myFullName.includes(rName))) return true;
                if (currentName && (rName.includes(currentName) || currentName.includes(rName))) return true;
                return false;
              })
            : data.requests;

          const clean = deduplicateRequests(myItems);
          setMyRequests(clean);

          // Store sanitized copy (omit huge base64 pdfUrl > 500KB to prevent QuotaExceededError in localStorage)
          try {
            const lightList = data.requests.map((r: SignatureAuthRequest) => ({
              ...r,
              pdfUrl: (r.pdfUrl && r.pdfUrl.length > 500000) ? undefined : r.pdfUrl,
            }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(lightList));
          } catch (_) {}
          if (manualRefresh) {
            showSystemToast("La liste des demandes a été actualisée.", "success");
            setRefreshingRequests(false);
          }
          return;
        }
        serverErrorMessage = "Réponse invalide du serveur.";
      } else {
        const errorData = await res.json().catch(() => null);
        serverErrorMessage = errorData?.error || `Erreur du serveur (${res.status}).`;
      }
    } catch (error) {
      serverErrorMessage = error instanceof Error ? error.message : "Erreur de connexion au serveur.";
    }

    // Le serveur est la seule source fiable pour une liste partagée entre comptes.
    setMyRequests([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    showSystemToast(serverErrorMessage || "Impossible de récupérer les demandes depuis le serveur.", "error");
    setRefreshingRequests(false);
  }, [profile?.employeeNumber, profile?.firstName, profile?.lastName, userName]);

  useEffect(() => {
    loadRequests();

    // 1. Cross-tab storage sync
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "rkonekte_signature_last_sync" || e.key === STORAGE_KEY) {
        loadRequests();
      }
    };
    window.addEventListener("storage", handleStorageChange);

    // 2. Custom window event
    const handleCustomUpdate = () => {
      loadRequests();
    };
    window.addEventListener("rkonekte_signature_updated", handleCustomUpdate);

    // 3. BroadcastChannel (modern browsers cross-tab)
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("rkonekte_signature_sync");
        channel.onmessage = () => {
          loadRequests();
        };
      }
    } catch (_) {}

    // 4. Window focus / tab visibility
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        loadRequests();
      }
    };
    const handleWindowFocus = () => loadRequests();
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("rkonekte_signature_updated", handleCustomUpdate);
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (channel) {
        try {
          channel.close();
        } catch (_) {}
      }
    };
  }, [loadRequests]);

  const handleFileProcess = (file: File) => {
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      showSystemToast("Veuillez sélectionner un fichier au format PDF uniquement (.pdf).", "error");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showSystemToast("Le fichier dépasse la taille maximale autorisée de 10 Mo.", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      setUploadedPdf({
        name: file.name,
        size: formatFileSize(file.size),
        dataUrl,
      });
      setDocumentSource("upload");
      showSystemToast(`Document PDF "${file.name}" importé avec succès !`);
    };
    reader.readAsDataURL(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileProcess(file);
    e.target.value = "";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileProcess(file);
  };

  const isFormValid =
    documentSource === "upload"
      ? Boolean(uploadedPdf)
      : true;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submissionLockRef.current) return;
    submissionLockRef.current = true;

    setSubmitting(true);
    let successMessage: string | null = null;

    try {
      let finalPdfUrl = "";
      let finalFileName = "";
      let finalFileSize = "";

      if (documentSource === "upload") {
        if (!uploadedPdf) {
          showSystemToast("Veuillez téléverser le document PDF à faire signer.", "error");
          setSubmitting(false);
          return;
        }
        finalPdfUrl = uploadedPdf.dataUrl;
        finalFileName = uploadedPdf.name;
        finalFileSize = uploadedPdf.size;
      } else {
        if (!wordEditorRef.current) {
          showSystemToast("L'éditeur de document n'est pas encore prêt.", "error");
          setSubmitting(false);
          return;
        }
        showSystemToast("Génération du document PDF en cours...", "info");
        const generated = await wordEditorRef.current.generatePdfDataUrl();
        finalPdfUrl = generated.dataUrl;
        finalFileName = generated.fileName;
        finalFileSize = generated.fileSize;
      }

      const exactFullName = profile && (profile.firstName || profile.lastName)
        ? `${profile.firstName || ""} ${profile.lastName || ""}`.trim()
        : (userName || "Rodjensky Emmanuel Piton");

      const finalDescription = (
        wordEditorRef.current?.getTitle() ||
        editorTitle ||
        (uploadedPdf ? uploadedPdf.name.replace(/\.[^/.]+$/, "") : "") ||
        "Demande d'autorisation de dépense et d'engagement de fonds"
      );

      const payload = {
        applicantName: exactFullName,
        applicantRole: profile?.position || "Développeur",
        employeeNumber: profile?.employeeNumber || "COLLAB",
        branch: profile?.branch || "",
        pdfUrl: finalPdfUrl,
        pdfFileName: finalFileName,
        pdfFileSize: finalFileSize,
        description: finalDescription,
      };

      showSystemToast("Envoi du document Ã  la direction...", "info");
      const res = await fetch("/api/admin/signature-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const responseData = await res.json().catch(() => null);
      if (!res.ok || !responseData?.request) {
        throw new Error(responseData?.error || `Le serveur n'a pas enregistré la demande (${res.status}).`);
      }
      const newReq: SignatureAuthRequest = responseData.request;

      // Diffuser la synchronisation immédiate inter-onglets
      try {
        localStorage.setItem("rkonekte_signature_last_sync", Date.now().toString());
      } catch (_) {}
      try {
        window.dispatchEvent(
          new CustomEvent("rkonekte_signature_updated", { detail: { id: newReq?.id } })
        );
      } catch (_) {}
      try {
        if (typeof BroadcastChannel !== "undefined") {
          const bc = new BroadcastChannel("rkonekte_signature_sync");
          bc.postMessage({ type: "SYNC", id: newReq?.id });
          bc.close();
        }
      } catch (_) {}

      setUploadedPdf(null);
      setDescription("");
      if (onSubmitted) {
        onSubmitted();
      } else if (onBackToList) {
        onBackToList();
      } else {
        await loadRequests();
        setActiveTab("history");
      }
      successMessage = `Demande de signature (Réf: ${newReq.id}) transmise avec succès à la Direction !`;
    } catch (err) {
      showSystemToast(err instanceof Error ? err.message : "Erreur lors de l'enregistrement de la demande.", "error");
    } finally {
      submissionLockRef.current = false;
      setSubmitting(false);
    }

    // Attendre que la fin du chargement et le changement de vue soient visibles avant le toast.
    if (successMessage) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      showSystemToast(successMessage);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "APPROVED":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Signé & Autorisé</span>
          </span>
        );
      case "REJECTED":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600">
            <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>Signature refusée</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600">
            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>En attente de signature</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Bouton Retour pour Administration */}
      {onBackToList && (
        <div className="flex items-center justify-between pb-1">
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-white text-[#062653] hover:bg-slate-100 shadow-xs transition-all cursor-pointer border border-slate-200/80"
          >
            <ArrowLeft className="w-4 h-4 text-emerald-600" />
            <span>Retour à la liste des autorisations</span>
          </button>
        </div>
      )}

      {/* Header Collaborateur */}
      {!hideHeaderTabs && (
        <div className="bg-white rounded-2xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#062653] tracking-tight">
              Signature d'autorisation
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5">
              Téléversez un document PDF et renseignez le motif pour validation et signature officielle par la Direction.
            </p>
          </div>

          {/* Informations du collaborateur */}
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#062653]">
            <div className="flex items-center gap-1.5">
              <span>Matricule :</span>
              {profile?.employeeNumber ? (
                <strong className="text-[#FF7900] font-mono font-bold">
                  {profile.employeeNumber}
                </strong>
              ) : (
                <span className="inline-block w-24 h-3.5 bg-slate-200 animate-pulse rounded-sm" />
              )}
            </div>
            <span className="text-slate-300 font-normal">|</span>
            <div className="flex items-center gap-1.5">
              <Building className="w-3.5 h-3.5 text-slate-500" />
              {profile?.branch ? (
                <span>{profile.branch}</span>
              ) : (
                <span className="inline-block w-20 h-3.5 bg-slate-200 animate-pulse rounded-sm" />
              )}
            </div>
            <span className="text-slate-300 font-normal">|</span>
            <div className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-slate-500" />
              {profile?.position ? (
                <span>{profile.position}</span>
              ) : (
                <span>Employé</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Onglets Faciles */}
      {!hideHeaderTabs && (
        <div className="flex items-center gap-2 pb-1">
          <button
            onClick={() => setActiveTab("form")}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "form"
                ? "bg-[#062653] text-white shadow-xs"
                : "bg-[#F4F6F9] text-[#64748B] hover:text-[#062653] hover:bg-slate-200/70"
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Nouvelle demande de signature</span>
          </button>

          <button
            onClick={() => {
              setActiveTab("history");
              loadRequests();
            }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer relative ${
              activeTab === "history"
                ? "bg-[#062653] text-white shadow-xs"
                : "bg-[#F4F6F9] text-[#64748B] hover:text-[#062653] hover:bg-slate-200/70"
            }`}
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="8" cy="8" r="8" fill="#F59E0B" />
              <path d="M8 4V8.2L10.8 9.8" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Mes signatures</span>
            {visibleRequests.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  activeTab === "history"
                    ? "bg-emerald-500 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {visibleRequests.length}
              </span>
            )}
          </button>
        </div>
      )}

      {/* FORMULAIRE DIRECT : ÉDITEUR WORD COMPLET + UPLOAD PDF EN DESSOUS + MOTIF */}
      {activeTab === "form" && (
        <div className="bg-white rounded-2xl shadow-xs p-5 md:p-8 animate-in fade-in space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4">
            <div>
              <h2 className="text-lg font-bold text-[#062653]">
                Soumettre un document à signer
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Rédigez directement votre document avec la mise en page Word (avec sauvegarde de brouillon et téléchargement) ou téléversez un fichier PDF existant.
              </p>
            </div>

            {/* Sélecteur rapide de source de document */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setDocumentSource("editor")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  documentSource === "editor"
                    ? "bg-black text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>Rédiger en ligne (Word)</span>
              </button>

              <button
                type="button"
                onClick={() => setDocumentSource("upload")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  documentSource === "upload"
                    ? "bg-black text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Téléverser PDF {uploadedPdf && "✓"}</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-8">
            {/* 1. ÉDITEUR DE TEXTE STYLE WORD COMPLET (Affiché uniquement si mode Rédiger) */}
            {documentSource === "editor" && (
              <div className="space-y-3 animate-in fade-in duration-200">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[#062653]">
                    Rédiger le document officiel (Interface style Word A4)
                  </label>
                </div>

                {/* Composant Éditeur Word Complet */}
                <WordDocumentEditor
                  ref={wordEditorRef}
                  companyName={companyName}
                  companyLogo={companyLogo}
                  employeeName={
                    profile && (profile.firstName || profile.lastName)
                      ? `${profile.firstName || ""} ${profile.lastName || ""}`.trim()
                      : userName || "Rodjensky Emmanuel Piton"
                  }
                  employeeRole={profile?.position || "Collaborateur"}
                  employeeNumber={profile?.employeeNumber || "COLLAB"}
                  branch={profile?.branch || ""}
                  onTitleChange={(title) => {
                    setEditorTitle(title);
                    if (!description.trim()) {
                      setDescription(title);
                    }
                  }}
                />
              </div>
            )}

            {/* 2. ZONE DE TÉLÉVERSEMENT DU DOCUMENT PDF (Affiché uniquement si mode Téléverser PDF) */}
            {documentSource === "upload" && (
              <div className="space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-[#062653]">
                      Téléverser le document PDF à faire signer
                    </label>
                  </div>
                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                    Mode Téléversement PDF actif
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Téléversez votre document PDF déjà préparé (ordre de virement, facture, devis, contrat scanné, bordereau...).
                </p>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />

              {!uploadedPdf ? (
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`rounded-2xl p-7 text-center cursor-pointer transition-all ${
                    isDragging
                      ? "bg-emerald-50/70 ring-2 ring-emerald-500/40 scale-[1.01]"
                      : "hover:bg-slate-200/50 bg-[#F4F6F9]"
                  }`}
                >
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-white shadow-xs flex items-center justify-center text-[#062653] mb-2.5">
                    <UploadCloud className="w-6 h-6 text-[#062653]" />
                  </div>
                  <h4 className="text-xs font-bold text-[#062653]">
                    Cliquez pour téléverser votre document PDF
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5 max-w-md mx-auto">
                    ou glissez-déposez directement votre fichier PDF ici
                  </p>
                  <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-white rounded-lg text-[10px] font-semibold text-slate-600 shadow-2xs">
                    <FileText className="w-3 h-3 text-rose-500" />
                    <span>Format .PDF uniquement (max 10 Mo)</span>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-emerald-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-rose-50 flex items-center justify-center shrink-0">
                      <FileText className="w-6 h-6 text-rose-600" />
                    </div>
                    <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="font-bold text-xs text-[#062653] truncate max-w-xs sm:max-w-md"
                        title={formatPdfDisplayTitle(uploadedPdf.name)}
                      >
                        {formatPdfDisplayTitle(uploadedPdf.name)}
                      </span>
                      <span className="text-xs font-bold text-emerald-600">
                        PDF Prêt
                      </span>
                    </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Taille : {uploadedPdf.size} • Fichier PDF prêt à être signé
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsModalMaximized(true);
                        setPreviewPdf({
                          url: uploadedPdf.dataUrl,
                          name: formatPdfDisplayTitle(uploadedPdf.name, description),
                          description,
                        });
                      }}
                      className="px-3 py-2 bg-white hover:bg-slate-100 text-[#062653] text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Aperçu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition-all shadow-2xs cursor-pointer"
                    >
                      Changer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedPdf(null);
                      }}
                      className="w-8 h-8 rounded-lg bg-red-500 hover:bg-red-600 active:bg-red-700 text-white flex items-center justify-center transition-all shadow-xs cursor-pointer"
                      title="Retirer ce fichier"
                    >
                      <Trash2 className="w-4 h-4 text-white" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}



            {/* BARRE D'ACTION ET SOUMISSION */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-slate-100">
              <div className="text-xs text-slate-600">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-slate-700">Document envoyé :</span>
                  {documentSource === "upload" && uploadedPdf ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700">
                      <FileText className="w-3.5 h-3.5 text-rose-600" />
                      <span>Fichier PDF : {formatPdfDisplayTitle(uploadedPdf.name)}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                      <PenTool className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Document officiel rédigé (Style Word A4)</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {onBackToList && (
                  <button
                    type="button"
                    onClick={onBackToList}
                    className="px-5 py-3 bg-[#F4F6F9] hover:bg-slate-200/70 text-[#64748B] text-xs font-semibold rounded-xl cursor-pointer transition-all"
                  >
                    Annuler
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting || !isFormValid}
                  className="w-full sm:w-auto px-7 py-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed disabled:shadow-none text-white font-bold text-xs rounded-xl shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Génération et envoi du document...</span>
                    </>
                  ) : (
                    <>
                      <FileSignature className="w-4 h-4" />
                      <span>Demander la signature d'autorisation</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* HISTORIQUE PERSONNEL DES DEMANDES DE SIGNATURE */}
      {activeTab === "history" && (
        <div className="space-y-4 animate-in fade-in">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#062653]">
              Mes documents soumis pour signature
            </h2>
            <button
              onClick={() => loadRequests(true)}
              disabled={refreshingRequests}
              className="text-xs text-[#64748B] hover:text-[#062653] disabled:opacity-60 flex items-center gap-1 font-semibold cursor-pointer disabled:cursor-wait"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingRequests ? "animate-spin" : ""}`} />
              <span>{refreshingRequests ? "Actualisation..." : "Actualiser"}</span>
            </button>
          </div>

          {visibleRequests.length === 0 ? (
            <div className="bg-white rounded-2xl p-12 text-center shadow-xs">
              <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
                <Stamp className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-[#062653]">Aucun document pour signature</h3>
              <p className="text-xs text-[#64748B] mt-1 max-w-sm mx-auto">
                Vous n'avez pas encore téléversé de document PDF à faire viser par la Direction.
              </p>
              <button
                onClick={() => setActiveTab("form")}
                className="mt-4 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer"
              >
                Soumettre un document PDF
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleRequests.map((req, idx) => (
                <div
                  key={`${req.id}-${idx}`}
                  className="bg-white px-4 py-3 rounded-xl shadow-xs transition-all flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                        {req.id}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span
                          className="truncate max-w-xs sm:max-w-md"
                          title={formatPdfDisplayTitle(req.pdfFileName || req.documentReference, req.description)}
                        >
                          {formatPdfDisplayTitle(req.pdfFileName || req.documentReference, req.description)}
                        </span>
                      </span>
                      {req.pdfFileSize && (
                        <span className="text-[11px] text-slate-400 font-mono">
                          ({req.pdfFileSize})
                        </span>
                      )}
                    </div>

                    {req.status === "APPROVED" && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 pt-1.5 border-t border-slate-100">
                        <div className="flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>
                            Document officiel approuvé et signé par{" "}
                            <strong className="text-slate-800 font-semibold">{req.authorizedBy || "la Direction"}</strong>
                            {req.authorizedAt ? ` le ${req.authorizedAt}` : ""}.
                          </span>
                        </div>

                        {req.signatureUrl && (
                          <div className="shrink-0 flex items-center gap-2 pl-2 sm:border-l sm:border-slate-200">
                            <span className="text-[10px] font-semibold text-slate-400 uppercase">Visa :</span>
                            <img
                              src={req.signatureUrl}
                              alt="Signature Direction"
                              className="h-6 max-w-[90px] object-contain"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {req.status === "REJECTED" && (
                      <div className="text-xs text-rose-600 pt-1.5 border-t border-slate-100 flex items-center gap-1.5">
                        <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span>La signature de cette autorisation a été refusée par la Direction.</span>
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 flex items-center justify-between md:justify-end gap-3 sm:gap-4 border-t md:border-t-0 pt-2 md:pt-0 border-slate-100">
                    <div className="flex flex-col md:items-end">
                      {getStatusBadge(req.status)}
                      <span className="text-[10px] text-slate-400 mt-0.5">
                        Soumis le {req.submittedAt}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          let pdfUrl = req.pdfUrl;
                          if (!pdfUrl) {
                            try {
                              const response = await fetch(`/api/admin/signature-auth/${encodeURIComponent(req.id)}`, {
                                cache: "no-store",
                              });
                              const result = await response.json();
                              if (!response.ok || !result.pdfUrl) {
                                throw new Error(result.error || "Le document PDF est indisponible.");
                              }
                              pdfUrl = result.pdfUrl;
                            } catch (error) {
                              showSystemToast(
                                error instanceof Error ? error.message : "Impossible de charger le document PDF.",
                                "error"
                              );
                              return;
                            }
                          }
                          if (!pdfUrl) return;
                          setIsModalMaximized(true);
                          setPreviewPdf({
                            url: pdfUrl,
                            name: formatPdfDisplayTitle(req.pdfFileName, req.description),
                            description: req.description,
                            status: req.status,
                            authorizedBy: req.authorizedBy,
                            authorizedRole: req.authorizedRole,
                            authorizedAt: req.authorizedAt,
                            signatureUrl: req.signatureUrl,
                          });
                        }}
                        className="w-8 h-8 rounded-lg bg-[#062653] hover:bg-slate-800 text-white flex items-center justify-center transition-all shadow-xs cursor-pointer active:scale-95 shrink-0"
                        title="Consulter le PDF"
                      >
                        <Eye className="w-4 h-4 text-white" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteRequest(req.id)}
                        disabled={deletingRequestId === req.id}
                        className="w-8 h-8 rounded-lg bg-red-500 hover:bg-red-600 active:bg-red-700 disabled:opacity-60 text-white flex items-center justify-center transition-all shadow-xs cursor-pointer disabled:cursor-wait shrink-0"
                        title="Supprimer la demande"
                      >
                        <Trash2 className="w-4 h-4 text-white shrink-0" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODALE DE VISUALISATION DU DOCUMENT PDF */}
      {previewPdf && (
        <div
          onClick={() => {
            setPreviewPdf(null);
            setIsModalMaximized(false);
          }}
          className={`fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4 animate-in fade-in cursor-pointer ${
            isModalMaximized ? "p-0" : ""
          }`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`bg-white shadow-2xl flex flex-col overflow-hidden cursor-default transition-all duration-200 ${
              isModalMaximized
                ? "fixed inset-0 w-full h-full rounded-none z-50 max-w-none max-h-none border-none"
                : "rounded-2xl w-full max-w-5xl max-h-[90vh]"
            }`}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-4 bg-slate-50 shrink-0">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3
                    className="text-sm font-bold text-[#062653] truncate max-w-full sm:max-w-xl md:max-w-2xl"
                    title={formatPdfDisplayTitle(previewPdf.name, previewPdf.description)}
                  >
                    {formatPdfDisplayTitle(previewPdf.name, previewPdf.description)}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    Aperçu du document PDF soumis pour signature
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    openPdfFullscreen(
                      previewPdf.url,
                      formatPdfDisplayTitle(previewPdf.name, previewPdf.description)
                    )
                  }
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 shadow-2xs cursor-pointer transition-all"
                  title="Ouvrir le document PDF en plein écran dans un nouvel onglet"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden sm:inline">Plein écran</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    printPdfDocument(
                      previewPdf.url,
                      formatPdfDisplayTitle(previewPdf.name, previewPdf.description)
                    )
                  }
                  className="px-3 py-1.5 bg-black hover:bg-zinc-800 active:bg-zinc-900 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-2xs cursor-pointer transition-all"
                  title="Imprimer directement ce document"
                >
                  <Printer className="w-3.5 h-3.5 text-white" />
                  <span className="hidden sm:inline">Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadPdfDocument(
                      previewPdf.url,
                      sanitizePdfFileName(
                        formatPdfDisplayTitle(previewPdf.name, previewPdf.description),
                        "pdf"
                      )
                    )
                  }
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-2xs cursor-pointer transition-all"
                  title="Télécharger le fichier PDF"
                >
                  <Download className="w-3.5 h-3.5 text-white" />
                  <span className="hidden sm:inline">Télécharger le PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalMaximized(!isModalMaximized)}
                  className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition-colors"
                  title={isModalMaximized ? "Réduire la fenêtre" : "Agrandir dans la fenêtre"}
                >
                  {isModalMaximized ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewPdf(null);
                    setIsModalMaximized(false);
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                  title="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* If Approved, show the signature visa banner */}
            {previewPdf.status === "APPROVED" && (
              <div className="px-5 py-2.5 bg-emerald-50 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>
                    Document officiellement validé et signé par {previewPdf.authorizedBy || "la Direction"}
                    {previewPdf.authorizedAt ? ` le ${previewPdf.authorizedAt}` : ""}
                  </span>
                </div>
                {previewPdf.signatureUrl && (
                  <div className="bg-white px-3 py-1 rounded-lg shadow-2xs flex items-center gap-2">
                    <span className="text-[10px] font-bold text-emerald-700 uppercase">Visa Officiel :</span>
                    <img
                      src={previewPdf.signatureUrl}
                      alt="Signature Direction"
                      className="h-8 max-w-[120px] object-contain"
                    />
                  </div>
                )}
              </div>
            )}

            {/* PDF Embedded Viewer */}
            <div className="flex-1 p-2 bg-slate-100 min-h-[420px]">
              <iframe
                src={previewBlobUrl || previewPdf.url}
                className="w-full h-full min-h-[420px] rounded-xl bg-white shadow-inner"
                title={previewPdf.name}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
