export const couriers = ["Saad", "Wael", "Ayman", "Simo", "Amine"];
export type Line = {
  title: string;
  quantity: number;
  model: string;
  type: string;
  collection?: string;
  artworkRef: string;
  reserved: string[];
  make: number;
  blankId?: number;
};
export type Flow = {
  stage: string;
  simple?: boolean;
  productionCompletedAt?: string;
  packingStartedAt?: string;
  packedAt?: string;
  channel: string;
  lines: Line[];
  courier?: string;
  reason?: string;
  confirmedAt?: string;
  deliveredAt?: string;
  cashCollected?: number;
  cashReceived?: number;
  cashDifference?: number;
  returnChecks?: Record<string, boolean>;
  /** Set when a cancelled order is corrected to a return after its units were restocked. */
  stockRestoredOnCancel?: boolean;
  rework?: number;
  reworkLine?: number;
  reused?: number;
  legacy?: boolean;
  // Simplified tracking v2 additions
  shippedAt?: string;
  tracking?: string;
  deliveryFee?: number;
  cancelledAt?: string;
  returnedAt?: string;
  returnClosedAt?: string;
  attempts?: number;
  lastAttemptAt?: string;
  settlementId?: string;
  settledAt?: string;
  /** Automatic courier-fee charge removed from Finances by the user. */
  feeChargeHidden?: boolean;
  editedAt?: string;
  waSentAt?: string;
  waCount?: number;
};
export const roles: Record<string, string[]> = {
  map: ["Kaoutar", "Saad"],
  confirm: ["Kaoutar"],
  recall: ["Kaoutar"],
  reject: ["Kaoutar"],
  choose: ["Kaoutar"],
  start: ["Kaoutar", "Saad"],
  qc: ["Kaoutar"],
  beginPack: ["Kaoutar"],
  pack: ["Kaoutar"],
  assign: ["Ayman"],
  deliver: ["Ayman"],
  cash: ["Ayman"],
  return: ["Ayman"],
  restock: ["Kaoutar"],
  cancel: ["Kaoutar"],
  retry: ["Ayman"],
};
export function initialFlow(order: any): Flow {
  let raw: any[];
  try {
    raw = JSON.parse(order.line_items || order.lineItems || "null");
  } catch {
    raw = [];
  }
  if (!Array.isArray(raw) || !raw.length)
    raw = [
      {
        title: order.design,
        quantity: 1,
        model: order.model,
        type: order.type,
      },
    ];
  const stage: Record<string, string> = {
    "À confirmer": "À confirmer",
    "À produire": "À confirmer",
    "En production": "En production",
    "À livrer": "À attribuer",
    "En livraison": "En livraison",
    Livrée: "Espèces à remettre",
    "En retour": "Retour chez le livreur",
    Annulée: "Annulée",
  };
  if (Number(order.tracking_version ?? order.trackingVersion) === 2)
    return {
      simple: true,
      stage: "À confirmer",
      channel:
        order.shopify_order_id || order.shopifyOrderId
          ? "Shopify"
          : order.channel || "Vente directe",
      lines: raw.map((i) => ({
        title: i.title || order.design,
        collection: i.collection || order.collection,
        quantity: Math.max(1, Math.floor(Number(i.quantity) || 1)),
        model: i.model || order.model,
        type: i.type || order.type,
        artworkRef: "",
        reserved: [],
        make: Math.max(1, Math.floor(Number(i.quantity) || 1)),
      })),
    };
  return {
    stage: stage[order.status] || "À confirmer",
    channel:
      order.shopify_order_id || order.shopifyOrderId
        ? "Shopify"
        : order.channel || "Vente directe",
    legacy: !["À confirmer", "À produire"].includes(order.status),
    lines: raw.map((i) => ({
      title: i.title || order.design,
      quantity: Math.max(1, Math.floor(Number(i.quantity) || 1)),
      model: i.model || order.model,
      type: i.type || order.type,
      artworkRef: "",
      reserved: [],
      make: Math.max(1, Math.floor(Number(i.quantity) || 1)),
    })),
  };
}
export function assertStage(flow: Flow, stages: string[]) {
  if (!stages.includes(flow.stage))
    throw Error("Cette action n’est plus disponible. Actualisez la fiche.");
}
export function summaryStatus(stage: string) {
  if (["À confirmer", "À rappeler"].includes(stage)) return "À confirmer";
  if (["Choix du produit", "À fabriquer", "À refaire"].includes(stage))
    return "À produire";
  if (stage === "En production") return stage;
  if (["Contrôle qualité", "À emballer", "En emballage"].includes(stage))
    return "En production";
  if (["À attribuer", "À livrer"].includes(stage)) return "À livrer";
  if (stage === "En livraison" || stage === "Expédiée") return "En livraison";
  if (["Espèces à remettre", "Clôturée"].includes(stage)) return "Livrée";
  if (
    stage.startsWith("Retour") ||
    stage === "À ranger" ||
    stage === "Retour clôturé"
  )
    return "En retour";
  return "Annulée";
}
export function requiredText(value: unknown, label: string, max = 500) {
  const s = String(value || "").trim();
  if (!s) throw Error(label + " est obligatoire.");
  return s.slice(0, max);
}
export function quantity(value: unknown) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 999)
    throw Error("Quantité invalide.");
  return n;
}
export function compatible(unit: any, line: Line) {
  return (
    (unit.artwork_ref === line.artworkRef ||
      unit.artwork_ref === designKey(line.title)) &&
    unit.model === line.model &&
    unit.type === line.type &&
    unit.state === "available"
  );
}

