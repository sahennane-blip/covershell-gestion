import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { OWNER_EMAIL } from "@/lib/identity";
export const dynamic = "force-dynamic";

/**
 * One-time migration from the previous hosting. Owner only, and only into an
 * empty database (pass replace:true to wipe the imported tables first).
 * Payload = the JSON the old site already serves from /api/data, /api/workflow
 * and /api/associate-contributions.
 */
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export async function POST(req: NextRequest) {
  // Always consume the body (an unread upload can break the next request locally).
  const raw = await req.text();
  const email = req.headers.get("oai-authenticated-user-email")?.toLowerCase();
  if (email !== OWNER_EMAIL)
    return NextResponse.json({ error: "Réservé au propriétaire." }, { status: 403 });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  const db = env.DB;
  if (!db) return NextResponse.json({ error: "Base indisponible." }, { status: 503 });
  let body: Any;
  try {
    body = JSON.parse(raw) as Any;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const existing = await db.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>();
  if (existing?.n && body.replace !== true)
    return NextResponse.json({ error: "La base contient déjà des commandes.", orders: existing.n }, { status: 409 });

  const s: D1PreparedStatement[] = [];
  const add = (sql: string, ...v: unknown[]) =>
    s.push(db.prepare(sql).bind(...v.map((x) => (x === undefined ? null : x))));
  if (body.replace === true)
    for (const t of ["workflow_events", "workflow_orders", "finished_units", "artworks", "orders", "expenses", "inventory", "associate_contributions"])
      add(`DELETE FROM ${t}`);

  for (const o of body.orders || [])
    add(
      "INSERT INTO orders(id,tracking_version,phone,manual_reference,finance_excluded_at,deleted_at,channel,shopify_order_id,shopify_order_name,line_items,gateway_seq,customer,delivery_address,city,comment,collection,design,model,type,amount,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      o.id, o.trackingVersion, o.phone, o.manualReference, o.financeExcludedAt, o.deletedAt, o.channel, o.shopifyOrderId, o.shopifyOrderName, o.lineItems, o.gatewaySeq, o.customer, o.deliveryAddress, o.city, o.comment, o.collection, o.design, o.model, o.type, o.amount, o.status, o.createdAt,
    );
  for (const e of body.expenses || [])
    add(
      "INSERT INTO expenses(id,deleted_at,operation_date,revision,label,category,amount,created_at) VALUES(?,?,?,?,?,?,?,?)",
      e.id, e.deletedAt, e.operationDate, e.revision ?? 0, e.label, e.category, e.amount, e.createdAt,
    );
  for (const i of body.inventory || [])
    add(
      "INSERT INTO inventory(id,item,blank_type,category,quantity,minimum) VALUES(?,?,?,?,?,?)",
      i.id, i.item, i.blankType, i.category, i.quantity, i.minimum,
    );
  for (const f of body.flows || []) {
    const { orderId, revision, ...payload } = f;
    add("INSERT INTO workflow_orders(order_id,revision,payload) VALUES(?,?,?)", orderId, revision ?? 0, JSON.stringify(payload));
  }
  for (const a of body.artworks || [])
    add("INSERT INTO artworks(ref,name,collection,types,file,template) VALUES(?,?,?,?,?,?)", a.ref, a.name, a.collection, a.types, a.file, a.template);
  for (const u of body.units || [])
    add(
      "INSERT INTO finished_units(id,product_id,product_name,collection_id,collection_name,artwork_ref,model,type,location,state,order_id,origin_order_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      u.id, u.product_id, u.product_name, u.collection_id, u.collection_name, u.artwork_ref, u.model, u.type, u.location, u.state, u.order_id, u.origin_order_id, u.created_at,
    );
  for (const [key, value] of Object.entries((body.settings || {}) as Any))
    add(
      "INSERT INTO workflow_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key, JSON.stringify(value),
    );
  for (const e of body.events || [])
    add(
      "INSERT OR IGNORE INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,?,?,?,?,?,?)",
      e.id, e.order_id, e.action, e.actor, e.account, e.detail, e.created_at,
    );
  for (const c of body.contributions || [])
    add(
      "INSERT INTO associate_contributions(id,direction,label,operation_date,category,amount,revision,created_at) VALUES(?,?,?,?,?,?,?,?)",
      c.id, c.direction, c.label, c.operation_date ?? c.operationDate, c.category, c.amount, c.revision ?? 0, c.created_at ?? c.createdAt,
    );
  // Fill in the city for imported orders where the address clearly says Casablanca.
  add("UPDATE orders SET city='Casablanca' WHERE city IS NULL AND (lower(delivery_address) LIKE '%casa%')");
  add(
    "INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,NULL,'import','Migration',?,?,?)",
    crypto.randomUUID(), email, JSON.stringify({ orders: (body.orders || []).length, flows: (body.flows || []).length }), new Date().toISOString(),
  );
  try {
    // One atomic batch: either everything is imported or nothing is.
    await db.batch(s);
  } catch (e) {
    console.error("Import failed", e);
    return NextResponse.json({ error: "Import refusé : " + String(e) }, { status: 400 });
  }
  const counts: Any = {};
  for (const t of ["orders", "workflow_orders", "expenses", "inventory", "finished_units", "artworks", "workflow_events", "associate_contributions"])
    counts[t] = (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())?.n;
  return NextResponse.json({ ok: true, counts });
}
