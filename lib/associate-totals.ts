import type { AssociateContribution } from "./associate-contributions";
export function associateTotals(
  entries: AssociateContribution[],
  names: readonly string[],
) {
  return names.map((name) => {
    let credit = 0,
      debit = 0;
    for (const entry of entries) {
      if (entry.label !== name || !Number.isFinite(entry.amount)) continue;
      const amount = Math.round(entry.amount * 100);
      if (entry.direction === "credit") credit += amount;
      else if (entry.direction === "debit") debit += amount;
    }
    return {
      name,
      credit: credit / 100,
      debit: debit / 100,
      net: (credit - debit) / 100,
    };
  });
}
