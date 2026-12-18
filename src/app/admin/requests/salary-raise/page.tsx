"use client";

import { salaryAmount, salaryDifference } from "@/lib/utils/salary-amount";
import { checkSignature } from "@/lib/utils/check-signature";

import { useOrganizationBrand, useSignatureKey } from "@/components/admin/OrganizationBrand";

import React, { useState, useEffect, useRef } from "react";
import {
  PlusCircle,
  Search,
  CheckCircle2,
  Eye,
  Trash2,
  X,
  Send,
  Mail,
  Building2,
  User,
  ShieldAlert,
  Sparkles,
  FileDown,
  FileSignature,
  Upload,
  Printer,
  ArrowLeft,
} from "lucide-react";
import Link from "next/link";
import { showSystemToast } from "@/components/ui/SystemToast";
import { processTransparentImage } from "@/lib/utils/signature";
import {
  generateSalaryRevisionPdfBlob,
  downloadPdfBlob,
  printPdfDocument,
} from "@/lib/utils/pdf";
import { SalaryRevisionDocument } from "@/components/documents/SalaryRevisionDocument";

function emptySalaryForm() {
  const now = new Date();
  return {
    employeeId: "", employeeName: "", employeeNumber: "", department: "", branch: "",
    email: "", previousSalary: "", newSalary: "", currency: "HTG",
    effectiveDate: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
    reason: "", sendEmail: false,
  };
}

const field = "mt-1.5 block h-10 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-[13px] font-normal focus:border-[#426088] disabled:bg-slate-50";
const label = "block min-w-0 text-xs font-medium text-slate-700";

interface EmployeeOption {
  id: string;
  firstName: string;
  lastName: string;
  employeeNumber: string;
  department?: string;
  position?: string;
  branchId?: string | null;
  branch?: string | null;
  branchName?: string;
  email?: string;
  salary?: string;
  currency?: string;
}

interface SalaryAdjustment {
  id: string;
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
  lastNotifiedAt?: string;
}

