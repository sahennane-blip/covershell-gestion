import React from "react";
import { todayInCasablanca, type Expense } from "@/lib/expense-details";
const categories = [
  "Emballage",
  "Pochettes vides",
  "Livraison",
  "Impression",
  "Marketing",
  "Autre",
];
export default function ExpenseFields({ expense }: { expense?: Expense }) {
  const options =
    expense && !categories.includes(expense.category)
      ? [expense.category, ...categories]
      : categories;
  return (
    <>
      <label>
        Libellé
        <input
          name="label"
          required
          maxLength={120}
          defaultValue={expense?.label || ""}
          placeholder="Ex. Film de sublimation"
        />
      </label>
      <label>
        Catégorie
        <select
          name="category"
          defaultValue={expense?.category || categories[0]}
        >
          {options.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Date de l’opération
        <input
          name="operationDate"
          type="date"
          required
          defaultValue={
            expense ? expense.operationDate || "" : todayInCasablanca()
          }
        />
      </label>
      <label>
        Montant (DH)
        <input
          name="amount"
          type="number"
          min="0.01"
          step="0.01"
          required
          defaultValue={expense?.amount}
        />
      </label>
    </>
  );
}
