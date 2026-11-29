import { env } from "cloudflare:workers";
import { getDb } from "@/db";
import { orders, workflowSettings } from "@/db/schema";
import { shopifyPhone } from "@/lib/order-details";
import { cleanLabel } from "@/lib/workflow";
import { storeCatalog } from "@/lib/store-catalog";
import { and, desc, eq, isNull, isNotNull } from "drizzle-orm";

type Item = {
  title?: string;
  name?: string;
  variant_title?: string;
  sku?: string;
  quantity?: number;
  product_id?: number;
};
export type Order = {
  phone?: string;
  id?: number;
  name?: string;
  created_at?: string;
  currency?: string;
  total_price?: string;
  subtotal_price?: string;
  total_shipping_price_set?: { shop_money?: { amount?: string } };
  shipping_lines?: { title?: string; price?: string }[];
  note?: string;
  line_items?: Item[];
  shipping_address?: Record<string, string>;
  billing_address?: Record<string, string>;
  customer?: { first_name?: string; last_name?: string; phone?: string };
};
const modelFrom = (s: string) =>
  s.match(/iPhone\s*(1[1-8])\s*(Pro Max|Pro|Plus|Air|mini)?/i)?.[0] ||
  "À préciser";
const typeFrom = (s: string) =>
  /\b3D\b/i.test(s) ? "3D" : "2D"; // 2D only since Nov. 2026
const addressFrom = (a?: Record<string, string>) =>
  a
    ? [a.address1, a.address2, a.city, a.province, a.zip, a.country]
        .filter(Boolean)
        .join(", ")
    : "";