export const designKey = (title: string) =>
  "design:" + title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function resolveOrderDesigns(lines: Line[], catalog: any[]): Line[] {
  return lines.map((line) => {
    if (line.artworkRef) return line;
    const key = designKey(line.title),
      matches = catalog.filter(
        (a) =>
          (designKey(a.name) === key || designKey(a.ref) === key) &&
          String(a.types).split(",").includes(line.type),
      );
    // Only a single exact match is safe. Otherwise keep the order's own design identity.
    return { ...line, artworkRef: matches.length === 1 ? matches[0].ref : key };
  });
}

const blankModel = (text: string) => {
  const match = text.match(
    /\b(?:iphone\s*)?(1[1-8])\s*(pro\s*max|pro|plus|mini|air)?\b/i,
  );
  return match
    ? (match[1] + (match[2] || "")).replace(/\s/g, "").toLowerCase()
    : null;
};
export function blankStockType(stock: any): string | undefined {
  if (["2D", "3D"].includes(stock.blankType || stock.blank_type))
    return stock.blankType || stock.blank_type;
  const types = Array.from(String(stock.item).matchAll(/\b(2D|3D)\b/gi), (m) =>
    m[1].toUpperCase(),
  );
  return new Set(types).size === 1 ? types[0] : undefined;
}
export function matchesBlank(stock: any, line: Line) {
  const type = blankStockType(stock);
  return (
    stock.category === "Pochettes vides" &&
    blankModel(String(stock.item)) === blankModel(line.model) &&
    !!blankModel(line.model) &&
    type === line.type
  );
}
export function planBlankConsumption(
  lines: Line[],
  stock: any[],
  reworkLine?: number,
  rework?: number,
) {
  const remaining = new Map<number, number>(
      stock.map((s) => [s.id, s.quantity]),
    ),
    consumptions = new Map<number, number>();
  lines.forEach((line, index) => {
    let needed =
      reworkLine === undefined
        ? line.make
        : index === reworkLine
          ? rework || 0
          : 0;
    if (!needed) return;
    const candidates = stock
      .filter((s) => matchesBlank(s, line))
      .sort((a, b) => a.id - b.id);
    if (!candidates.length)
      throw Error(
        "Ajoutez dans Stock une pochette vierge " +
          line.model +
          " " +
          line.type +
          ".",
      );
    for (const item of candidates) {
      const take = Math.min(needed, remaining.get(item.id) || 0);
      if (take) {
        remaining.set(item.id, (remaining.get(item.id) || 0) - take);
        consumptions.set(item.id, (consumptions.get(item.id) || 0) + take);
        needed -= take;
      }
      if (!needed) break;
    }
    if (needed)
      throw Error(
        "Stock de pochettes vierges insuffisant pour " +
          line.model +
          " " +
          line.type +
          ".",
      );
  });
  return consumptions;
}

