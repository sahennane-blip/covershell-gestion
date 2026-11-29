export type Expense = {
  id: number;
  label: string;
  category: string;
  amount: number;
  createdAt: string;
  operationDate: string | null;
  revision: number;
};
export function expenseDetails(data: Record<string, unknown>) {
  const label = String(data.label || "").trim(),
    category = String(data.category || "").trim(),
    amount = Number(data.amount),
    operationDate = String(data.operationDate || "");
  if (
    !label ||
    label.length > 120 ||
    !category ||
    category.length > 80 ||
    !Number.isFinite(amount) ||
    amount <= 0
  )
    throw Error("Vérifiez le libellé, la catégorie et le montant.");
  const date = new Date(operationDate + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(operationDate) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== operationDate
  )
    throw Error("Renseignez une date d’opération valide.");
  return { label, category, amount, operationDate };
}
export function todayInCasablanca() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Casablanca",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return part("year") + "-" + part("month") + "-" + part("day");
}
