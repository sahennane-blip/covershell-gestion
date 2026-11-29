import { env } from "cloudflare:workers";
const requested = {
  orders: [
    {
      id: 5,
      created_at: "2026-09-30T21:08:09.967Z",
      shopify_order_id: null,
      gateway_seq: null,
      status: "Livrée",
    },
    {
      id: 6,
      created_at: "2026-09-30T22:54:14+01:00",
      shopify_order_id: "18917329404196",
      gateway_seq: 2,
      status: "En retour",
    },
  ],
  inventory: [
    {
      id: 1,
      item: "Pochette vierge 3D iPhone 13 Pro",
      category: "Pochettes vides",
      quantity: 9,
      minimum: 0,
    },
    {
      id: 2,
      item: "Carton Standar",
      category: "Emballage",
      quantity: 497,
      minimum: 100,
    },
    {
      id: 3,
      item: "Sachet bulle",
      category: "Emballage",
      quantity: 198,
      minimum: 50,
    },
    {
      id: 4,
      item: "Thank You Card - Votre Emballage",
      category: "Emballage",
      quantity: 498,
      minimum: 100,
    },
    {
      id: 5,
      item: "Stickers",
      category: "Emballage",
      quantity: 498,
      minimum: 200,
    },
    {
      id: 6,
      item: "Sachet E-commerce",
      category: "Emballage",
      quantity: 100,
      minimum: 20,
    },
    {
      id: 7,
      item: "iPhone 14 Pro",
      category: "Pochettes vides",
      quantity: 14,
      minimum: 1,
    },
    {
      id: 8,
      item: "une pochette vierge iPhone 14 Pro 3D",
      category: "Pochettes vides",
      quantity: 13,
      minimum: 5,
    },
  ],
  artworks: [
    {
      ref: "CS-AR-RM-3D-004",
      name: "Always Smile - Lavender Pop",
      collection: "Smile Club",
      types: "2D,3D",
    },
    {
      ref: "CS-AR-RM-3D-012",
      name: "All Things Possible - Vanilla Cream",
      collection: "Smile Club",
      types: "2D,3D",
    },
  ],
  units: [
    {
      id: "3acc3bd5-dd5f-4d43-8a2b-61ac3f919f52",
      artwork_ref: "CS-AR-RM-3D-012",
      model: "IPhone 13 Pro",
      type: "3D",
      location: "BUREAU",
      state: "available",
      order_id: null,
      origin_order_id: null,
      created_at: "2026-09-30T21:34:48.700Z",
    },
    {
      id: "535c53ae-5c05-4a47-8d6f-0acebea1c800",
      artwork_ref: "CS-AR-RM-3D-004",
      model: "iPhone 14 Pro",
      type: "3D",
      location: "Chez Ayman",
      state: "lost",
      order_id: 6,
      origin_order_id: 6,
      created_at: "2026-09-30T22:04:19.550Z",
    },
  ],
  flows: [
    {
      order_id: 5,
      revision: 8,
    },
    {
      order_id: 6,
      revision: 9,
    },
  ],
  events: [
    {
      id: "002cd0a2-4b77-4b66-8da9-a52993bd56a4",
      created_at: "2026-09-30T22:04:19.550Z",
    },
    {
      id: "0231941a-4157-4840-b3e2-04543f15abf4",
      created_at: "2026-09-30T21:29:34.734Z",
    },
    {
      id: "0b2698d5-9f6f-4ecb-a4eb-7d765f6368aa",
      created_at: "2026-09-30T21:42:08.641Z",
    },
    {
      id: "104e0c99-0386-4d1b-b8a0-5cde6da1f55f",
      created_at: "2026-09-30T22:01:30.920Z",
    },
    {
      id: "1d315879-fb91-4910-8f5d-f8f405b171f0",
      created_at: "2026-09-30T21:21:55.698Z",
    },
    {
      id: "2395a49b-d112-4df2-a363-19b2a221f71c",
      created_at: "2026-09-30T22:01:19.755Z",
    },
    {
      id: "2b1c259c-8a5f-4ed1-b3c1-9883a560b8e6",
      created_at: "2026-09-30T22:03:16.863Z",
    },
    {
      id: "309adbd2-06a3-456f-85b0-3ef1bf7e021e",
      created_at: "2026-09-30T22:00:19.407Z",
    },
    {
      id: "343e2eb9-6afa-47f3-b7fa-a371b540fb15",
      created_at: "2026-09-30T22:00:25.659Z",
    },
    {
      id: "3621af5d-c3e8-46b9-9c69-3f5e5f030da9",
      created_at: "2026-09-30T21:34:48.700Z",
    },
    {
      id: "36452869-f7ff-4d41-93f0-cb8dd8fb69ab",
      created_at: "2026-09-30T21:12:37.661Z",
    },
    {
      id: "413c1663-1157-4ee7-8d36-c23dc9f3e7e4",
      created_at: "2026-09-30T21:59:05.657Z",
    },
    {
      id: "431096d0-ca84-4b51-ab1d-46809392cf96",
      created_at: "2026-09-30T21:29:51.128Z",
    },
    {
      id: "49a512c4-0d30-480f-bedf-5b96854d668f",
      created_at: "2026-09-30T21:40:14.006Z",
    },
    {
      id: "4e25e419-3fbd-4ab5-9ca2-998251264982",
      created_at: "2026-09-30T21:45:23.454Z",
    },
    {
      id: "75e7be72-fe2b-473d-af86-ec158106ba21",
      created_at: "2026-09-30T22:01:25.534Z",
    },
    {
      id: "8a7ee2e2-c3c4-4fc8-9243-6f8be7b9e473",
      created_at: "2026-09-30T21:33:40.522Z",
    },
    {
      id: "c596f450-f7f9-4281-9c06-f40554109a46",
      created_at: "2026-09-30T21:48:51.812Z",
    },
    {
      id: "c892a3bf-ccc2-4341-adc5-7c742116c1d6",
      created_at: "2026-09-30T21:36:13.803Z",
    },
    {
      id: "cc59fb25-0dc2-4dd9-8277-f0c5409e9ff7",
      created_at: "2026-09-30T21:36:20.801Z",
    },
    {
      id: "cf1e488d-c875-4a35-a431-9492dc68c8b7",
      created_at: "2026-09-30T21:38:34.036Z",
    },
    {
      id: "d32840aa-3cd0-44df-a120-5a97d50cb55d",
      created_at: "2026-09-30T22:02:28.830Z",
    },
    {
      id: "d88b2b29-0b69-4f18-add6-865d3f314974",
      created_at: "2026-09-30T21:59:32.654Z",
    },
    {
      id: "e9e50f21-e58b-48f9-af90-cc7018678735",
      created_at: "2026-09-30T21:39:31.398Z",
    },
  ],
  packaging:
    '[{"label":"Carton standard","inventoryId":2,"quantity":1,"multi":false},{"label":"Sachet bulle","inventoryId":3,"quantity":1,"multi":false},{"label":"Thank You Card","inventoryId":4,"quantity":1,"multi":false},{"label":"Sticker","inventoryId":5,"quantity":1,"multi":false},{"label":"Sachet e-commerce (commandes multiples)","inventoryId":6,"quantity":1,"multi":true}]',
};
const marker = "cleanup_test_data_20260930_complete";
export async function cleanupRequestedTestData() {
  if (!env.DB) return;
  const db = env.DB;
  if (
    await db
      .prepare("SELECT key FROM workflow_settings WHERE key=?")
      .bind(marker)
      .first()
  )
    return;
  // Only run against the reviewed test snapshot; never against future orders or inventory.
  if (
    !(await db
      .prepare("SELECT id FROM orders WHERE id=5 AND created_at=?")
      .bind(requested.orders[0].created_at)
      .first())
  )
    return;
  const guardId = crypto.randomUUID(),
    statements = [
      db
        .prepare("INSERT INTO workflow_guard(id,value) VALUES(?,1)")
        .bind(guardId),
    ];
  const guard = (condition: string, ...values: any[]) =>
    statements.push(
      db
        .prepare(
          "INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT (" +
            condition +
            ")",
        )
        .bind(guardId, ...values),
    );
  const guardRow = (table: string, row: Record<string, unknown>) => {
    const fields = Object.keys(row);
    guard(
      "EXISTS(SELECT 1 FROM " +
        table +
        " WHERE " +
        fields.map((k) => k + " IS ?").join(" AND ") +
        ")",
      ...fields.map((k) => row[k]),
    );
  };
  guard("NOT EXISTS(SELECT 1 FROM workflow_settings WHERE key=?)", marker);
  requested.orders.forEach((o) => guardRow("orders", o));
  requested.inventory.forEach((i) => guardRow("inventory", i));
  requested.artworks.forEach((a) => guardRow("artworks", a));
  requested.units.forEach((u) => guardRow("finished_units", u));
  requested.flows.forEach((f) => guardRow("workflow_orders", f));
  requested.events.forEach((e) => guardRow("workflow_events", e));
  guard(
    "EXISTS(SELECT 1 FROM workflow_settings WHERE key=? AND value=?)",
    "packaging",
    requested.packaging,
  );
  guard(
    "NOT EXISTS(SELECT 1 FROM workflow_orders w, json_each(w.payload,'$.lines') l WHERE w.order_id NOT IN (5,6) AND json_extract(l.value,'$.artworkRef') IN (?,?))",
    ...requested.artworks.map((a) => a.ref),
  );
  const ignoredRow = await db
    .prepare(
      "SELECT value FROM workflow_settings WHERE key='ignored_shopify_order_ids'",
    )
    .first<{ value: string }>();
  const ignored = [
    ...new Set([
      ...(ignoredRow ? JSON.parse(ignoredRow.value) : []),
      ...requested.orders.map((o) => o.shopify_order_id).filter(Boolean),
    ]),
  ];
  statements.push(
    db
      .prepare(
        "INSERT INTO workflow_settings(key,value) VALUES('ignored_shopify_order_ids',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .bind(JSON.stringify(ignored)),
  );
  statements.push(
    db
      .prepare(
        "INSERT INTO workflow_settings(key,value) VALUES('shopify_import_cursor',?) ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(workflow_settings.value AS INTEGER),CAST(excluded.value AS INTEGER)) AS TEXT)",
      )
      .bind(
        String(Math.max(...requested.orders.map((o) => o.gateway_seq || 0))),
      ),
  );
  for (const o of requested.orders) {
    statements.push(
      db.prepare("DELETE FROM workflow_events WHERE order_id=?").bind(o.id),
    );
    statements.push(
      db.prepare("DELETE FROM workflow_orders WHERE order_id=?").bind(o.id),
    );
    statements.push(
      db
        .prepare("DELETE FROM orders WHERE id=? AND created_at=?")
        .bind(o.id, o.created_at),
    );
  }
  for (const e of requested.events)
    statements.push(
      db.prepare("DELETE FROM workflow_events WHERE id=?").bind(e.id),
    );
  for (const u of requested.units)
    statements.push(
      db.prepare("DELETE FROM finished_units WHERE id=?").bind(u.id),
    );
  for (const i of requested.inventory)
    statements.push(db.prepare("DELETE FROM inventory WHERE id=?").bind(i.id));
  for (const a of requested.artworks)
    statements.push(db.prepare("DELETE FROM artworks WHERE ref=?").bind(a.ref));
  statements.push(
    db.prepare("DELETE FROM workflow_settings WHERE key='packaging'"),
  );
  statements.push(
    db
      .prepare("INSERT INTO workflow_settings(key,value) VALUES(?,?)")
      .bind(marker, "true"),
  );
  statements.push(
    db.prepare("DELETE FROM workflow_guard WHERE id=?").bind(guardId),
  );
  try {
    await db.batch(statements);
  } catch (e) {
    console.error("Test cleanup paused because reviewed data changed.", e);
  }
}
