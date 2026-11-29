import { expenseDetails } from "./expense-details";
export type AssociateContribution = {
  id: string;
  label: string;
  operationDate: string;
  category: string;
  amount: number;
  direction: "debit" | "credit" | null;
  revision: number;
  createdAt: string;
};

export const associateNames = ["Wael", "Saad", "Ayman"];
export function contributionDetails(data: Record<string, unknown>) {
  const details = expenseDetails(data);
  if (!associateNames.includes(details.label))
    throw Error("Choisissez Wael, Saad ou Ayman.");
  if (!["debit", "credit"].includes(String(data.direction)))
    throw Error("Choisissez Débit ou Crédit.");
  return {
    ...details,
    direction: String(data.direction) as "debit" | "credit",
  };
}
