import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import {
  insertShopifyOrder,
  verifyShopifyHmac,
  type Order,
} from "@/lib/shopify-import";
export const dynamic = "force-dynamic";

// Shopify → Paramètres → Notifications → Webhooks → "Création de commande" (JSON)
// pointing to https://<site>/api/shopify/webhook. Signed with SHOPIFY_WEBHOOK_SECRET.
export async function POST(req: NextRequest) {
  const secret = (env as unknown as Record<string, string>)
    .SHOPIFY_WEBHOOK_SECRET;
  if (!secret)
    return NextResponse.json({ error: "Non configuré" }, { status: 503 });
  const body = await req.text();
  const hmac = req.headers.get("x-shopify-hmac-sha256") || "";
  if (!hmac || !(await verifyShopifyHmac(body, hmac, secret)))
    return NextResponse.json({ error: "Signature invalide" }, { status: 401 });
  const topic = req.headers.get("x-shopify-topic") || "orders/create";
  if (topic !== "orders/create" && topic !== "orders/paid")
    return NextResponse.json({ ignored: topic });
  try {
    const order = JSON.parse(body) as Order;
    const imported = await insertShopifyOrder(order);
    return NextResponse.json({ imported });
  } catch (e) {
    console.error("Shopify webhook import failed", e);
    // 500 makes Shopify retry later.
    return NextResponse.json({ error: "Import impossible" }, { status: 500 });
  }
}
