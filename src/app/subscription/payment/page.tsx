"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileText, ShieldCheck, Upload } from "lucide-react";
import { PaymentAccountLogo, readPaymentProofFile } from "@/components/subscription/PaymentVisuals";
import { formatMoney, SubscriptionPlanOption, PaymentAccountConfig } from "@/lib/utils/subscription";

interface PortalData {
  organization: { name: string; subscriptionExpiresAt: number | null };
  plans: SubscriptionPlanOption[];
  paymentAccounts: PaymentAccountConfig[];
  pendingRenewal: {
    durationMonths: number;
    amountExpected: number;
    currency: string;
    paymentMethod: string;
    paymentReference: string | null;
    proofFileName: string | null;
    createdAt: number;
  } | null;
}

export default function SubscriptionPaymentPortalPage() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [durationMonths, setDurationMonths] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [proofDataUrl, setProofDataUrl] = useState("");
  const [proofFileName, setProofFileName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const portalToken = new URLSearchParams(window.location.search).get("token") || "";
    setToken(portalToken);
    if (!portalToken) {
      setError("Ce lien de paiement est invalide ou incomplet.");
      setLoading(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);
    fetch(`/api/public/subscription/portal?token=${encodeURIComponent(portalToken)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Impossible de charger le formulaire.");
        return json as PortalData;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        if (json.plans?.length) setDurationMonths(json.plans[0].durationMonths);
        if (json.paymentAccounts?.length === 1) setPaymentMethod(json.paymentAccounts[0].label);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.name === "AbortError"
          ? "Le chargement prend trop de temps. Vérifiez votre connexion puis réessayez."
          : err?.message || "Impossible de charger le formulaire.");
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, []);

  const selectedPlan = useMemo(
    () => data?.plans.find((plan) => plan.durationMonths === durationMonths) || null,
    [data?.plans, durationMonths]
  );

  const handleProofChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const proof = await readPaymentProofFile(file);
      setProofDataUrl(proof.dataUrl);
      setProofFileName(proof.fileName);
    } catch (err: any) {
      setError(err?.message || "Impossible de lire ce fichier.");
    } finally {
      event.target.value = "";
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!paymentMethod) return setError("Choisissez un moyen de paiement.");
    if (!proofDataUrl && paymentReference.trim().length < 3) {
      return setError("Ajoutez la preuve de paiement ou saisissez une référence valide.");
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/subscription/portal?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ durationMonths, paymentMethod, paymentReference, proofDataUrl, proofFileName }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Impossible d'envoyer votre demande.");
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message || "Erreur réseau lors de l'envoi de votre demande.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F4F6F9] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 rounded-2xl bg-[#062653] px-6 py-5 text-white shadow-sm">
          <div className="mb-4 inline-flex rounded-lg bg-white px-3 py-2 shadow-sm">
            <img
              src="/logo-rkonekte.png"
              alt="RKonekte"
              className="h-10 w-44 object-contain"
            />
          </div>
          <div className="text-xs font-semibold uppercase tracking-wider text-white/70">Portail officiel de paiement · RKonekte</div>
          <h1 className="mt-2 text-2xl font-bold">Renouveler votre abonnement</h1>
          {data?.organization && <p className="mt-1 text-sm text-white/80">Compte : {data.organization.name}</p>}
        </header>

        {loading ? (
          <section className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500 shadow-sm">Chargement du formulaire de paiement…</section>
        ) : error && !data ? (
          <section className="rounded-2xl bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-semibold text-rose-700">{error}</p>
            <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-[#062653] px-4 py-2 text-sm font-bold text-white">Réessayer</button>
          </section>
        ) : submitted ? (
          <section className="rounded-2xl bg-white p-8 text-center shadow-sm">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="mt-4 text-xl font-bold text-[#062653]">Demande envoyée</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Votre preuve a été transmise à RKonekte et enregistrée pour vérification manuelle. Vous recevrez un e-mail récapitulatif du plan choisi. Votre abonnement sera renouvelé après validation.</p>
          </section>
        ) : data ? (
          <form onSubmit={handleSubmit} className="space-y-5">
            {data.pendingRenewal && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Une demande est déjà en attente ({data.pendingRenewal.durationMonths} mois, {data.pendingRenewal.paymentMethod}). Contactez RKonekte si vous devez la remplacer.
              </div>
            )}

            <section className="rounded-2xl bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-base font-bold text-[#062653]">1. Choisissez un plan</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {data.plans.map((plan) => (
                  <button key={plan.durationMonths} type="button" onClick={() => setDurationMonths(plan.durationMonths)} className={`rounded-xl border p-4 text-left ${durationMonths === plan.durationMonths ? "border-[#FF7900] bg-orange-50 ring-1 ring-[#FF7900]" : "border-slate-200 hover:border-slate-400"}`}>
                    <span className="block text-sm font-bold text-[#062653]">{plan.label}</span>
                    <span className="mt-2 block text-xl font-extrabold text-[#062653]">{formatMoney(plan.price, plan.currency)}</span>
                    {plan.discountPct > 0 && <span className="mt-1 block text-xs text-emerald-700">Remise {plan.discountPct}%</span>}
                  </button>
                ))}
              </div>
              {selectedPlan && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">Plan sélectionné : <strong>{selectedPlan.label}</strong> · Montant : <strong>{formatMoney(selectedPlan.price, selectedPlan.currency)}</strong></p>}
            </section>

            <section className="rounded-2xl bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-base font-bold text-[#062653]">2. Effectuez le paiement</h2>
              <div className="mt-4 space-y-3">
                {data.paymentAccounts.map((account) => (
                  <button key={account.id} type="button" onClick={() => setPaymentMethod(account.label)} className={`flex w-full items-center gap-4 rounded-xl border p-4 text-left ${paymentMethod === account.label ? "border-[#FF7900] bg-orange-50 ring-1 ring-[#FF7900]" : "border-slate-200 hover:border-slate-400"}`}>
                    <PaymentAccountLogo account={account} />
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm text-[#062653]">{account.label} · {account.accountName}</strong>
                      <span className="mt-1 block break-all font-mono text-sm font-bold text-slate-800">{account.accountNumber}</span>
                      <span className="mt-1 block text-xs text-slate-600">{account.instructions}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-base font-bold text-[#062653]">3. Envoyez votre preuve</h2>
              <div className="mt-4 space-y-4">
                <label className="block text-xs font-semibold text-slate-600">Référence de transaction (facultatif si vous joignez une preuve)
                  <input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-orange-500" placeholder="Numéro de transaction" />
                </label>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-5 text-sm font-semibold text-[#062653] hover:border-orange-500 hover:bg-orange-50">
                  <Upload className="h-4 w-4 text-[#FF7900]" />
                  {proofFileName ? "Remplacer la preuve" : "Importer une preuve (image ou PDF, max. 5 Mo)"}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf" className="sr-only" onChange={handleProofChange} />
                </label>
                {proofFileName && <div className="flex items-center gap-2 text-xs text-slate-600"><FileText className="h-4 w-4" />{proofFileName}</div>}
                {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
                <button type="submit" disabled={submitting || Boolean(data.pendingRenewal)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF7900] px-5 py-3 text-sm font-bold text-white hover:bg-[#E66D00] disabled:cursor-not-allowed disabled:opacity-60">
                  <ShieldCheck className="h-4 w-4" />
                  {submitting ? "Envoi en cours…" : "Envoyer à RKonekte pour validation"}
                </button>
              </div>
            </section>
          </form>
        ) : null}

        <p className="mt-5 text-center text-xs text-slate-500">Ce lien sécurisé est associé uniquement au compte de votre entreprise.</p>
      </div>
    </main>
  );
}