const settings = () => {
  const e = env as unknown as Record<string, string>;
  return { url: e.SHOPIFY_GATEWAY_URL, token: e.SHOPIFY_GATEWAY_TOKEN };
};
export function gatewaySettings() {
  return settings();
}
export async function syncShopifyOrders() {
  const { url, token } = settings();
  if (!url || !token) return;
  const db = getDb();
  const [sample] = await db
    .select()
    .from(orders)
    .where(
      and(eq(orders.id, 1), eq(orders.shopifyOrderId, "820982911946154500")),
    );
  if (
    sample?.shopifyOrderName === "#9999" &&
    sample.customer === "Steve Shipper"
  ) {
    const removed = await fetch(`${url}/api/orders`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    if (!removed.ok) throw new Error(`Test cleanup returned ${removed.status}`);
    await db
      .delete(orders)
      .where(
        and(eq(orders.id, 1), eq(orders.shopifyOrderId, "820982911946154500")),
      );
  }
  const [last] = await db
    .select({ gatewaySeq: orders.gatewaySeq })
    .from(orders)
    .orderBy(desc(orders.gatewaySeq))
    .limit(1);
  const [savedCursor] = await db
    .select()
    .from(workflowSettings)
    .where(eq(workflowSettings.key, "shopify_import_cursor"));
  const [ignoredRow] = await db
    .select()
    .from(workflowSettings)
    .where(eq(workflowSettings.key, "ignored_shopify_order_ids"));
  const ignored = new Set<string>(
    ignoredRow ? JSON.parse(ignoredRow.value) : [],
  );
  let cursor = Math.max(last?.gatewaySeq || 0, Number(savedCursor?.value) || 0);
  const response = await fetch(`${url}/api/orders?after=${cursor}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Gateway returned ${response.status}`);
  const { orders: entries } = (await response.json()) as {
    orders: { id: number; payload: string }[];
  };
  for (const entry of entries) {
    try {
      const order = JSON.parse(entry.payload) as Order;
      cursor = Math.max(cursor, entry.id);
      if (ignored.has(String(order.id))) continue;
      if (
        !order.id ||
        !order.name ||
        !Array.isArray(order.line_items) ||
        order.currency !== "MAD"
      )
        continue;
      await insertShopifyOrder(order, entry.id);
    } catch (e) {
      console.error("Shopify import row failed", entry.id, e);
      throw e;
    }
  }
  if (entries.length)
    await env
      .DB!.prepare(
        "INSERT INTO workflow_settings(key,value) VALUES('shopify_import_cursor',?) ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(workflow_settings.value AS INTEGER),CAST(excluded.value AS INTEGER)) AS TEXT)",
      )
      .bind(String(cursor))
      .run();
  await backfillPhones(url, token);
}

async function backfillPhones(url: string, token: string) {
  const db = getDb();
  const missing = await db
    .select({ id: orders.shopifyOrderId })
    .from(orders)
    .where(
      and(
        isNull(orders.phone),
        isNull(orders.deletedAt),
        isNotNull(orders.shopifyOrderId),
      ),
    );
  const pending = new Set(missing.map((o) => o.id));
  let after = 0;
  while (pending.size) {
    const r = await fetch(`${url}/api/orders?after=${after}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!r.ok) return;
    const data = (await r.json()) as {
      orders: { id: number; payload: string }[];
    };
    if (!data.orders.length) return;
    for (const entry of data.orders) {
      const order = JSON.parse(entry.payload) as Order,
        key = String(order.id);
      if (pending.has(key)) {
        await db
          .update(orders)
          .set({ phone: shopifyPhone(order) })
          .where(and(eq(orders.shopifyOrderId, key), isNull(orders.phone)));
        pending.delete(key);
      }
    }
    const next = Math.max(...data.orders.map((e) => e.id));
    if (next <= after) return;
    after = next;
    if (data.orders.length < 100) return;
  }
}

/** Map one Shopify order payload to a CoverShell order (idempotent). */
export async function insertShopifyOrder(order: Order, seq: number | null = null) {
  const db = getDb();
  if (
    !order.id ||
    !order.name ||
    !Array.isArray(order.line_items) ||
    order.currency !== "MAD"
  )
    return false;
  const [ignoredRow] = await db
    .select()
    .from(workflowSettings)
    .where(eq(workflowSettings.key, "ignored_shopify_order_ids"));
  if (ignoredRow && (JSON.parse(ignoredRow.value) as string[]).includes(String(order.id)))
    return false;
  const amount = Number(order.total_price);
  if (!Number.isFinite(amount) || amount < 0) return false;
  // Real collection names (for analytics) from the public store catalogue.
  let collectionOf = (_id?: number) => "Shopify";
  try {
    const catalog = await storeCatalog();
    const names = new Map(catalog.collections.map((c) => [c.id, c.title]));
    const generic = /^(all|tous|toutes|home|accueil|frontpage|best|nouveau|new|promo|sale|black)/i;
    collectionOf = (id?: number) => {
      const product = catalog.products.find((p) => p.id === String(id));
      const titles = (product?.collectionIds || [])
        .map((c) => names.get(c) || "")
        .filter((t) => t && !generic.test(t));
      return titles[0] || "Shopify";
    };
  } catch (e) {
    console.error("Catalogue indisponible pour l’import", e);
  }
  const items = order.line_items.map((item) => {
    const title = String(
      item.title || item.name || "Produit Shopify",
    ).slice(0, 180);
    const variant = String(item.variant_title || "");
    const sku = String(item.sku || "");
    return {
      title,
      variant,
      sku,
      quantity: Math.max(1, Math.min(999, Number(item.quantity) || 1)),
      model: modelFrom(title + " " + variant),
      type: typeFrom(title + " " + variant + " " + sku),
      collection: collectionOf(item.product_id),
      productId: item.product_id || null,
    };
  });
  const customer =
    [
      order.shipping_address?.first_name || order.customer?.first_name,
      order.shipping_address?.last_name || order.customer?.last_name,
    ]
      .filter(Boolean)
      .join(" ") || "Client Shopify";
  const address =
    addressFrom(order.shipping_address) ||
    addressFrom(order.billing_address);
  await db
    .insert(orders)
    .values({
      trackingVersion: 2,
      phone: shopifyPhone(order),
      channel: "Shopify",
      shopifyOrderId: String(order.id),
      shopifyOrderName: String(order.name).slice(0, 80),
      lineItems: JSON.stringify(items),
      gatewaySeq: seq,
      customer: customer.slice(0, 120),
      deliveryAddress: address.slice(0, 500),
    city: cleanLabel(order.shipping_address?.city || order.billing_address?.city, 80) || null,
      ...shopifyPrices(order),
      comment: String(order.note || "").slice(0, 2000),
      collection: items[0]?.collection || "Shopify",
      design: items[0]?.title || "Commande Shopify",
      model: items[0]?.model || "À préciser",
      type: items[0]?.type || "À préciser",
      amount,
      status: "À confirmer",
      createdAt: order.created_at || new Date().toISOString(),
    })
    .onConflictDoNothing({ target: orders.shopifyOrderId });
  return true;
}

/** Verify a Shopify webhook HMAC (base64 SHA-256 of the raw body). */
export async function verifyShopifyHmac(body: string, hmac: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  );
  const expected = btoa(String.fromCharCode(...sig));
  if (expected.length !== hmac.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++)
    diff |= expected.charCodeAt(i) ^ hmac.charCodeAt(i);
  return diff === 0;
}

/** Product subtotal, shipping fee and shipping option chosen at checkout. */
export function shopifyPrices(order: Order) {
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const shipping =
    num(order.total_shipping_price_set?.shop_money?.amount) ??
    (order.shipping_lines || []).reduce((s, l) => s + (num(l.price) || 0), 0);
  const total = num(order.total_price);
  const subtotal =
    num(order.subtotal_price) ?? (total !== null ? total - (shipping || 0) : null);
  return {
    subtotal,
    shippingFee: shipping ?? 0,
    shippingTitle: order.shipping_lines?.[0]?.title?.slice(0, 120) || null,
  };
}
