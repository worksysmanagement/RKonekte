import { showSystemToast } from "@/components/ui/SystemToast";

export async function checkSignature(right: "authorization" | "leave" | "salary") {
  try {
    const res = await fetch(`/api/admin/signatures?check=${right}`, { cache: "no-store" });
    const data = await res.json();
    if (res.ok && data.allowed === true) return true;
    showSystemToast(data.error || "Vous n’êtes pas autorisé à signer ce document.", "error");
  } catch {
    showSystemToast("Impossible de vérifier vos droits de signature. Réessayez.", "error");
  }
  return false;
}
