import { env } from "cloudflare:workers";
export async function ensureManualReferences() {
  if (!env.DB) return;
  const db = env.DB;
  const pending = await db
    .prepare(
      "SELECT id,channel FROM orders WHERE shopify_order_id IS NULL AND manual_reference IS NULL ORDER BY id",
    )
    .all<{ id: number; channel: string }>();
  for (const row of pending.results) {
    const guard = crypto.randomUUID();
    try {
      await db.batch([
        db
          .prepare("INSERT INTO workflow_guard(id,value) VALUES(?,1)")
          .bind(guard),
        db
          .prepare(
            "INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM orders WHERE id=? AND manual_reference IS NULL)",
          )
          .bind(guard, row.id),
        db.prepare(
          "INSERT INTO workflow_settings(key,value) VALUES('manual_order_sequence','1') ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(value AS INTEGER)+1 AS TEXT)",
        ),
        db
          .prepare(
            "UPDATE orders SET manual_reference=?||printf('%04d',(SELECT CAST(value AS INTEGER) FROM workflow_settings WHERE key='manual_order_sequence')) WHERE id=? AND manual_reference IS NULL",
          )
          .bind(row.channel === "WhatsApp" ? "WA-" : "VD-", row.id),
        db.prepare("DELETE FROM workflow_guard WHERE id=?").bind(guard),
      ]);
    } catch {
      /* Another request assigned this reference first. */
    }
  }
}
