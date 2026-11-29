import { isCasablanca } from "@/lib/workflow";

/** Delivery fee outside Casablanca (DH). Casablanca: included. */
export const OUTSIDE_CASA_FEE = 20;

type Line = { title: string; model: string; quantity: number };
type OrderLike = {
  customer: string;
  amount: number;
  deliveryAddress: string | null;
  city: string | null;
  subtotal?: number | null;
  shippingFee?: number | null;
};

/** Product price, delivery fee and total (delivery is added to products). */
export function priceBreakdown(order: OrderLike) {
  const total = Number(order.amount) || 0;
  const fee = order.shippingFee ?? 0;
  const products = order.subtotal ?? Math.max(0, total - fee);
  const outside = !isCasablanca(order.city || order.deliveryAddress);
  return {
    products,
    fee,
    total,
    outside,
    // Client outside Casablanca who picked (free) Casablanca delivery.
    feeMissing: outside && fee === 0,
  };
}

const dh = (n: number) =>
  (Math.round(n * 100) / 100).toLocaleString("fr-MA").replace(/ /g, " ") + " DH";

/** CoverShell order confirmation message (FR + Darija). */
export function confirmationMessage(order: OrderLike, lines: Line[]) {
  const { products, fee, total } = priceBreakdown(order);
  const items = lines
    .map(
      (l) =>
        `📦 ${l.quantity > 1 ? l.quantity + " × " : ""}${l.title}  - ${
          l.model && l.model !== "À préciser" ? l.model : "Modèle à confirmer"
        }`,
    )
    .join("\n");
  const address = [order.deliveryAddress, order.city]
    .filter(Boolean)
    .filter((v, i, a) => i === 0 || !String(a[0]).toLowerCase().includes(String(v).toLowerCase()))
    .join(", ");
  const name = order.customer.replace(/[\s\-–—.,]+$/u, "").replace(/^[\s\-–—]+/u, "").trim();
  return `Bonjour ${name} مرحبا

Merci pour votre commande CoverShell :

${items}

📦 Prix Produit : ${dh(products)}
🚚 Livraison : ${fee > 0 ? dh(fee) : "Inclus"}
💰 Total : ${dh(total)}
A Payer au livreur — الدفع عند الاستلام

📍 العنوان : Adresse

${address || "—"}
تأكد من العنوان مزيان قبل ما تأكد 🙏
Vérifiez bien l'adresse avant de confirmer.`;
}

/** wa.me link with the message pre-filled (Moroccan numbers normalised). */
export function whatsappUrl(phone: string | null | undefined, text: string) {
  if (!phone) return null;
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "212" + d.slice(1);
  if (d.length === 9 && /^[5-7]/.test(d)) d = "212" + d;
  if (d.length < 11) return null;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
