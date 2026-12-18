// Accepte les espaces de milliers et les décimales françaises ou anglaises.
export function salaryAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.replace(/\s/g, "").split(/[.,]/);
  const cents = Number(whole + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}

export function salaryDifference(previous: number, next: number, currency: string) {
  const change = (Math.round(next * 100) - Math.round(previous * 100)) / 100;
  const amount = change.toLocaleString("fr-FR", { signDisplay: "exceptZero", maximumFractionDigits: 2 });
  const percent = previous > 0
    ? (change / previous).toLocaleString("fr-FR", { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 2 })
    : "";
  return amount + " " + currency + (percent ? " (" + percent + ")" : "");
}