// Active work queues; completed orders remain in the global order history.
export function workflowWindow(stage: string): string | null {
  if (["À confirmer", "À rappeler"].includes(stage)) return "Commandes";
  if (
    ["Choix du produit", "À fabriquer", "En production", "À refaire"].includes(
      stage,
    )
  )
    return "Production";
  if (["À emballer", "En emballage"].includes(stage)) return "Emballage";
  if (["À attribuer", "En livraison", "Espèces à remettre"].includes(stage))
    return "Livraison";
  if (["Retour chez le livreur", "À ranger"].includes(stage)) return "Retours";
  return null;
}

export function productionBucket(flow: Flow): string | null {
  if (["Choix du produit", "À fabriquer", "À refaire"].includes(flow.stage))
    return "pending";
  if (flow.stage === "En production") return "working";
  const made = flow.lines.some((l) => l.make > 0);
  if (
    made &&
    (flow.productionCompletedAt ||
      [
        "À emballer",
        "En emballage",
        "À attribuer",
        "En livraison",
        "Espèces à remettre",
        "Clôturée",
        "Retour chez le livreur",
        "À ranger",
        "Retour clôturé",
      ].includes(flow.stage))
  )
    return "done";
  return null;
}
export function packagingBucket(flow: Flow): string | null {
  if (flow.stage === "À emballer") return "pending";
  if (flow.stage === "En emballage") return "working";
  if (flow.stage === "À attribuer") return "done";
  return null;
}

export const simpleStages = [
  { stage: "À confirmer", tab: "Commandes", label: "Commandes reçues" },
  { stage: "En production", tab: "Production", label: "En production" },
  { stage: "À livrer", tab: "Livraison", label: "Produites, à livrer" },
  { stage: "Espèces à remettre", tab: "Remises", label: "Montants à remettre" },
  { stage: "Clôturée", tab: "Clôturées", label: "Clôturées" },
];

/** Board columns for the live operations view (tracking v2). */
export const boardStages = [
  { stage: "À confirmer", label: "À confirmer", short: "Confirmer" },
  { stage: "En production", label: "En production", short: "Production" },
  { stage: "À livrer", label: "Prêtes à expédier", short: "Prêtes" },
  { stage: "Expédiée", label: "En livraison", short: "Livraison" },
  { stage: "Espèces à remettre", label: "À encaisser", short: "Encaisser" },
] as const;
export const closedStages = ["Clôturée", "Annulée", "Retour clôturé"];
export const returnStage = "Retour en cours";
/** Stages where product lines may still be edited (nothing produced yet). */
export const productEditableStages = ["À confirmer", "En production"];
/** Stages where contact and amount may still be edited (not yet delivered). */
export const orderEditableStages = [
  "À confirmer",
  "En production",
  "À livrer",
  "Expédiée",
];

/** Stages after the parcel left the courier: amounts locked, products = record corrections. */
export const settledStages = [
  "Espèces à remettre",
  "Clôturée",
  "Retour en cours",
  "Retour clôturé",
];
/** Every stage where the Modifier form is available. */
export const anyEditStages = [...orderEditableStages, ...settledStages];

const strip = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
/** True when a city/address looks like Casablanca (incl. common spellings). */
export function isCasablanca(text?: string | null) {
  const t = strip(String(text || ""));
  if (!t.trim()) return true;
  return /\b(casa|casablanca|dar\s*el\s*beida|ain\s*sebaa|sidi\s*maarouf|maarif|bouskoura|hay\s*hassani|ain\s*chock|sidi\s*bernoussi|anfa|bourgogne|oulfa|californie)\b/.test(
    t,
  );
}
/** Clean label: trims, collapses spaces, capitalises first letter. */
export function cleanLabel(value: unknown, max = 120) {
  const s = String(value ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
/** Grouping key so "Personnalisée", "personnalisee " count together. */
export const labelKey = (value: unknown) =>
  strip(String(value ?? ""))
    .replace(/\s+/g, " ")
    .trim();
/** iPhone model normalisation: "13 pro max" -> "iPhone 13 Pro Max". */
export function cleanModel(value: unknown) {
  const raw = String(value ?? "").trim();
  const m = raw.match(/(?:iphone\s*)?(\d{2})\s*(pro\s*max|pro|plus|mini|air)?/i);
  if (!m) return cleanLabel(raw, 80);
  const variant = (m[2] || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace("Mini", "mini");
  return ("iPhone " + m[1] + (variant ? " " + variant : "")).trim();
}
