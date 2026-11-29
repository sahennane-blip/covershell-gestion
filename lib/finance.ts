type CashFlow = {
  cashCollected?: number;
  cashReceived?: number;
  courier?: string;
  deliveryFee?: number;
  stage?: string;
  feeChargeHidden?: boolean;
};
export type FinanceSummary = {
  openingBalance: number;
  cashReceived: number;
  pendingCollection: number;
  expenseTotal: number;
  indicativeBalance: number;
  courierBalances: { courier: string; amount: number }[];
  deliveryFees: number;
  /** Courier fees of collected orders, shown as automatic charges. */
  autoCharges: number;
};

/** A delivered order is "encaissée" once closed: its courier fee becomes a charge. */
export const isFeeCharged = (f: CashFlow) =>
  f.stage === "Clôturée" && cents(f.deliveryFee) > 0 && !f.feeChargeHidden;
const cents = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export function financeSummary(
  flows: CashFlow[],
  expenses: { amount: number }[],
  openingBalance: number,
): FinanceSummary {
  let received = 0,
    pending = 0,
    fees = 0,
    auto = 0;
  const couriers = new Map<string, number>();
  for (const f of flows) {
    received += cents(f.cashReceived);
    fees += cents(f.deliveryFee);
    // Delivery-company fees are kept by them; a shortfall stays owed after closing.
    const remaining = Math.max(
      0,
      cents(f.cashCollected) - cents(f.deliveryFee) - cents(f.cashReceived),
    );
    pending += remaining;
    // The courier kept its fee: count the transfer gross and the fee as a charge,
    // so the balance is unchanged but the charge is visible.
    if (isFeeCharged(f)) auto += cents(f.deliveryFee);
    if (remaining) {
      const name = f.courier || "Livreur non renseigné";
      couriers.set(name, (couriers.get(name) || 0) + remaining);
    }
  }
  received += auto;
  const charges = expenses.reduce((sum, e) => sum + cents(e.amount), 0) + auto,
    opening = cents(openingBalance);
  return {
    openingBalance: opening / 100,
    cashReceived: received / 100,
    pendingCollection: pending / 100,
    expenseTotal: charges / 100,
    indicativeBalance: (opening + received - charges) / 100,
    deliveryFees: fees / 100,
    autoCharges: auto / 100,
    courierBalances: Array.from(couriers, ([courier, amount]) => ({
      courier,
      amount: amount / 100,
    })).sort((a, b) => a.courier.localeCompare(b.courier)),
  };
}
