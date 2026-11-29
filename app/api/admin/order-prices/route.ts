import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { OWNER_EMAIL } from "@/lib/identity";
export const dynamic = "force-dynamic";

/** Owner-only: fill product subtotal / shipping for existing Shopify orders. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (req.headers.get("oai-authenticated-user-email")?.toLowerCase() !== OWNER_EMAIL)
    return NextResponse.json({ error: "Réservé au propriétaire." }, { status: 403 });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  const { items } = JSON.parse(raw) as {
    items: { name: string; subtotal: number; shippingFee: number; shippingTitle?: string }[];
  };
  if (!Array.isArray(items) || items.length > 500)
    return NextResponse.json({ error: "Données invalides." }, { status: 400 });
  const db = env.DB!;
  const res = await db.batch(
    items.map((i) =>
      db
        .prepare(
          "UPDATE orders SET subtotal=?,shipping_fee=?,shipping_title=? WHERE shopify_order_name=? AND subtotal IS NULL AND ABS(amount-(?+?))<0.01",
        )
        .bind(i.subtotal, i.shippingFee, i.shippingTitle || null, i.name, i.subtotal, i.shippingFee),
    ),
  );
  return NextResponse.json({
    ok: true,
    updated: res.reduce((n, r) => n + (r.meta.changes || 0), 0),
  });
}
