/** Other money coming in (outside orders). Dates after today are planned, not yet in the balance. */
export const INCOME_CATEGORIES = [
  "Vente de matériel",
  "Apport / investissement",
  "Remboursement",
  "Prestation / service",
  "Subvention / aide",
  "Autre",
];
export type Income = {
  id: number;
  operationDate: string;
  label: string;
  category: string;
  amount: number;
  createdAt: string;
  createdBy: string | null;
  revision: number;
};
export const today = () => new Date().toISOString().slice(0, 10);
export const isReceived = (i: { operationDate: string }, day = today()) =>
  i.operationDate <= day;

export function incomeDetails(d: Record<string, unknown>) {
  const label = String(d.label || "").trim().replace(/\s+/g, " ").slice(0, 160);
  if (!label) throw Error("Le libellé est obligatoire.");
  const category = String(d.category || "").trim().slice(0, 60) || "Autre";
  const amount = Math.round(Number(d.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000)
    throw Error("Montant invalide.");
  const operationDate = String(d.operationDate || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(operationDate) || Number.isNaN(Date.parse(operationDate)))
    throw Error("Date invalide.");
  return { label, category, amount, operationDate };
}
