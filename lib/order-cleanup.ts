import { env } from "cloudflare:workers";

// One-time owner-requested cleanup, 2026-09-30: exactly three untouched manual duplicates.
// This is intentionally independent of general delete permissions and schema migrations.
const targets = [
  { id: 2, createdAt: "2026-09-30T20:54:00.837Z" },
  { id: 3, createdAt: "2026-09-30T20:54:01.695Z" },
  { id: 4, createdAt: "2026-09-30T20:54:05.081Z" },
];
export async function cleanupRequestedOrders() {
  if (!env.DB) return;
  const db = env.DB;
  const matches = await db
    .prepare(
      "SELECT id,created_at,status,shopify_order_id FROM orders WHERE id IN (2,3,4)",
    )
    .all();
  const selected = matches.results.filter((o) =>
    targets.some((t) => t.id === o.id && t.createdAt === o.created_at),
  );
  if (!selected.length) return;
  if (selected.length !== targets.length) {
    console.error("Requested cleanup stopped: partial target set.");
    return;
  }
  const guard = crypto.randomUUID(),
    statements = [
      db
        .prepare("INSERT INTO workflow_guard(id,value) VALUES(?,1)")
        .bind(guard),
    ];
  for (const t of targets) {
    statements.push(
      db
        .prepare(
          `INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT (
   EXISTS(SELECT 1 FROM orders WHERE id=? AND created_at=? AND status='À confirmer' AND shopify_order_id IS NULL AND customer='Wael' AND design='SMILE' AND amount=179)
   AND NOT EXISTS(SELECT 1 FROM workflow_orders WHERE order_id=? AND revision<>0)
   AND NOT EXISTS(SELECT 1 FROM workflow_events WHERE order_id=?)
   AND NOT EXISTS(SELECT 1 FROM finished_units WHERE order_id=? OR origin_order_id=?)
  )`,
        )
        .bind(guard, t.id, t.createdAt, t.id, t.id, t.id, t.id),
    );
    statements.push(
      db.prepare("DELETE FROM workflow_orders WHERE order_id=?").bind(t.id),
    );
    statements.push(
      db
        .prepare("DELETE FROM orders WHERE id=? AND created_at=?")
        .bind(t.id, t.createdAt),
    );
  }
  statements.push(
    db.prepare("DELETE FROM workflow_guard WHERE id=?").bind(guard),
  );
  try {
    await db.batch(statements);
  } catch (e) {
    console.error("Requested cleanup not applied: a target was modified.", e);
  }
}