export default function SalaryRaiseRequestsPage() {
  const [adjustments, setAdjustments] = useState<SalaryAdjustment[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("rk_active_branch");
      if (saved && saved !== "all") return saved;
    }
    return "all";
  });
  const signatureKey = useSignatureKey();
  const { name: companyName, logoUrl } = useOrganizationBrand();
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [selectedAdjustment, setSelectedAdjustment] = useState<SalaryAdjustment | null>(null);
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // PDF Generation State
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfTargetAdjustment, setPdfTargetAdjustment] = useState<SalaryAdjustment | null>(null);
  const pdfPrintRef = useRef<HTMLDivElement | null>(null);

  // Signature in Form Modal
  const [signatureUrl, setSignatureUrl] = useState<string>("");
  const [signatureMode, setSignatureMode] = useState<"upload" | "draw">("upload");
  const [isDrawing, setIsDrawing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Success Notification Dialog
  const [notificationResult, setNotificationResult] = useState<{
    reference: string;
    employeeName: string;
    email?: string;
    emailSent?: boolean;
    adjustment?: SalaryAdjustment;
  } | null>(null);

  // New salary attribution form
  const [formData, setFormData] = useState(emptySalaryForm);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [processingSignature, setProcessingSignature] = useState(false);
  const [employeeError, setEmployeeError] = useState(false);
  const hasStroke = useRef(false);
  const amount = salaryAmount(formData.newSalary);
  const previous = salaryAmount(formData.previousSalary);
  const closeForm = () => {
    setShowNewForm(false);
    setFormData(emptySalaryForm());
    setSignatureMode("upload");
  };

  useEffect(() => {
    // 1. Fetch user role
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => {
        if (data.user?.role) {
          setCurrentUserRole(data.user.role);
        } else {
          setCurrentUserRole("EMPLOYEE");
        }
      })
      .catch(() => {
        setCurrentUserRole("EMPLOYEE");
      });

    // 2. Fetch salary adjustments
    loadSalaryAdjustments();

    // 3. Fetch employees for dropdown
    fetch("/api/admin/employees")
      .then(res => { if (!res.ok) throw new Error(); return res.json(); })
      .then((data) => {
        const list = Array.isArray(data) ? data : data.employees || [];
        setEmployees(list);
      })
      .catch(() => setEmployeeError(true))
      .finally(() => setLoadingEmployees(false));

    // 4. Fetch branches
    fetch("/api/admin/branches")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.branches) setBranches(data.branches);
      })
      .catch(() => {});

    // 5. Pre-load saved signature from localStorage if exists
    if (typeof window !== "undefined") {
      const savedSig =
        localStorage.getItem(signatureKey);
      if (savedSig) {
        setSignatureUrl(savedSig);
      }
    }

    // 6. Listen to global branch change event from AdminHeader
    const handleBranchChange = (e: any) => {
      const bId = e.detail?.branchId;
      if (bId !== undefined) {
        setActiveBranchId(bId);
        setFormData(emptySalaryForm());
      }
    };
    window.addEventListener("branchChange", handleBranchChange);
    return () => window.removeEventListener("branchChange", handleBranchChange);
  }, []);

  const loadSalaryAdjustments = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/admin/salary-adjustments?_t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (res.ok) {
        const data = await res.json();
        setAdjustments(data.adjustments || []);
      }
    } catch (_) {
    } finally {
      setLoading(false);
    }
  };

  const isEmployee =
    currentUserRole === "EMPLOYEE" ||
    currentUserRole === "COLLABORATEUR" ||
    currentUserRole === "CASHIER" ||
    currentUserRole === "CAISSIER" ||
    (currentUserRole?.toLowerCase().includes("employ") &&
      !currentUserRole?.toLowerCase().includes("admin") &&
      !currentUserRole?.toLowerCase().includes("direct"));

  // Handle employee dropdown selection
  const handleSelectEmployee = (empId: string) => {
    const emp = employees.find((e) => e.id === empId);
    if (!emp) {
      setFormData(emptySalaryForm());
      return;
    }

    const fullName = `${emp.firstName || ""} ${emp.lastName || ""}`.trim();
    const resolvedBranch =
      (emp.branchId ? branches.find((b) => b.id === emp.branchId)?.name : undefined) ||
      emp.branchName ||
      emp.branch ||
      "";
    setFormData((prev) => ({
      ...prev,
      employeeId: emp.id,
      employeeName: fullName || emp.employeeNumber,
      employeeNumber: emp.employeeNumber || "",
      department: emp.department || "Général",
      branch: resolvedBranch,
      email: emp.email || "",
      previousSalary: String(emp.salary ?? ""),
      newSalary: "",
      reason: "",
      sendEmail: false,
      currency: emp.currency === "USD" ? "USD" : "HTG",
    }));
  };

  // Signature File Upload Handler with Auto Transparency Cleanup
  const handleSignatureFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 4 * 1024 * 1024) {
      showSystemToast("Choisissez une image PNG, JPEG ou WebP de 4 Mo maximum.", "error");
      return;
    }
    setProcessingSignature(true);
    const reader = new FileReader();
    reader.onerror = () => {
      setProcessingSignature(false);
      showSystemToast("Impossible de lire la signature.", "error");
    };
    reader.onload = async (event) => {
      if (event.target?.result) {
        const raw = event.target.result as string;
        try {
          // Process transparent ink (removes paper shadows & photo background)
          const image = new Image();
          image.src = raw;
          await image.decode();
          const transparent = await processTransparentImage(raw);
          setSignatureUrl(transparent);
          try { localStorage.setItem(signatureKey, transparent); } catch {}
          showSystemToast("Signature de la direction importée et détourée avec succès !");
        } catch (_) {
          showSystemToast("Image de signature invalide.", "error");
        } finally {
          setProcessingSignature(false);
        }
      }
    };
    reader.readAsDataURL(file);
  };

  // Canvas Drawing Handlers
  const signaturePoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return [
      (event.clientX - rect.left) * canvas.width / rect.width,
      (event.clientY - rect.top) * canvas.height / rect.height,
    ] as const;
  };

  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const ctx = canvas.getContext("2d");
    if (!ctx || !event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    hasStroke.current = false;
    setIsDrawing(true);
    ctx.beginPath();
    ctx.moveTo(...signaturePoint(event));
  };

  const draw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary || !isDrawing) return;
    const ctx = event.currentTarget.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#062653";
    ctx.lineTo(...signaturePoint(event));
    ctx.stroke();
    hasStroke.current = true;
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas && hasStroke.current) {
      const dataUrl = canvas.toDataURL("image/png");
      setSignatureUrl(dataUrl);
      try {
        localStorage.setItem(signatureKey, dataUrl);
      } catch (_) {}
    }
  };

  const clearDrawing = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setSignatureUrl("");
    try { localStorage.removeItem(signatureKey); } catch {}
  };

  // Download PDF Handler
  const handleDownloadPdf = async (adjustment: SalaryAdjustment) => {
    try {
      setIsGeneratingPdf(true);
      showSystemToast("Génération du document officiel PDF...", "info");

      // Attach current signature if the adjustment record didn't have one saved
      const adjToRender: SalaryAdjustment = {
        ...adjustment,
        signatureDataUrl: adjustment.signatureDataUrl || undefined,
      };

      setPdfTargetAdjustment(adjToRender);

      // Brief tick for DOM to mount SalaryRevisionDocument
      await new Promise((resolve) => setTimeout(resolve, 250));

      if (!pdfPrintRef.current) {
        throw new Error("Impossible de préparer la feuille du document officiel.");
      }

      const fileName = `Notification_Revalorisation_${adjustment.id}_${adjustment.employeeNumber}.pdf`;
      const { blob } = await generateSalaryRevisionPdfBlob(pdfPrintRef.current, fileName);
      downloadPdfBlob(blob, fileName);

      showSystemToast("Document PDF officiel téléchargé avec succès !");
    } catch (err: any) {
      console.warn("Avertissement PDF:", err);
      showSystemToast(err?.message || "Erreur lors de la génération du PDF", "error");
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Print PDF Handler
  const handlePrintPdf = async (adjustment: SalaryAdjustment) => {
    try {
      setIsGeneratingPdf(true);
      const adjToRender: SalaryAdjustment = {
        ...adjustment,
        signatureDataUrl: adjustment.signatureDataUrl || undefined,
      };
      setPdfTargetAdjustment(adjToRender);
      await new Promise((resolve) => setTimeout(resolve, 250));

      if (!pdfPrintRef.current) return;
      const fileName = `Notification_Revalorisation_${adjustment.id}.pdf`;
      const { blob } = await generateSalaryRevisionPdfBlob(pdfPrintRef.current, fileName);
      printPdfDocument(blob, `Notification Officielle ${adjustment.id}`);
    } catch (err: any) {
      showSystemToast("Erreur lors de l'impression.", "error");
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || processingSignature) return;
    if (!filteredEmployeesForAttribution.some(emp => emp.id === formData.employeeId) || !formData.employeeName) {
      showSystemToast("Veuillez sélectionner un employé et renseigner le nouveau salaire.", "error");
      return;
    }

    if (!amount || (formData.previousSalary.trim() && previous === null)) {
      showSystemToast("Vérifiez les salaires saisis. Le nouveau montant doit être positif.", "error");
      return;
    }
    setSubmitting(true);
    if (!(await checkSignature("salary"))) {
      setSubmitting(false);
      return;
    }
    if (!signatureUrl || signatureUrl.trim().length === 0) {
      setSubmitting(false);
      showSystemToast(
        "Importez ou tracez votre signature avant de confirmer.",
        "error"
      );
      return;
    }

    try {
      const res = await fetch("/api/admin/salary-adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          email: formData.sendEmail ? formData.email.trim() : undefined,
          newSalary: String(amount),
          previousSalary: String(previous ?? 0),
          companyName,
          signatureDataUrl: signatureUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showSystemToast(data.error || "Erreur lors de l'attribution.", "error");
        return;
      }

      showSystemToast(`Salaire réévalué pour ${formData.employeeName} avec signature officielle !`);
      setShowNewForm(false);

      const createdAdjustment = data.adjustment;

      // Open notification confirmation modal with download action
      setNotificationResult({
        reference: createdAdjustment?.id || "SAL-2026",
        employeeName: formData.employeeName,
        email: formData.sendEmail ? formData.email : undefined,
        emailSent: data.emailSent,
        adjustment: createdAdjustment,
      });

      // Reload list
      await loadSalaryAdjustments();

      setFormData(emptySalaryForm());
      setSignatureMode("upload");
    } catch (err: any) {
      showSystemToast(err?.message || "Erreur réseau.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (typeof window !== "undefined") {
      const ok = window.confirm(`Supprimer définitivement l'enregistrement de révision salariale pour ${name} (${id}) ?`);
      if (!ok) return;
    }
    try {
      setAdjustments((prev) => prev.filter((a) => a.id !== id));
      if (selectedAdjustment?.id === id) {
        setSelectedAdjustment(null);
      }

      const res = await fetch(`/api/admin/salary-adjustments/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "Cache-Control": "no-cache" },
      });
      const data = await res.json();
      if (!res.ok) {
        showSystemToast(data.error || "Erreur lors de la suppression.", "error");
        await loadSalaryAdjustments();
        return;
      }
      showSystemToast(`L'ajustement ${id} a été supprimé définitivement.`);
      await loadSalaryAdjustments();
    } catch (err: any) {
      showSystemToast(err?.message || "Erreur de suppression.", "error");
      await loadSalaryAdjustments();
    }
  };

  const handleResend = async (id: string) => {
    try {
      showSystemToast("Envoi de la notification en cours...");
      const res = await fetch(`/api/admin/salary-adjustments/${id}/resend-notification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email" }),
      });
      const data = await res.json();
      if (!res.ok) {
        showSystemToast("E-mail non envoyé. Réessayez plus tard.", "error");
        await loadSalaryAdjustments();
        return;
      }

      showSystemToast("Message pris en charge par le service d’envoi. Livraison non confirmée.");
      await loadSalaryAdjustments();
    } catch (err: any) {
      showSystemToast("E-mail non envoyé. Réessayez plus tard.", "error");
    }
  };

  const filtered = adjustments.filter((r) => {
    if (activeBranchId !== "all" && activeBranchId !== "ALL") {
      const brObj = branches.find((b) => b.id === activeBranchId);
      const matchesBranch =
        r.branch === activeBranchId ||
        (brObj && r.branch === brObj.name) ||
        (brObj?.name && r.branch.toLowerCase().includes(brObj.name.toLowerCase())) ||
        (brObj?.city && r.branch.toLowerCase().includes(brObj.city.toLowerCase()));
      if (!matchesBranch) return false;
    }
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      return (
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeNumber.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredEmployeesForAttribution = employees.filter((emp) => {
    if (activeBranchId === "all" || activeBranchId === "ALL") return true;
    const brObj = branches.find((b) => b.id === activeBranchId);
    return (
      emp.branchId === activeBranchId ||
      (!emp.branchId && [emp.branchName, emp.branch].some(value => value && (value === activeBranchId || value === brObj?.name)))
    );
  });

  if (currentUserRole === null) {
    return (
      <div className="p-16 text-center text-xs text-[#64748B] flex flex-col items-center justify-center gap-3">
        <div className="w-6 h-6 border-2 border-slate-300 border-t-[#FF7900] rounded-full animate-spin" />
        <span>Chargement de votre espace...</span>
      </div>
    );
  }

  // RESTRICTED VIEW FOR EMPLOYEES: Salary management is Top-Down / Administrative
  if (isEmployee) {
    return (
      <div className="max-w-2xl mx-auto my-12 bg-white rounded-2xl shadow-sm p-8 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-[#062653]">Module Réservé à l'Administration</h2>
        <p className="text-xs text-[#64748B] leading-relaxed max-w-lg mx-auto">
          Les révisions, augmentations et attributions salariales sont définies directement par la Direction et
          le service des Ressources Humaines.
        </p>
        <div className="p-4 bg-[#F4F6F9] rounded-xl text-xs text-[#263445] text-left space-y-2">
          <div className="flex items-center gap-2 font-semibold text-[#062653]">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Notification de salaire</span>
          </div>
          <p className="text-[11px] text-[#64748B]">
            Votre entreprise peut vous informer par e-mail de la date d’effet de votre nouveau salaire.
          </p>
        </div>
        <div className="pt-2">
          <Link
            href="/admin/requests"
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#062653] text-white text-xs font-bold rounded-xl hover:bg-[#031B3A] transition-colors cursor-pointer"
          >
            Retourner à mes requêtes
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Hidden Offscreen Render Target for High-Quality PDF Generation */}
      <div
        style={{
          position: "fixed",
          left: "-9999px",
          top: 0,
          zIndex: -100,
          opacity: 0,
          pointerEvents: "none",
        }}
      >
        {pdfTargetAdjustment && (
          <SalaryRevisionDocument
            ref={pdfPrintRef}
            adjustment={pdfTargetAdjustment}
            logoUrl={logoUrl || ""}
            companyName={pdfTargetAdjustment.companyName || companyName || "e-biznis"}
          />
        )}
      </div>

      {/* Page Header */}
      {showNewForm ? (
        <form onSubmit={handleCreateSubmit} className="mx-auto max-w-[1160px] pb-8 text-[#062653]">
          <button type="button" onClick={closeForm} disabled={submitting}
            className="mb-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-500 hover:text-[#062653]">
            <ArrowLeft className="size-4" /> Historique des salaires
          </button>
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-5">
            <h1 className="text-2xl font-semibold tracking-tight">Attribution de salaire</h1>
            <p className="text-xs text-slate-500"><span className="text-red-600">*</span> Champs obligatoires</p>
          </div>

          <fieldset disabled={submitting} className="grid min-w-0 items-start gap-7 xl:grid-cols-[minmax(0,1fr)_350px] xl:gap-10">
            <div className="min-w-0 space-y-6">
              <section>
                <label htmlFor="salary-employee" className="mb-2 block text-base font-semibold">
                  Collaborateur <span className="text-sm text-red-600">*</span>
                </label>
                <select id="salary-employee" value={formData.employeeId} required
                  disabled={loadingEmployees || !filteredEmployeesForAttribution.length}
                  onChange={e => handleSelectEmployee(e.target.value)} className={field}>
                  <option value="">{loadingEmployees ? "Chargement…" : "Choisir un collaborateur"}</option>
                  {filteredEmployeesForAttribution.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName} — {emp.employeeNumber}
                    </option>
                  ))}
                </select>
                {!loadingEmployees && !filteredEmployeesForAttribution.length && (
                  <p role="status" className="mt-2 text-xs text-slate-600">
                    {employeeError ? "Impossible de charger les collaborateurs." : "Aucun collaborateur dans cette sélection."}
                    {!employeeError && <Link href="/admin/employees/new" className="ml-2 underline">Ajouter un employé</Link>}
                  </p>
                )}
                {formData.employeeId && (
                  <p className="mt-2 break-words text-xs text-slate-500">
                    {[formData.employeeNumber, formData.department, formData.branch].filter(Boolean).join(" · ")}
                  </p>
                )}
              </section>

              <section className="border-t border-slate-200 pt-5">
                <h2 className="mb-4 text-base font-semibold">Rémunération</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className={label}>Salaire actuel
                    <input inputMode="decimal" placeholder="Ex. 50 000" value={formData.previousSalary}
                      className={field + " tabular-nums"}
                      onChange={e => setFormData({ ...formData, previousSalary: e.target.value })} />
                    {formData.previousSalary.trim() && previous === null && <span className="mt-1 block text-red-700">Montant invalide</span>}
                  </label>
                  <label className={label}>Nouveau salaire <span className="text-red-600">*</span>
                    <input required inputMode="decimal" placeholder="Ex. 65 000" value={formData.newSalary}
                      className={field + " tabular-nums"}
                      onChange={e => setFormData({ ...formData, newSalary: e.target.value })} />
                    {formData.newSalary && !amount && <span className="mt-1 block text-red-700">Saisissez un montant positif, par exemple 65 000,50.</span>}
                  </label>
                  <label className={label}>Devise
                    <select className={field} value={formData.currency}
                      onChange={e => setFormData({ ...formData, currency: e.target.value })}>
                      <option value="HTG">HTG — Gourde haïtienne</option>
                      <option value="USD">USD — Dollar américain</option>
                    </select>
                  </label>
                  <label className={label}>Date d’effet <span className="text-red-600">*</span>
                    <input type="date" required className={field} value={formData.effectiveDate}
                      onChange={e => setFormData({ ...formData, effectiveDate: e.target.value })} />
                  </label>
                  <label className={label + " sm:col-span-2"}>Motif de l’attribution
                    <textarea rows={2} placeholder="Ex. Promotion au poste de responsable de service"
                      className="mt-1.5 block w-full resize-y rounded-md border border-slate-300 px-3 py-2 text-[13px] font-normal"
                      value={formData.reason} onChange={e => setFormData({ ...formData, reason: e.target.value })} />
                  </label>
                </div>
              </section>

              <section className="border-t border-slate-200 pt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Signature de la direction <span className="text-sm text-red-600">*</span></h2>
                  <div className="flex gap-4 text-xs font-medium">
                    {(["upload", "draw"] as const).map(mode => (
                      <button type="button" key={mode} aria-pressed={signatureMode === mode} disabled={processingSignature}
                        onClick={() => {
                          if (mode === signatureMode) return;
                          setSignatureMode(mode);
                          if (mode === "draw") setSignatureUrl("");
                        }}
                        className={`cursor-pointer border-b-2 py-1 ${signatureMode === mode ? "border-emerald-600 text-emerald-700" : "border-transparent text-slate-500"}`}>
                        {mode === "upload" ? "Importer" : "Tracer"}
                      </button>
                    ))}
                  </div>
                </div>
                {signatureMode === "draw" ? (
                  <div>
                    <canvas ref={canvasRef} width={900} height={180} aria-label="Tracer votre signature"
                      onPointerDown={startDrawing} onPointerMove={draw} onPointerUp={stopDrawing}
                      onPointerCancel={stopDrawing} onLostPointerCapture={stopDrawing}
                      className="block h-32 w-full touch-none cursor-crosshair rounded-md border border-slate-300 bg-white" />
                    <div className="mt-2 flex justify-between gap-2 text-xs text-slate-500">
                      Signez avec la souris ou le doigt.
                      <button type="button" onClick={clearDrawing} className="cursor-pointer underline">Effacer</button>
                    </div>
                  </div>
                ) : signatureUrl ? (
                  <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 px-4 py-2">
                    <img src={signatureUrl} alt="Signature à apposer" className="h-20 min-w-0 max-w-[65%] object-contain" />
                    <button type="button" onClick={clearDrawing} className="cursor-pointer text-xs text-slate-600 underline">Retirer</button>
                  </div>
                ) : (
                  <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs hover:border-emerald-600 focus-within:ring-2">
                    <Upload className="size-5 text-slate-500" />
                    <span className="font-medium">{processingSignature ? "Traitement…" : "Choisir une image de signature"}</span>
                    <span className="text-[11px] text-slate-500">PNG, JPEG ou WebP · 4 Mo maximum</span>
                    <input type="file" className="sr-only" disabled={processingSignature} accept="image/png,image/jpeg,image/webp" onChange={handleSignatureFileUpload} />
                  </label>
                )}
              </section>
            </div>

            <aside className="min-w-0 rounded-xl border border-slate-200 bg-white xl:sticky xl:top-1">
              <div className="rounded-t-xl bg-slate-50 p-5">
                <h2 className="text-base font-semibold">Récapitulatif</h2>
                <p className="mt-3 break-words text-[13px] text-slate-600">{formData.employeeName || "Aucun collaborateur sélectionné"}</p>
                <div aria-live="polite" className="mt-1 break-words text-2xl font-semibold tabular-nums tracking-tight">
                  {amount ? amount.toLocaleString("fr-FR") : "—"} <span className="text-sm font-medium">{formData.currency}</span>
                </div>
                {!!amount && !!previous && (
                  <p className={`mt-1 text-xs font-medium ${amount >= previous ? "text-emerald-700" : "text-amber-800"}`}>
                    {salaryDifference(previous, amount, formData.currency)}
                  </p>
                )}
                <p className="mt-3 text-xs text-slate-600">
                  {formData.effectiveDate ? "À compter du " + new Date(formData.effectiveDate + "T12:00:00").toLocaleDateString("fr-FR", { dateStyle: "long" }) : "Date à préciser"}
                </p>
              </div>
              <div className="space-y-4 border-t border-slate-200 p-5">
                <div>
                  <h2 className="text-sm font-semibold">Notifier le collaborateur</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Vérifiez les coordonnées avant l’envoi.</p>
                </div>
                <div>
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium">
                    <input type="checkbox" className="size-4 accent-emerald-600" checked={formData.sendEmail}
                      onChange={e => setFormData({ ...formData, sendEmail: e.target.checked })} />
                    Envoyer un e-mail à l’enregistrement
                  </label>
                  {formData.sendEmail && <input type="email" aria-label="Adresse e-mail" required
                    placeholder="nom@entreprise.com" value={formData.email} className={field}
                    onChange={e => setFormData({ ...formData, email: e.target.value })} />}
                </div>
                {!formData.sendEmail && (
                  <p className="text-xs text-slate-500">Aucun message ne sera envoyé.</p>
                )}
              </div>
              <div className="border-t border-slate-200 p-5">
                <button type="submit" disabled={submitting || processingSignature || !formData.employeeId || !amount || isDrawing}
                  className="w-full cursor-pointer rounded-md bg-emerald-700 px-3 py-3 text-[13px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500">
                  {submitting ? "Enregistrement…" : "Signer et enregistrer"}
                </button>
                <button type="button" onClick={closeForm} className="mt-2 w-full cursor-pointer py-2 text-xs font-medium text-slate-600 hover:underline">Annuler</button>
              </div>
            </aside>
          </fieldset>
        </form>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#062653] tracking-tight">
                Attribution de salaire
              </h1>
              <p className="text-xs text-[#64748B] mt-1">
                Consultez les salaires attribués et téléchargez les documents signés.
              </p>
            </div>

            {/* Bouton Attribuer un nouveau salaire */}
            <button
              type="button"
              onClick={() => setShowNewForm(true)}
              className="px-4 py-2.5 text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer active:scale-95"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Attribuer un nouveau salaire</span>
            </button>
          </div>

          {/* Filters & Search */}
          <div className="bg-white p-4 rounded-xl shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#062653] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#FF7900]" />
                Historique des attributions salariales
              </span>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#F4F6F9] text-[#64748B]">
                {filtered.length} enregistrement(s)
              </span>
            </div>

            <div className="w-full md:w-80 relative">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Rechercher employé, matricule..."
                className="w-full h-10 pl-9 pr-3.5 bg-[#F4F6F9] rounded-lg text-xs text-[#263445] placeholder:text-[#64748B] focus:bg-white transition-all"
              />
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-3" />
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-xs text-[#64748B] flex flex-col items-center justify-center gap-2">
            <div className="w-6 h-6 border-2 border-slate-300 border-t-emerald-600 rounded-full animate-spin" />
            <span>Chargement des attributions de salaire...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-xs text-[#64748B]">
            Aucune attribution de salaire enregistrée. Cliquez sur &quot;Attribuer un nouveau salaire&quot; pour commencer.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4F6F9] text-[11px] uppercase font-bold text-[#64748B] border-b border-slate-200/70">
                <tr>
                  <th className="px-5 py-3.5">Réf.</th>
                  <th className="px-5 py-3.5">Employé</th>
                  <th className="px-5 py-3.5">Affectation</th>
                  <th className="px-5 py-3.5">Ancien Salaire</th>
                  <th className="px-5 py-3.5">Nouveau Salaire</th>
                  <th className="px-5 py-3.5">Date d'effet</th>
                  <th className="px-5 py-3.5">Notifications</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((req, idx) => (
                  <tr key={`${req.id}-${idx}`} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-4 font-bold text-[#062653] font-mono">{req.id}</td>
                    <td className="px-5 py-4">
                      <div className="font-semibold text-[#263445]">{req.employeeName}</div>
                      <div className="text-[11px] text-[#64748B] flex items-center gap-2">
                        <span>N° {req.employeeNumber}</span>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="text-[#263445] font-medium">{req.branch}</div>
                      <div className="text-[11px] text-[#64748B]">{req.department}</div>
                    </td>
                    <td className="px-5 py-4 text-[#64748B] font-medium line-through">
                      {req.previousSalary} {req.currency}
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-extrabold text-xs">
                        {req.newSalary} {req.currency}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-[#263445] font-medium">{req.effectiveDate}</td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {req.email ? (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                              req.emailSent
                                ? "text-blue-600"
                                : "text-slate-400"
                            }`}
                            title="La réception du message n’est pas confirmée."
                          >
                            <Mail className="w-3 h-3 text-blue-600" />
                            <span>{req.emailSent ? "E-mail pris en charge" : req.emailSent === false ? "E-mail non envoyé" : "E-mail non confirmé"}</span>
                          </span>
                        ) : <span className="text-xs text-slate-500">Aucun envoi</span>}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Download Official Signed PDF */}
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(req)}
                          disabled={isGeneratingPdf}
                          className="w-8 h-8 rounded-lg bg-[#062653] hover:bg-[#0c3977] text-white flex items-center justify-center transition-all shadow-xs cursor-pointer"
                          title="Télécharger le PDF officiel signé"
                        >
                          <FileDown className="w-4 h-4 text-white shrink-0" />
                        </button>

                        {/* View Details */}
                        <button
                          type="button"
                          onClick={() => setSelectedAdjustment(req)}
                          className="w-8 h-8 rounded-lg bg-[#FF7900] hover:bg-[#E66D00] text-white flex items-center justify-center transition-all shadow-xs cursor-pointer"
                          title="Voir les détails"
                        >
                          <Eye className="w-4 h-4 text-white shrink-0" />
                        </button>

                        {/* Delete */}
                        <button
                          type="button"
                          onClick={() => handleDelete(req.id, req.employeeName)}
                          className="w-8 h-8 rounded-lg bg-red-500 hover:bg-red-600 text-white flex items-center justify-center transition-all shadow-xs cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4 text-white shrink-0" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {/* DETAIL MODAL */}
      {selectedAdjustment && (
        <div className="fixed inset-0 overflow-y-auto bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 animate-fadeIn max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <span className="text-[11px] font-bold text-emerald-600 font-mono">
                  {selectedAdjustment.id}
                </span>
                <h2 className="text-base font-bold text-[#062653]">Détail de l'attribution salariale</h2>
              </div>
              <button
                onClick={() => setSelectedAdjustment(null)}
                className="text-[#64748B] hover:text-[#263445] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-[#F4F6F9] rounded-xl">
                <span className="text-[#64748B] font-semibold">Employé</span>
                <div className="font-bold text-[#263445] mt-1">{selectedAdjustment.employeeName}</div>
                <div className="text-[#64748B]">N° {selectedAdjustment.employeeNumber}</div>
              </div>

              <div className="p-3 bg-[#F4F6F9] rounded-xl">
                <span className="text-[#64748B] font-semibold">Affectation</span>
                <div className="font-bold text-[#263445] mt-1">{selectedAdjustment.branch}</div>
                <div className="text-[#64748B]">{selectedAdjustment.department}</div>
              </div>

              <div className="p-3 bg-[#F4F6F9] rounded-xl">
                <span className="text-[#64748B] font-semibold">Ancien Salaire</span>
                <div className="font-bold text-[#64748B] mt-1 line-through">
                  {selectedAdjustment.previousSalary} {selectedAdjustment.currency}
                </div>
              </div>

              <div className="p-3 bg-emerald-50 rounded-xl">
                <span className="text-emerald-800 font-semibold">Nouveau Salaire Attribué</span>
                <div className="font-extrabold text-emerald-700 mt-1 text-sm">
                  {selectedAdjustment.newSalary} {selectedAdjustment.currency}
                </div>
              </div>
            </div>

            <div className="p-3 bg-[#F4F6F9] rounded-xl text-xs space-y-1">
              <div className="flex justify-between text-[#64748B]">
                <span>Date d'effet :</span>
                <span className="font-semibold text-[#263445]">{selectedAdjustment.effectiveDate}</span>
              </div>
              <div className="flex justify-between text-[#64748B]">
                <span>Attribué par :</span>
                <span className="font-semibold text-[#263445]">{selectedAdjustment.attributedBy}</span>
              </div>
              {selectedAdjustment.email && (
                <div className="flex justify-between text-[#64748B]">
                  <span>Email :</span>
                  <span className="font-semibold text-blue-700">{selectedAdjustment.email}</span>
                </div>
              )}
            </div>

            {/* Signature Preview if Available */}
            {(selectedAdjustment.signatureDataUrl) && (
              <div className="p-3 bg-[#F4F6F9] rounded-xl text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#062653] font-bold text-[11px] flex items-center gap-1.5">
                    <FileSignature className="w-3.5 h-3.5 text-[#062653]" />
                    Signature officielle de la Direction :
                  </span>
                  <span className="text-[10px] text-emerald-700 font-semibold">Apposée sur le PDF</span>
                </div>
                <div className="h-16 bg-white rounded-lg shadow-2xs flex items-center justify-center p-1 overflow-hidden">
                  <img
                    src={selectedAdjustment.signatureDataUrl}
                    alt="Signature Direction"
                    className="max-h-full max-w-[200px] object-contain"
                  />
                </div>
              </div>
            )}

            <div>
              <span className="text-xs font-semibold text-[#64748B] block mb-1">
                Motif de la décision :
              </span>
              <div className="p-3 bg-[#F4F6F9] rounded-xl text-xs text-[#263445] leading-relaxed">
                {selectedAdjustment.reason}
              </div>
            </div>

            {/* Bottom Modal Actions */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5">
                {/* Download PDF button */}
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(selectedAdjustment)}
                  disabled={isGeneratingPdf}
                  className="px-3 py-1.5 bg-[#062653] hover:bg-[#0c3977] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Télécharger PDF</span>
                </button>

                {/* Print button */}
                <button
                  type="button"
                  onClick={() => handlePrintPdf(selectedAdjustment)}
                  disabled={isGeneratingPdf}
                  className="px-2.5 py-1.5 bg-[#F4F6F9] hover:bg-slate-200 text-[#062653] text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer"
                  title="Imprimer"
                >
                  <Printer className="w-3.5 h-3.5" />
                </button>

                {selectedAdjustment.email && (
                  <button
                    type="button"
                    onClick={() => handleResend(selectedAdjustment.id)}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Renvoyer l’e-mail</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedAdjustment(null)}
                className="px-4 py-1.5 bg-[#F4F6F9] hover:bg-slate-200 text-[#263445] text-xs font-bold rounded-lg cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUCCESS & NOTIFICATION MODAL */}
      {notificationResult && (
        <div className="fixed inset-0 overflow-y-auto bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md max-h-full overflow-y-auto w-full p-6 space-y-4 animate-fadeIn text-center">
            <img src="/success-check.png" alt="" className="mx-auto size-16 object-contain" />

            <div>
              <h3 className="text-base font-bold text-[#062653]">
                Salaire enregistré
              </h3>
              <p className="text-xs text-[#64748B] mt-1">
                La rémunération de <strong>{notificationResult.employeeName}</strong> a été enregistrée avec visa officiel.
              </p>
            </div>

            {/* Direct Download Signed PDF Action Button */}
            {notificationResult.adjustment && (
              <button
                type="button"
                onClick={() => handleDownloadPdf(notificationResult.adjustment!)}
                disabled={isGeneratingPdf}
                className="w-full py-2.5 px-4 bg-[#062653] hover:bg-[#0c3977] text-white font-bold text-xs rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <FileDown className="w-4 h-4 text-emerald-400" />
                <span>Télécharger le PDF signé</span>
              </button>
            )}

            <div className="p-3 bg-[#F4F6F9] rounded-xl text-xs text-left space-y-2">
              {!notificationResult.email && <p>Aucun envoi demandé.</p>}
              {notificationResult.email && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="flex min-w-0 items-center gap-1.5 text-[#64748B] [overflow-wrap:anywhere]">
                    <Mail className="w-3.5 h-3.5 text-blue-600" />
                    E-mail ({notificationResult.email})
                  </span>
                  <span className="font-medium text-slate-700">
                    {notificationResult.emailSent ? "Pris en charge" : "Non envoyé"}
                  </span>
                </div>
              )}

            </div>

            <button
              type="button"
              onClick={() => setNotificationResult(null)}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-[#263445] font-semibold text-xs rounded-xl transition-all cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
