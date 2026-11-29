export function orderReference(order: {
  id: number;
  shopifyOrderName?: string | null;
  shopifyOrderId?: string | null;
  manualReference?: string | null;
  channel?: string;
}) {
  if (order.shopifyOrderName) return order.shopifyOrderName;
  if (order.shopifyOrderId) return "#" + order.shopifyOrderId;
  return (
    order.manualReference ||
    (order.channel === "WhatsApp" ? "WA-" : "VD-") +
      String(order.id).padStart(4, "0")
  );
}
export function phoneNumber(value: unknown, required = false) {
  const phone = String(value || "").trim();
  if (!phone) {
    if (required) throw Error("Le numéro de téléphone est obligatoire.");
    return "";
  }
  const digits = phone.replace(/\D/g, "");
  if (
    phone.length > 40 ||
    digits.length < 6 ||
    digits.length > 18 ||
    !/^[+\d() .-]+$/.test(phone)
  )
    throw Error("Numéro de téléphone invalide.");
  return phone;
}
export function shopifyPhone(order: any) {
  for (const value of [
    order.shipping_address?.phone,
    order.phone,
    order.customer?.phone,
    order.billing_address?.phone,
  ]) {
    try {
      const phone = phoneNumber(value);
      if (phone) return phone;
    } catch {
      /* Ignore malformed source values rather than dropping an order. */
    }
  }
  return "";
}
