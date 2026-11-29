import { orderReference } from "@/lib/order-details";
import { type Flow, isCasablanca, labelKey } from "@/lib/workflow";

export type OpsOrder = {
  id: number;
  trackingVersion: number | null;
  phone: string | null;
  manualReference: string | null;
  channel: string;
  shopifyOrderId: string | null;
  shopifyOrderName: string | null;
  lineItems: string | null;
  customer: string;
  deliveryAddress: string | null;
  city: string | null;
  subtotal: number | null;
  shippingFee: number | null;
  shippingTitle: string | null;
  comment: string | null;
  collection: string;
  design: string;
  model: string;
  type: string;
  amount: number;
  status: string;
  createdAt: string;
};
export type OpsFlow = Flow & { orderId: number; revision: number };
export type Courier = {
  name: string;
  kind: "internal" | "company";
  fee_per_delivered: number;
  fee_per_return: number;
  zone: string;
  active: number;
};
export type OpsData = {
  orders: OpsOrder[];
  flows: OpsFlow[];
  couriers: Courier[];
  operator: string | null;
  serverTime?: string;
  buildId?: string;
};
export type Row = { order: OpsOrder; flow?: OpsFlow; stage: string };

export const money = (n: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(n || 0) +
  " DH";
export const ref = orderReference;

const TZ = "Africa/Casablanca";
/** YYYY-MM-DD in Morocco time. */
export const dayKey = (d: string | number | Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(d));
export const shortDate = (d: string) =>
  new Date(d).toLocaleDateString("fr-MA", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
  });
export const dateTime = (d: string) =>
  new Date(d).toLocaleString("fr-MA", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export function ago(d?: string, now = Date.now()) {
  if (!d) return "";
  const m = Math.max(0, Math.round((now - Date.parse(d)) / 60000));
  if (m < 1) return "à l’instant";
  if (m < 60) return m + " min";
  const h = Math.round(m / 60);
  if (h < 24) return h + " h";
  const j = Math.round(h / 24);
  return j + " j";
}
export const hoursSince = (d?: string, now = Date.now()) =>
  d ? (now - Date.parse(d)) / 3600000 : 0;

export type Item = {
  title: string;
  quantity: number;
  model: string;
  type: string;
  collection?: string;
  variant?: string;
};
export function itemsOf(order: OpsOrder, flow?: OpsFlow): Item[] {
  if (flow?.lines?.length)
    return flow.lines.map((l) => ({
      title: l.title,
      quantity: l.quantity,
      model: l.model,
      type: l.type,
      collection: l.collection,
    }));
  try {
    const parsed = JSON.parse(order.lineItems || "null");
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {}
  return [
    {
      title: order.design,
      quantity: 1,
      model: order.model,
      type: order.type,
      collection: order.collection,
    },
  ];
}
export const itemCount = (items: Item[]) =>
  items.reduce((n, i) => n + (Number(i.quantity) || 1), 0);

/** Operational stage for any order (new flow, or mapped from legacy status). */
const legacyStage: Record<string, string> = {
  "À confirmer": "À confirmer",
  "À produire": "En production",
  "En production": "En production",
  "À livrer": "À livrer",
  "En livraison": "Expédiée",
  Livrée: "Clôturée",
  "En retour": "Retour en cours",
  Annulée: "Annulée",
};
export function stageOf(order: OpsOrder, flow?: OpsFlow) {
  if (flow?.simple) return flow.stage;
  if (flow) {
    const s = flow.stage;
    if (["À confirmer", "À rappeler"].includes(s)) return "À confirmer";
    if (
      [
        "Choix du produit",
        "À fabriquer",
        "En production",
        "À refaire",
        "Contrôle qualité",
        "À emballer",
        "En emballage",
      ].includes(s)
    )
      return "En production";
    if (s === "À attribuer") return "À livrer";
    if (s === "En livraison") return "Expédiée";
    if (s === "Espèces à remettre" || s === "Clôturée") return s;
    if (s === "Retour chez le livreur" || s === "À ranger")
      return "Retour en cours";
    if (s === "Retour clôturé") return s;
    return "Annulée";
  }
  return legacyStage[order.status] || "À confirmer";
}

export const stageLabel: Record<string, string> = {
  "À confirmer": "À confirmer",
  "En production": "En production",
  "À livrer": "Prête à expédier",
  Expédiée: "En livraison",
  "Espèces à remettre": "À encaisser",
  Clôturée: "Clôturée",
  Annulée: "Annulée",
  "Retour en cours": "Retour en cours",
  "Retour clôturé": "Retour clôturé",
};
export const stageTone: Record<string, string> = {
  "À confirmer": "tone-amber",
  "En production": "tone-violet",
  "À livrer": "tone-blue",
  Expédiée: "tone-sky",
  "Espèces à remettre": "tone-green",
  Clôturée: "tone-grey",
  Annulée: "tone-red",
  "Retour en cours": "tone-red",
  "Retour clôturé": "tone-grey",
};

export const sourceOf = (o: OpsOrder) =>
  o.shopifyOrderId ? "Shopify" : o.channel === "WhatsApp" ? "WhatsApp" : "Vente directe";

export const cityOf = (o: OpsOrder) => o.city || "";
export const outsideCasa = (o: OpsOrder) =>
  !isCasablanca(o.city || o.deliveryAddress);

/** Suggested courier: delivery company outside Casablanca, else first internal. */
export function suggestCourier(o: OpsOrder, couriers: Courier[]) {
  const active = couriers.filter((c) => c.active);
  if (outsideCasa(o))
    return (
      active.find((c) => c.zone === "hors-casablanca") ||
      active.find((c) => c.kind === "company")
    )?.name;
  return active.find((c) => c.kind === "internal")?.name;
}

/** Needs attention before production can be validated. */
export function missingInfo(items: Item[]) {
  return items.some((i) => !i.model || i.model === "À préciser");
}

export function buildRows(data: OpsData): Row[] {
  const flows = new Map(data.flows.map((f) => [f.orderId, f]));
  return data.orders.map((order) => {
    const flow = flows.get(order.id);
    return { order, flow, stage: stageOf(order, flow) };
  });
}

/** Display label that merges spelling variants ("Personnalisée"/"personnalisee"). */
export function groupCounts<T>(
  list: T[],
  label: (t: T) => string,
  weight: (t: T) => number = () => 1,
) {
  const groups = new Map<string, { labels: Map<string, number>; n: number }>();
  for (const t of list) {
    const raw = (label(t) || "À préciser").trim() || "À préciser";
    const key = labelKey(raw);
    const g = groups.get(key) || { labels: new Map(), n: 0 };
    g.labels.set(raw, (g.labels.get(raw) || 0) + 1);
    g.n += weight(t);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => {
      const best = [...g.labels.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return [best, g.n] as [string, number];
    })
    .sort((a, b) => b[1] - a[1]);
}

export async function postAction(body: Record<string, unknown>) {
  const r = await fetch("/api/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw Error(d.error || "Action impossible.");
  return d;
}
