import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { OWNER_EMAIL } from "@/lib/identity";
import { summaryStatus, type Flow } from "@/lib/workflow";
export const dynamic = "force-dynamic";

/**
 * One-time conversion of open orders still in the old detailed workflow into
 * the simplified board (tracking v2), and of open products typed "À préciser"
 * to 2D (only 2D cases are sold now). Owner only. Idempotent.
 */
const MAP: Record<string, string> = {
  "À confirmer": "À confirmer",
  "À rappeler": "À confirmer",
  "Choix du produit": "En production",
  "À fabriquer": "En production",
  "En production": "En production",
  "À refaire": "En production",
  "Contrôle qualité": "En production",
  "À emballer": "En production",
  "En emballage": "En production",
  "À attribuer": "À livrer",
  "En livraison": "Expédiée",
  "Espèces à remettre": "Espèces à remettre",
  "Retour chez le livreur": "Retour en cours",
  "À ranger": "Retour en cours",
};
const CLOSED = ["Clôturée", "Annulée", "Retour clôturé"];

export async function POST(req: NextRequest) {
  await req.text();
  // ?closed=1 also converts closed legacy orders (stage kept) so they can be corrected.
  const withClosed = new URL(req.url).searchParams.get("closed") === "1";
  if (req.headers.get("oai-authenticated-user-email")?.toLowerCase() !== OWNER_EMAIL)
    return NextResponse.json({ error: "Réservé au propriétaire." }, { status: 403 });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  const db = env.DB!;
  const rows = (
    await db
      .prepare(
        "SELECT w.order_id,w.revision,w.payload FROM workflow_orders w JOIN orders o ON o.id=w.order_id WHERE o.deleted_at IS NULL",
      )
      .all<{ order_id: number; revision: number; payload: string }>()
  ).results;
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const done: { orderId: number; from: string; to: string }[] = [];
  for (const r of rows) {
    const f = JSON.parse(r.payload) as Flow & Record<string, unknown>;
    const from = f.stage;
    let changed = false;
    if (CLOSED.includes(f.stage)) {
      if (!withClosed || f.simple) continue;
      f.simple = true;
      f.lines = (f.lines || []).map((l) => ({
        ...l,
        reserved: Array.isArray(l.reserved) ? l.reserved : [],
        make: l.make ?? 0,
      }));
      changed = true;
    } else {
    if (!f.simple) {
      const to = MAP[f.stage];
      if (!to) continue;
      const produced = !!f.productionCompletedAt || ["À livrer", "Expédiée", "Espèces à remettre", "Retour en cours"].includes(to);
      f.simple = true;
      f.stage = to;
      if (to === "Expédiée") f.shippedAt ||= (f.assignedAt as string) || f.packedAt || now;
      f.lines = (f.lines || []).map((l) => ({
        ...l,
        reserved: Array.isArray(l.reserved) ? l.reserved : [],
        make: produced ? (l.make ?? 0) : Math.max(0, l.quantity - (Array.isArray(l.reserved) ? l.reserved.length : 0)),
      }));
      changed = true;
    }
    if (["À confirmer", "En production"].includes(f.stage))
      f.lines = f.lines.map((l) => {
        if (l.type !== "2D" && l.type !== "3D") {
          changed = true;
          return { ...l, type: "2D" };
        }
        return l;
      });
    }
    if (!changed) continue;
    stmts.push(
      db
        .prepare("UPDATE workflow_orders SET payload=?,revision=revision+1 WHERE order_id=? AND revision=?")
        .bind(JSON.stringify(f), r.order_id, r.revision),
      db
        .prepare("UPDATE orders SET tracking_version=2,status=?,type=CASE WHEN type IN ('2D','3D') THEN type ELSE '2D' END WHERE id=?")
        .bind(summaryStatus(f.stage), r.order_id),
      db
        .prepare("INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), r.order_id, "convertLegacy", "Migration", OWNER_EMAIL, JSON.stringify({ from, stage: f.stage }), now),
    );
    done.push({ orderId: r.order_id, from, to: f.stage });
  }
  if (stmts.length) await db.batch(stmts);
  return NextResponse.json({ ok: true, converted: done });
}
