import { NextRequest, NextResponse } from "next/server";
import { canDeleteExpense } from "@/lib/expense-permissions";
import { storeCatalog } from "@/lib/store-catalog";
import { operationActor, operators } from "@/lib/operations-access";
import { env } from "cloudflare:workers";
import { phoneNumber } from "@/lib/order-details";
import {
  couriers,
  assertStage,
  initialFlow,
  summaryStatus,
  requiredText,
  quantity,
  compatible,
  roles,
  resolveOrderDesigns,
  designKey,
  planBlankConsumption,
  orderEditableStages,
  anyEditStages,
  settledStages,
  productEditableStages,
  cleanLabel,
  cleanModel,
  type Flow,
  type Line,
} from "@/lib/workflow";
export const dynamic = "force-dynamic";
const db = () => {
  if (!env.DB) throw Error("Base indisponible");
  return env.DB;
};
const rows = async (sql: string, ...args: any[]) => {
  const r = await db()
    .prepare(sql)
    .bind(...args)
    .all();
  return r.results as any[];
};
const one = async (sql: string, ...args: any[]) =>
  (await rows(sql, ...args))[0];
async function initialize() {
  const orders = await rows(
    "SELECT o.* FROM orders o LEFT JOIN workflow_orders w ON w.order_id=o.id WHERE o.deleted_at IS NULL AND o.tracking_version=2 AND w.order_id IS NULL",
  );
  for (const o of orders)
    await db()
      .prepare(
        "INSERT OR IGNORE INTO workflow_orders(order_id,revision,payload) VALUES(?,0,?)",
      )
      .bind(o.id, JSON.stringify(initialFlow(o)))
      .run();
}
async function courierList() {
  try {
    const list = await rows("SELECT * FROM couriers ORDER BY sort, name");
    if (list.length) return list;
  } catch {
    /* Table not migrated yet: fall back to the historical list. */
  }
  return couriers.map((name, i) => ({
    name,
    kind: "internal",
    fee_per_delivered: 0,
    fee_per_return: 0,
    zone: "casablanca",
    active: 1,
    sort: i,
  }));
}
export async function GET(req: NextRequest) {
  try {
    await initialize();
    const params = new URL(req.url).searchParams;
    const orderParam = params.get("order");
    if (orderParam) {
      const events = await rows(
        "SELECT * FROM workflow_events WHERE order_id=? ORDER BY created_at DESC",
        Number(orderParam),
      );
      return NextResponse.json({ events });
    }
    if (params.get("settlements") === "1") {
      let list: any[] = [];
      try {
        list = await rows(
          "SELECT * FROM settlements ORDER BY created_at DESC LIMIT 100",
        );
      } catch {}
      return NextResponse.json({ settlements: list });
    }
    const light = params.get("light") === "1";
    const [flows, artworks, units, settings, events, orderRows, courierRows] =
      await Promise.all([
        rows(
          "SELECT w.* FROM workflow_orders w JOIN orders o ON o.id=w.order_id WHERE o.deleted_at IS NULL",
        ),
        rows("SELECT * FROM artworks ORDER BY ref"),
        light
          ? Promise.resolve([])
          : rows("SELECT * FROM finished_units ORDER BY created_at DESC"),
        rows("SELECT * FROM workflow_settings"),
        light
          ? Promise.resolve([])
          : rows(
              "SELECT e.* FROM workflow_events e LEFT JOIN orders o ON o.id=e.order_id WHERE e.order_id IS NULL OR o.deleted_at IS NULL ORDER BY e.created_at DESC LIMIT 200",
            ),
        params.get("orders") === "1"
          ? rows(
              "SELECT id,tracking_version AS trackingVersion,phone,manual_reference AS manualReference,channel,shopify_order_id AS shopifyOrderId,shopify_order_name AS shopifyOrderName,line_items AS lineItems,customer,delivery_address AS deliveryAddress,city,subtotal,shipping_fee AS shippingFee,shipping_title AS shippingTitle,comment,collection,design,model,type,amount,status,created_at AS createdAt FROM orders WHERE deleted_at IS NULL ORDER BY id DESC",
            )
          : Promise.resolve(undefined),
        courierList(),
      ]);
    return NextResponse.json({
      operator: operationActor(
        req.headers,
        (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
      ),
      flows: flows.map((r) => ({
        orderId: r.order_id,
        revision: r.revision,
        ...JSON.parse(r.payload),
        lines: resolveOrderDesigns(JSON.parse(r.payload).lines, artworks),
      })),
      artworks,
      units,
      settings: Object.fromEntries(
        settings.map((r) => [r.key, JSON.parse(r.value)]),
      ),
      events,
      couriers: courierRows,
      ...(orderRows ? { orders: orderRows } : {}),
      serverTime: new Date().toISOString(),
      buildId: __BUILD_ID__,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Workflow indisponible." },
      { status: 503 },
    );
  }
}
export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(req.url).origin)
      return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
    const d = (await req.json()) as any;
    const account =
      req.headers.get("oai-authenticated-user-email") ||
      req.headers.get("oai-authenticated-user-id") ||
      "Session autorisée";
    const actor = operationActor(
      req.headers,
      (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
    );
    if (!actor)
      return NextResponse.json(
        { error: "Accès réservé à Saad, Ayman et Wael." },
        { status: 403 },
      );
    const action = String(d.action),
      now = new Date().toISOString(),
      eventId = crypto.randomUUID();
    const statements: D1PreparedStatement[] = [];
    const sql = (s: string, ...a: any[]) =>
      statements.push(
        db()
          .prepare(s)
          .bind(...a),
      );
    const guardId = crypto.randomUUID();
    sql("INSERT INTO workflow_guard(id,value) VALUES(?,1)", guardId);
    const guard = (condition: string, ...args: any[]) =>
      sql(
        `INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT (${condition})`,
        guardId,
        ...args,
      );
    const log = (id: number | null, detail: any) =>
      sql(
        "INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,?,?,?,?,?,?)",
        eventId,
        id,
        action,
        actor,
        account,
        JSON.stringify(detail),
        now,
      );
    if (action === "artwork") {
      if (!operators.includes(actor))
        throw Error("Catalogue : Saad ou Kaoutar.");
      const ref = requiredText(d.ref, "Référence", 80),
        name = requiredText(d.name, "Nom", 180),
        types = String(d.types);
      if (!["2D", "3D", "2D,3D"].includes(types))
        throw Error("Compatibilité invalide.");
      guard("NOT EXISTS(SELECT 1 FROM artworks WHERE ref=?)", ref);
      sql(
        "INSERT INTO artworks(ref,name,collection,types,file,template) VALUES(?,?,?,?,?,?)",
        ref,
        name,
        String(d.collection || "Hors collection").slice(0, 80),
        types,
        requiredText(d.file, "Chemin du fichier", 500),
        requiredText(d.template, "Template Photoshop", 500),
      );
      log(null, { ref, name });
    } else if (action === "recipe") {
      if (!operators.includes(actor))
        throw Error("Emballage : Saad ou Kaoutar.");
      const recipe = d.recipe;
      if (!Array.isArray(recipe) || recipe.length !== 5)
        throw Error("Configurez les cinq consommables.");
      if (
        new Set(recipe.map((r: any) => Number(r.inventoryId))).size !== 5 ||
        recipe.some((r: any, i: number) => r.multi !== (i === 4))
      )
        throw Error(
          "Affectez un article distinct à chacun des cinq consommables.",
        );
      for (const r of recipe) {
        quantity(r.quantity);
        const item = await one(
          "SELECT * FROM inventory WHERE id=?",
          Number(r.inventoryId),
        );
        if (!item || item.category !== "Emballage")
          throw Error("Choisissez un article de stock de catégorie Emballage.");
      }
      sql(
        "INSERT INTO workflow_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        "packaging",
        JSON.stringify(recipe),
      );
      log(null, { recipe });
    } else if (action === "seedUnit") {
      if (!operators.includes(actor))
        throw Error("Stock fini : réservé à Saad, Ayman et Wael.");
      let ref: string,
        productId: string | null = null,
        productName: string | null = null,
        collectionId: string | null = null,
        collectionName: string | null = null;
      if (d.productName !== undefined) {
        // Free name and collection (catalogue suggestions can be renamed).
        const name = requiredText(cleanLabel(d.productName, 180), "Nom de la pochette", 180);
        if (!["2D", "3D"].includes(d.type)) throw Error("Type invalide.");
        ref = designKey(name);
        productName = name;
        collectionName = cleanLabel(d.collectionName, 80) || "Hors collection";
        try {
          const catalog = await storeCatalog(
            (env as unknown as Record<string, string>).SHOPIFY_CATALOG_BASE_URL || undefined,
          );
          const p = catalog.products.find((x) => designKey(x.title) === ref);
          const c = catalog.collections.find(
            (x) => x.title.toLowerCase() === collectionName!.toLowerCase(),
          );
          productId = p?.id || null;
          collectionId = c?.id || null;
        } catch {}
      } else if (d.productId) {
        const catalog = await storeCatalog(
            (env as unknown as Record<string, string>)
              .SHOPIFY_CATALOG_BASE_URL || undefined,
          ),
          product = catalog.products.find((p) => p.id === String(d.productId));
        if (!product)
          throw Error("Produit absent du catalogue actif de la boutique.");
        const collection = catalog.collections.find(
          (c) => c.id === String(d.collectionId),
        );
        if (
          product.collectionIds.length
            ? !collection || !product.collectionIds.includes(collection.id)
            : d.collectionId !== "none"
        )
          throw Error("Choisissez une collection de ce produit.");
        if (!["2D", "3D"].includes(d.type)) throw Error("Type invalide.");
        ref = designKey(product.title);
        productId = product.id;
        productName = product.title;
        collectionId = collection?.id || null;
        collectionName = collection?.title || "Hors collection";
      } else {
        const a = await one(
          "SELECT * FROM artworks WHERE ref=?",
          String(d.artworkRef),
        );
        if (!a || !String(a.types).split(",").includes(d.type))
          throw Error("Artwork incompatible.");
        ref = a.ref;
      }
      const model = requiredText(d.model, "Modèle", 80),
        location = requiredText(d.location, "Emplacement", 120),
        count = quantity(d.quantity);
      for (let i = 0; i < count; i++)
        sql(
          "INSERT INTO finished_units(id,artwork_ref,product_id,product_name,collection_id,collection_name,model,type,location,state,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          crypto.randomUUID(),
          ref,
          productId,
          productName,
          collectionId,
          collectionName,
          model,
          d.type,
          location,
          "available",
          now,
        );
      log(null, {
        artworkRef: ref,
        productId,
        productName,
        collectionId,
        collectionName,
        model,
        type: d.type,
        count,
        location,
      });
    } else if (action === "settle") {
      // Bulk remittance: a driver hands over cash, or a delivery company pays by transfer.
      const courierName = String(d.courier || "");
      const courier = (await courierList()).find((c) => c.name === courierName);
      if (!courier) throw Error("Livreur inconnu.");
      const items = Array.isArray(d.items) ? d.items : [];
      if (!items.length || items.length > 300)
        throw Error("Sélectionnez au moins une commande.");
      const settlementId = crypto.randomUUID();
      let expectedTotal = 0,
        receivedTotal = 0,
        feeTotal = 0,
        anyGap = false;
      const seen = new Set<number>();
      for (const item of items) {
        const id = Number(item.orderId);
        if (!Number.isInteger(id) || seen.has(id))
          throw Error("Commande invalide.");
        seen.add(id);
        const current = await one(
          "SELECT w.* FROM workflow_orders w JOIN orders o ON o.id=w.order_id WHERE w.order_id=? AND o.deleted_at IS NULL AND o.tracking_version=2",
          id,
        );
        if (!current) throw Error("Commande introuvable.");
        if (Number(item.revision) !== current.revision)
          throw Error("Une fiche a été modifiée par un collègue. Actualisez.");
        const f = JSON.parse(current.payload) as Flow;
        assertStage(f, ["Espèces à remettre"]);
        if (f.courier !== courierName)
          throw Error("Une commande n’appartient pas à " + courierName + ".");
        const fee = Number(f.deliveryFee || 0),
          expected = Math.round(((f.cashCollected || 0) - fee) * 100) / 100,
          received = Number(item.received);
        if (!Number.isFinite(received) || received < 0)
          throw Error("Montant reçu invalide.");
        const difference = Math.round((expected - received) * 100) / 100;
        if (difference) anyGap = true;
        expectedTotal += expected;
        receivedTotal += received;
        feeTotal += fee;
        f.cashReceived = received;
        f.cashDifference = difference;
        f.settlementId = settlementId;
        f.settledAt = now;
        f.stage = "Clôturée";
        if (difference) f.reason = String(d.note || "").slice(0, 500);
        guard(
          "EXISTS(SELECT 1 FROM workflow_orders WHERE order_id=? AND revision=?)",
          id,
          current.revision,
        );
        sql(
          "UPDATE workflow_orders SET payload=?,revision=revision+1 WHERE order_id=? AND revision=?",
          JSON.stringify(f),
          id,
          current.revision,
        );
        sql("UPDATE orders SET status=? WHERE id=?", summaryStatus(f.stage), id);
        sql(
          "INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,?,?,?,?,?,?)",
          crypto.randomUUID(),
          id,
          "settle",
          actor,
          account,
          JSON.stringify({
            stage: f.stage,
            courier: courierName,
            expected,
            cashReceived: received,
            difference,
            settlementId,
            reference: d.reference || null,
          }),
          now,
        );
      }
      if (anyGap) requiredText(d.note, "Motif de l’écart");
      sql(
        "INSERT INTO settlements(id,courier,amount,expected,fees,order_count,reference,note,account,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        settlementId,
        courierName,
        Math.round(receivedTotal * 100) / 100,
        Math.round(expectedTotal * 100) / 100,
        Math.round(feeTotal * 100) / 100,
        items.length,
        String(d.reference || "").slice(0, 120) || null,
        String(d.note || "").slice(0, 500) || null,
        account,
        actor,
        now,
      );
    } else if (action === "courier") {
      // Add or update a courier / delivery company.
      const name = requiredText(d.name, "Nom", 40);
      const kind = d.kind === "company" ? "company" : "internal";
      const fee = Number(d.feePerDelivered || 0),
        feeReturn = Number(d.feePerReturn || 0);
      if (![fee, feeReturn].every((n) => Number.isFinite(n) && n >= 0 && n < 10000))
        throw Error("Frais invalides.");
      sql(
        "INSERT INTO couriers(name,kind,fee_per_delivered,fee_per_return,zone,active,sort) VALUES(?,?,?,?,?,?,COALESCE((SELECT MAX(sort)+1 FROM couriers),1)) ON CONFLICT(name) DO UPDATE SET kind=excluded.kind,fee_per_delivered=excluded.fee_per_delivered,fee_per_return=excluded.fee_per_return,zone=excluded.zone,active=excluded.active",
        name,
        kind,
        fee,
        feeReturn,
        d.zone === "hors-casablanca" ? "hors-casablanca" : "casablanca",
        d.active === false ? 0 : 1,
      );
      log(null, { courier: name, kind, fee, feeReturn, active: d.active !== false });
    } else {
      const id = Number(d.orderId);
      const order = await one(
        "SELECT * FROM orders WHERE id=? AND deleted_at IS NULL",
        id,
      );
      if (!order) throw Error("Commande introuvable.");
      // A cancelled order from the old workflow can still be corrected to a return.
      const legacyFix = action === "cancelToReturn" && order.tracking_version !== 2;
      if (order.tracking_version !== 2 && !legacyFix)
        return NextResponse.json(
          { error: "Ancienne commande conservée en lecture seule." },
          { status: 409 },
        );
      await db()
        .prepare(
          "INSERT OR IGNORE INTO workflow_orders(order_id,revision,payload) VALUES(?,0,?)",
        )
        .bind(id, JSON.stringify(initialFlow(order)))
        .run();
      const current = await one(
        "SELECT * FROM workflow_orders WHERE order_id=?",
        id,
      );
      if (Number(d.revision) !== current.revision)
        throw Error("Fiche modifiée par un collègue. Actualisez.");
      const f = JSON.parse(current.payload) as Flow;
      if (legacyFix && !f.simple) {
        if (f.stage !== "Annulée" && order.status !== "Annulée")
          throw Error("Seule une commande annulée peut passer en retour.");
        f.simple = true;
        f.stage = "Annulée";
        f.lines = (f.lines || []).map((l) => ({
          ...l,
          reserved: Array.isArray(l.reserved) ? l.reserved : [],
          make: l.make ?? 0,
        }));
        sql("UPDATE orders SET tracking_version=2 WHERE id=?", id);
      }
      if (
        ![
          "simpleConfirm",
          "simpleMap",
          "simpleProduce",
          "simpleDeliver",
          "cash",
          "simpleEdit",
          "simpleNoAnswer",
          "simpleCancel",
          "simpleShip",
          "simpleReturn",
          "simpleReship",
          "simpleUnconfirm",
          "simpleUnship",
          "waMessage",
          "setShipping",
          "addProduct",
          "setTracking",
          "cancelToReturn",
          "setCourier",
          "simpleUncash",
          "feeCharge",
        ].includes(action)
      )
        throw Error("Utilisez le suivi simplifié.");
      guard(
        "EXISTS(SELECT 1 FROM workflow_orders WHERE order_id=? AND revision=?) AND EXISTS(SELECT 1 FROM orders WHERE id=? AND deleted_at IS NULL)",
        id,
        current.revision,
        id,
      );
      const mapped = () => {
        for (const line of f.lines)
          if (
            !line.artworkRef ||
            !["2D", "3D"].includes(line.type) ||
            !line.model ||
            line.model === "À préciser"
          )
            throw Error("Renseignez le modèle de chaque produit.");
      };
      const consumptionDetails: { inventoryId: number; quantity: number }[] =
        [];
      let editDetail: Record<string, unknown> | undefined;
      const consume = (consumptions: Map<number, number>) => {
        for (const [inventoryId, count] of consumptions) {
          consumptionDetails.push({ inventoryId, quantity: count });
          guard(
            "EXISTS(SELECT 1 FROM inventory WHERE id=? AND quantity>=?)",
            inventoryId,
            count,
          );
          sql(
            "UPDATE inventory SET quantity=quantity-? WHERE id=?",
            count,
            inventoryId,
          );
        }
      };
      if (action === "simpleConfirm") {
        assertStage(f, ["À confirmer"]);
        if (!String(order.delivery_address || "").trim())
          throw Error("Renseignez l’adresse avant confirmation.");
        f.confirmedAt = now;
        f.stage = "En production";
        f.reason = undefined;
      } else if (action === "simpleMap") {
        assertStage(f, ["À confirmer", "En production"]);
        if (!Array.isArray(d.lines) || d.lines.length !== f.lines.length)
          throw Error("Produits invalides.");
        f.lines = f.lines.map((l, i) => {
          return {
            ...l,
            model: requiredText(d.lines[i].model, "Modèle", 80),
            type: d.lines[i].type === "3D" ? "3D" : "2D",
          };
        });
        f.lines = resolveOrderDesigns(
          f.lines,
          await rows("SELECT * FROM artworks"),
        );
        sql(
          "UPDATE orders SET line_items=?,model=?,type=? WHERE id=?",
          JSON.stringify(f.lines),
          f.lines[0].model,
          f.lines[0].type,
          id,
        );
      } else if (action === "simpleProduce") {
        assertStage(f, ["En production"]);
        if (d.checked !== true)
          throw Error("Confirmez le contrôle et la préparation des produits.");
        f.lines = resolveOrderDesigns(
          f.lines,
          await rows("SELECT * FROM artworks"),
        );
        mapped();
        const taken = new Set<string>();
        for (const l of f.lines) {
          const available = await rows(
            "SELECT * FROM finished_units WHERE artwork_ref IN (?,?) AND model=? AND type=? AND state='available' ORDER BY created_at",
            l.artworkRef,
            designKey(l.title),
            l.model,
            l.type,
          );
          const selected = available
            .filter((u) => compatible(u, l) && !taken.has(u.id))
            .slice(0, l.quantity);
          l.reserved = selected.map((u) => u.id);
          l.make = l.quantity - selected.length;
          for (const u of selected) {
            taken.add(u.id);
            guard(
              "EXISTS(SELECT 1 FROM finished_units WHERE id=? AND state='available')",
              u.id,
            );
            sql(
              "UPDATE finished_units SET state='reserved',order_id=? WHERE id=?",
              id,
              u.id,
            );
          }
        }
        f.reused = f.lines.reduce((n, l) => n + l.reserved.length, 0);
        const blankStock = await rows(
            "SELECT * FROM inventory WHERE category='Pochettes vides'",
          ),
          consumes = planBlankConsumption(f.lines, blankStock);
        for (const stock of blankStock.filter((s) => consumes.has(s.id)))
          guard(
            "EXISTS(SELECT 1 FROM inventory WHERE id=? AND item=? AND category=? AND blank_type IS ?)",
            stock.id,
            stock.item,
            stock.category,
            stock.blank_type,
          );
        const recipeRow = await one(
          "SELECT * FROM workflow_settings WHERE key='packaging'",
        );
        if (recipeRow) {
          const count = f.lines.reduce((n, l) => n + l.quantity, 0);
          for (const r of JSON.parse(recipeRow.value)) {
            const n =
              quantity(r.quantity) * (r.multi ? (count > 1 ? 1 : 0) : count);
            if (n)
              consumes.set(
                Number(r.inventoryId),
                (consumes.get(Number(r.inventoryId)) || 0) + n,
              );
          }
          guard(
            "EXISTS(SELECT 1 FROM workflow_settings WHERE key='packaging' AND value=?)",
            recipeRow.value,
          );
          f.packedAt = now;
        }
        consume(consumes);
        f.productionCompletedAt = now;
        f.stage = "À livrer";
      } else if (action === "simpleShip") {
        assertStage(f, ["À livrer"]);
        const courier = (await courierList()).find(
          (c) => c.name === d.courier && c.active,
        );
        if (!courier) throw Error("Choisissez le livreur.");
        f.courier = courier.name;
        f.tracking = String(d.tracking || "").trim().slice(0, 80) || undefined;
        f.shippedAt = now;
        f.reason = undefined;
        f.stage = "Expédiée";
      } else if (action === "simpleDeliver") {
        assertStage(f, ["À livrer", "Expédiée"]);
        const list = await courierList();
        const courier = list.find(
          (c) => c.name === (d.courier || f.courier),
        );
        if (!courier) throw Error("Choisissez le livreur.");
        f.courier = courier.name;
        if (d.result === "delivered") {
          const cash =
            d.cash === undefined || d.cash === "" ? order.amount : Number(d.cash);
          if (!Number.isFinite(cash) || cash < 0)
            throw Error("Montant encaissé invalide.");
          if (Math.abs(cash - order.amount) > 0.005)
            f.reason = requiredText(d.reason, "Motif de l’écart");
          f.cashCollected = cash;
          f.deliveryFee = Number(courier.fee_per_delivered) || 0;
          f.shippedAt ||= now;
          f.deliveredAt = now;
          f.stage = "Espèces à remettre";
          for (const l of f.lines)
            for (const unitId of l.reserved)
              sql(
                "UPDATE finished_units SET state='sold' WHERE id=? AND order_id=?",
                unitId,
                id,
              );
        } else if (d.result === "notDelivered") {
          f.reason = requiredText(d.reason, "Motif de non-livraison");
          f.attempts = (f.attempts || 0) + 1;
          f.lastAttemptAt = now;
        } else if (d.result === "returned") {
          if (f.stage !== "Expédiée")
            throw Error("Expédiez la commande avant d’enregistrer un retour.");
          f.reason = requiredText(d.reason, "Motif du retour");
          f.deliveryFee = Number(courier.fee_per_return) || 0;
          f.returnedAt = now;
          f.stage = "Retour en cours";
        } else throw Error("Résultat invalide.");
      } else if (action === "feeCharge") {
        // Edit or remove the automatic courier-fee charge of a collected order.
        if (
          !canDeleteExpense(
            req.headers,
            (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
          )
        )
          throw Error("Seuls Saad et Wael peuvent modifier les charges.");
        assertStage(f, ["Clôturée"]);
        const before = { deliveryFee: f.deliveryFee ?? null, hidden: !!f.feeChargeHidden };
        if (d.hidden === true) {
          f.feeChargeHidden = true;
        } else {
          const fee = Number(d.amount);
          if (!Number.isFinite(fee) || fee <= 0 || fee > 1000)
            throw Error("Montant des frais invalide.");
          f.deliveryFee = Math.round(fee * 100) / 100;
          f.feeChargeHidden = undefined;
        }
        const after = { deliveryFee: f.deliveryFee ?? null, hidden: !!f.feeChargeHidden };
        if (JSON.stringify(before) === JSON.stringify(after))
          throw Error("Aucune modification à enregistrer.");
        editDetail = { before, after };
      } else if (action === "simpleUncash") {
        // Closed by mistake: the courier has not handed the money over yet.
        assertStage(f, ["Clôturée"]);
        if (f.settlementId)
          throw Error("Commande incluse dans un encaissement par virement : annulez l’encaissement.");
        if (!f.deliveredAt && f.cashCollected === undefined)
          throw Error("Commande sans livraison enregistrée.");
        editDetail = {
          before: { cashReceived: f.cashReceived ?? null },
          after: { cashReceived: null },
        };
        if (f.cashCollected === undefined) f.cashCollected = f.cashReceived;
        f.cashReceived = undefined;
        f.cashDifference = undefined;
        f.stage = "Espèces à remettre";
      } else if (action === "setCourier") {
        // Fix the courier of a shipped / delivered / returned order (fees recomputed).
        assertStage(f, ["Expédiée", "Espèces à remettre", "Clôturée", "Retour en cours"]);
        if (f.settlementId)
          throw Error("Commande déjà incluse dans un encaissement : livreur non modifiable.");
        const courier = (await courierList()).find((c) => c.name === d.courier);
        if (!courier) throw Error("Choisissez le livreur.");
        const before = {
          courier: f.courier || null,
          cashCollected: f.cashCollected ?? null,
          deliveryFee: f.deliveryFee ?? null,
        };
        f.courier = courier.name;
        if (f.stage === "Espèces à remettre" || f.stage === "Clôturée") {
          // Closed: the money received stays as recorded (net of the courier fee).
          const cash =
            d.cash === undefined || d.cash === "" ? order.amount : Number(d.cash);
          if (!Number.isFinite(cash) || cash < 0 || cash > 100000)
            throw Error("Montant payé par le client invalide.");
          f.cashCollected = cash;
          f.deliveryFee = Number(courier.fee_per_delivered) || 0;
        } else if (f.stage === "Retour en cours") {
          f.deliveryFee = Number(courier.fee_per_return) || 0;
        }
        const after = {
          courier: f.courier,
          cashCollected: f.cashCollected ?? null,
          deliveryFee: f.deliveryFee ?? null,
        };
        if (JSON.stringify(before) === JSON.stringify(after))
          throw Error("Aucune modification à enregistrer.");
        editDetail = { before, after };
      } else if (action === "cancelToReturn") {
        // Correction: an order marked "Annulée" was actually shipped and came back.
        if (
          !canDeleteExpense(
            req.headers,
            (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
          )
        )
          throw Error("Seuls Saad et Wael peuvent passer une commande annulée en retour.");
        assertStage(f, ["Annulée"]);
        const courier = (await courierList()).find(
          (c) => c.name === (d.courier || f.courier),
        );
        if (!courier) throw Error("Choisissez le livreur.");
        const reason = requiredText(d.reason, "Motif du retour");
        editDetail = {
          before: { stage: f.stage, courier: f.courier || null, reason: f.reason || null },
          after: { stage: "Retour en cours", courier: courier.name, reason },
        };
        // Pochettes already put back in stock by the cancellation: not counted twice.
        const reservedIds = f.lines.flatMap((l) => l.reserved || []);
        const restocked = await one(
          `SELECT COUNT(*) AS n FROM finished_units WHERE order_id IS NULL AND (origin_order_id=?${reservedIds.length ? " OR id IN (" + reservedIds.map(() => "?").join(",") + ")" : ""})`,
          id,
          ...reservedIds,
        );
        if (Number(restocked?.n) > 0) f.stockRestoredOnCancel = true;
        f.returnChecks = undefined;
        f.shippedAt ||= f.cancelledAt || now;
        f.cancelledAt = undefined;
        f.courier = courier.name;
        f.deliveryFee = Number(courier.fee_per_return) || 0;
        f.reason = reason;
        f.returnedAt = now;
        f.stage = "Retour en cours";
      } else if (action === "simpleReship") {
        assertStage(f, ["Retour en cours"]);
        if (f.stockRestoredOnCancel)
          throw Error("Pochettes déjà remises en stock à l’annulation : créez une nouvelle commande pour renvoyer.");
        f.reason = requiredText(d.reason, "Motif du nouvel envoi");
        f.returnedAt = undefined;
        f.deliveryFee = undefined;
        f.attempts = (f.attempts || 0) + 1;
        f.stage = "À livrer";
      } else if (action === "simpleReturn" || action === "simpleCancel") {
        if (action === "simpleReturn") assertStage(f, ["Retour en cours"]);
        else assertStage(f, ["À confirmer", "En production", "À livrer"]);
        const reason =
          action === "simpleCancel"
            ? requiredText(d.reason, "Motif de l’annulation")
            : String(d.reason || f.reason || "").slice(0, 500);
        // Products exist once production is validated: put them back in stock.
        const produced = !!f.productionCompletedAt;
        if (action === "simpleReturn" && f.stockRestoredOnCancel) {
          // Units went back to stock when the order was cancelled: only fix their state.
          const resalable = d.resalable === true;
          const location = resalable
            ? requiredText(d.location || "Atelier", "Emplacement", 120)
            : "Perte";
          const ids = f.lines.flatMap((l) => l.reserved || []);
          sql(
            `UPDATE finished_units SET state=?,location=? WHERE state='available' AND order_id IS NULL AND (origin_order_id=?${ids.length ? " OR id IN (" + ids.map(() => "?").join(",") + ")" : ""})`,
            resalable ? "available" : "lost",
            location,
            id,
            ...ids,
          );
          f.stockRestoredOnCancel = undefined;
          f.returnChecks = { resalable };
        } else if (produced) {
          const resalable = action === "simpleCancel" || d.resalable === true;
          const location = resalable
            ? requiredText(d.location || "Atelier", "Emplacement", 120)
            : "Perte";
          f.lines = resolveOrderDesigns(f.lines, await rows("SELECT * FROM artworks"));
          for (const l of f.lines) {
            for (const unitId of l.reserved)
              sql(
                "UPDATE finished_units SET state=?,location=?,order_id=NULL WHERE id=? AND order_id=?",
                resalable ? "available" : "lost",
                location,
                unitId,
                id,
              );
            for (let j = 0; j < (l.make || 0); j++)
              sql(
                "INSERT INTO finished_units(id,artwork_ref,product_name,collection_name,model,type,location,state,origin_order_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                crypto.randomUUID(),
                l.artworkRef || designKey(l.title),
                l.title,
                l.collection || null,
                l.model,
                l.type,
                location,
                resalable ? "available" : "lost",
                id,
                now,
              );
          }
          f.returnChecks = { resalable };
        }
        f.reason = reason || undefined;
        if (action === "simpleCancel") {
          f.cancelledAt = now;
          f.stage = "Annulée";
        } else {
          f.returnClosedAt = now;
          f.stage = "Retour clôturé";
        }
      } else if (action === "setTracking") {
        // Tracking number (optional) for shipped / delivered orders.
        assertStage(f, ["Expédiée", "Espèces à remettre", "Clôturée", "Retour en cours", "Retour clôturé"]);
        const tracking = String(d.tracking || "").trim().slice(0, 80) || undefined;
        if ((tracking || "") === (f.tracking || ""))
          throw Error("Aucune modification à enregistrer.");
        editDetail = {
          before: { tracking: f.tracking || null },
          after: { tracking: tracking || null },
        };
        f.tracking = tracking;
      } else if (action === "addProduct") {
        // Add a product to an open order, even when already produced or in delivery.
        assertStage(f, ["À confirmer", "En production", "À livrer", "Expédiée", "Espèces à remettre", "Clôturée"]);
        const delivered = ["Espèces à remettre", "Clôturée"].includes(f.stage);
        const qty = Math.floor(Number(d.quantity || 1));
        const unit = Number(d.unitPrice);
        if (!Number.isInteger(qty) || qty < 1 || qty > 99)
          throw Error("Quantité invalide.");
        if (!Number.isFinite(unit) || unit < 0 || unit > 10000)
          throw Error("Prix du produit invalide.");
        if (f.lines.length >= 20) throw Error("20 produits maximum.");
        const model = cleanModel(d.model);
        if (!model || model === "À préciser")
          throw Error("Le modèle iPhone est obligatoire.");
        let line: any = {
          title: requiredText(cleanLabel(d.title, 180), "Design", 180),
          collection: cleanLabel(d.collection, 80) || "Hors collection",
          model,
          type: "2D",
          quantity: qty,
          artworkRef: "",
          reserved: [],
          make: qty,
          addedAt: now,
        };
        [line] = resolveOrderDesigns([line], await rows("SELECT * FROM artworks"));
        const produced =
          ["À livrer", "Expédiée"].includes(f.stage) || (delivered && d.consume !== false);
        if (produced) {
          // Already-packed order: make this product now (finished stock first, then blanks).
          const available = await rows(
            "SELECT * FROM finished_units WHERE artwork_ref IN (?,?) AND model=? AND type=? AND state='available' ORDER BY created_at",
            line.artworkRef,
            designKey(line.title),
            line.model,
            line.type,
          );
          const selected = available.filter((u) => compatible(u, line)).slice(0, qty);
          line.reserved = selected.map((u) => u.id);
          line.make = qty - selected.length;
          for (const u of selected) {
            guard(
              "EXISTS(SELECT 1 FROM finished_units WHERE id=? AND state='available')",
              u.id,
            );
            sql(
              "UPDATE finished_units SET state=?,order_id=? WHERE id=?",
              delivered ? "sold" : "reserved",
              id,
              u.id,
            );
          }
          f.reused = (f.reused || 0) + selected.length;
          const blankStock = await rows(
            "SELECT * FROM inventory WHERE category='Pochettes vides'",
          );
          const consumes = planBlankConsumption([line], blankStock);
          for (const stock of blankStock.filter((st) => consumes.has(st.id)))
            guard(
              "EXISTS(SELECT 1 FROM inventory WHERE id=? AND item=? AND category=? AND blank_type IS ?)",
              stock.id,
              stock.item,
              stock.category,
              stock.blank_type,
            );
          consume(consumes);
        }
        f.lines = [...f.lines, line];
        const fee = order.shipping_fee ?? 0;
        const sub =
          Math.round(((order.subtotal ?? order.amount - fee) + unit * qty) * 100) / 100;
        const amount = Math.round((sub + fee) * 100) / 100;
        let items: any[] = [];
        try {
          items = JSON.parse(order.line_items || "[]");
        } catch {}
        if (!Array.isArray(items) || !items.length)
          items = f.lines.slice(0, -1).map((l) => ({
            title: l.title,
            collection: l.collection,
            model: l.model,
            type: l.type,
            quantity: l.quantity,
          }));
        items.push({
          title: line.title,
          collection: line.collection,
          model: line.model,
          type: line.type,
          quantity: qty,
          unitPrice: unit,
        });
        sql(
          "UPDATE orders SET line_items=?,subtotal=?,shipping_fee=?,amount=? WHERE id=?",
          JSON.stringify(items),
          sub,
          fee,
          amount,
          id,
        );
        let paid: number | undefined;
        if (delivered) {
          // Already delivered: the client paid for this product too.
          paid = d.paid === undefined || d.paid === "" ? unit * qty : Number(d.paid);
          if (!Number.isFinite(paid) || paid < 0 || paid > 100000)
            throw Error("Montant payé invalide.");
          paid = Math.round(paid * 100) / 100;
          f.cashCollected = Math.round(((f.cashCollected || 0) + paid) * 100) / 100;
          // A closed order is fully settled: the extra money is already in hand.
          if (f.stage === "Clôturée")
            f.cashReceived = Math.round(((f.cashReceived || 0) + paid) * 100) / 100;
        }
        editDetail = {
          ...(paid !== undefined ? { paid } : {}),
          added: { title: line.title, model: line.model, quantity: qty, unitPrice: unit },
          before: { amount: order.amount },
          after: { amount },
          producedNow: produced,
        };
      } else if (action === "setShipping") {
        // Adjust the delivery fee (e.g. client outside Casablanca chose "Casablanca").
        assertStage(f, orderEditableStages);
        const fee = Number(d.shippingFee);
        if (!Number.isFinite(fee) || fee < 0 || fee > 1000)
          throw Error("Frais de livraison invalides.");
        const beforeFee = order.shipping_fee ?? 0;
        const sub =
          order.subtotal ?? Math.round((order.amount - beforeFee) * 100) / 100;
        const amount = Math.round((sub + fee) * 100) / 100;
        sql(
          "UPDATE orders SET subtotal=?,shipping_fee=?,amount=? WHERE id=?",
          sub,
          fee,
          amount,
          id,
        );
        editDetail = {
          before: { amount: order.amount, shippingFee: beforeFee },
          after: { amount, shippingFee: fee },
        };
      } else if (action === "waMessage") {
        // WhatsApp confirmation message opened for sending (no stage change).
        const text = requiredText(d.text, "Message", 4000);
        f.waSentAt = now;
        f.waCount = ((f.waCount as number) || 0) + 1;
        editDetail = { message: text };
      } else if (action === "simpleUnship") {
        // Shipment entered by mistake / parcel taken back before delivery.
        assertStage(f, ["Expédiée"]);
        f.reason = String(d.reason || "").trim().slice(0, 500) || "Expédition annulée";
        f.courier = undefined;
        f.tracking = undefined;
        f.shippedAt = undefined;
        f.stage = "À livrer";
      } else if (action === "simpleUnconfirm") {
        // Undo a confirmation by mistake (nothing produced yet).
        assertStage(f, ["En production"]);
        f.confirmedAt = undefined;
        f.stage = "À confirmer";
      } else if (action === "simpleNoAnswer") {
        assertStage(f, ["À confirmer"]);
        f.attempts = (f.attempts || 0) + 1;
        f.lastAttemptAt = now;
        f.reason =
          String(d.reason || "").trim().slice(0, 500) ||
          "Client injoignable (" + f.attempts + ")";
      } else if (action === "simpleEdit") {
        assertStage(f, anyEditStages);
        const settled = settledStages.includes(f.stage);
        const before = {
          customer: order.customer,
          phone: order.phone,
          deliveryAddress: order.delivery_address,
          city: order.city,
          comment: order.comment,
          amount: order.amount,
          channel: order.channel,
          tracking: f.tracking || null,
          lines: f.lines.map((l) => ({
            title: cleanLabel(l.title, 180),
            collection: cleanLabel(l.collection, 80) || "Hors collection",
            model: cleanModel(l.model),
            type: l.type,
            quantity: l.quantity,
          })),
        };
        const customer = requiredText(d.customer, "Client", 120);
        const phone = phoneNumber(d.phone, !order.shopify_order_id);
        const address = String(d.deliveryAddress || "").trim().slice(0, 500);
        if (!address) throw Error("L’adresse de livraison est obligatoire.");
        const city = cleanLabel(d.city, 80) || null;
        const comment = String(d.comment || "").slice(0, 2000);
        let amount = Number(d.amount);
        let subtotal = order.subtotal ?? null,
          shippingFee = order.shipping_fee ?? null;
        if (settled) {
          amount = order.amount;
          d.channel = order.channel;
        }
        if (d.subtotal !== undefined && d.subtotal !== "") {
          subtotal = Number(d.subtotal);
          shippingFee = Number(d.shippingFee || 0);
          if (!(subtotal > 0) || !(shippingFee >= 0) || shippingFee > 1000)
            throw Error("Prix produits ou livraison invalide.");
          amount = Math.round((subtotal + shippingFee) * 100) / 100;
        }
        if (settled && amount !== order.amount && d.adjustCash !== false) {
          // Price corrected after delivery: the client paid the new amount.
          const delta = Math.round((amount - order.amount) * 100) / 100;
          if (f.stage === "Espèces à remettre" || f.stage === "Clôturée") {
            f.cashCollected = Math.max(0, Math.round(((f.cashCollected || 0) + delta) * 100) / 100);
            // Closed order: the difference is considered already in hand.
            if (f.stage === "Clôturée")
              f.cashReceived = Math.max(0, Math.round(((f.cashReceived || 0) + delta) * 100) / 100);
          }
        }
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100000)
          throw Error("Montant invalide.");
        let channel = order.channel;
        if (!order.shopify_order_id && ["WhatsApp", "Vente directe"].includes(d.channel))
          channel = d.channel;
        let changedLines = false;
        if (Array.isArray(d.lines)) {
          const next = d.lines.map((l: any) => ({
            title: cleanLabel(l.title, 180),
            collection: cleanLabel(l.collection, 80) || "Hors collection",
            model: cleanModel(l.model),
            type: l.type === "3D" ? "3D" : "2D",
            quantity: Math.floor(Number(l.quantity)),
          }));
          if (!next.length || next.length > 20)
            throw Error("Entre 1 et 20 produits.");
          for (const l of next) {
            if (!l.title) throw Error("Le design de chaque produit est obligatoire.");
            if (!l.model) throw Error("Le modèle de chaque produit est obligatoire.");
            if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 99)
              throw Error("Quantité invalide.");
          }
          changedLines =
            JSON.stringify(next) !== JSON.stringify(before.lines);
          if (changedLines) {
            let previous: any[] = [];
            try {
              previous = JSON.parse(order.line_items || "[]");
            } catch {}
            const oldLines = f.lines;
            if (productEditableStages.includes(f.stage)) {
              // Not produced yet: plain replacement.
              f.lines = next.map((l: any) => ({
                ...l,
                artworkRef: "",
                reserved: [],
                make: l.quantity,
              }));
            } else {
              // Already produced (or delivered): keep production history per line.
              if (next.length !== oldLines.length)
                throw Error(
                  "Produits déjà fabriqués : modifiez les lignes existantes (ou utilisez « Ajouter un produit »).",
                );
              const remake =
                ["À livrer", "Expédiée"].includes(f.stage) && d.remake !== false;
              const toMake: any[] = [];
              f.lines = next.map((l: any, i: number) => {
                const was = oldLines[i];
                const sameBlank = was && was.model === l.model && was.type === l.type;
                const extra = !was ? l.quantity : sameBlank ? Math.max(0, l.quantity - was.quantity) : l.quantity;
                if (remake && extra) toMake.push({ ...l, make: extra, reserved: [] });
                return {
                  ...(was || {}),
                  ...l,
                  artworkRef: "",
                  reserved: was?.reserved || [],
                  make: (was?.make ?? 0) + (remake ? extra : 0),
                };
              });
              if (toMake.length) {
                const blankStock = await rows(
                  "SELECT * FROM inventory WHERE category='Pochettes vides'",
                );
                const consumes = planBlankConsumption(toMake, blankStock);
                for (const stock of blankStock.filter((st) => consumes.has(st.id)))
                  guard(
                    "EXISTS(SELECT 1 FROM inventory WHERE id=? AND item=? AND category=? AND blank_type IS ?)",
                    stock.id,
                    stock.item,
                    stock.category,
                    stock.blank_type,
                  );
                consume(consumes);
              }
            }
            f.lines = resolveOrderDesigns(f.lines, await rows("SELECT * FROM artworks"));
            const items = next.map((l: any, i: number) => ({
              ...(previous[i] && previous[i].title === l.title ? previous[i] : {}),
              ...l,
            }));
            sql(
              "UPDATE orders SET line_items=?,design=?,collection=?,model=?,type=? WHERE id=?",
              JSON.stringify(items),
              next[0].title,
              next[0].collection,
              next[0].model,
              next[0].type,
              id,
            );
          }
        }
        sql(
          "UPDATE orders SET customer=?,phone=?,delivery_address=?,city=?,comment=?,amount=?,channel=?,subtotal=?,shipping_fee=? WHERE id=?",
          customer,
          phone,
          address,
          city,
          comment,
          amount,
          channel,
          subtotal,
          shippingFee,
          id,
        );
        if (!order.shopify_order_id) f.channel = channel;
        // Optional tracking number, editable once the parcel is shipped.
        let tracking: string | null | undefined = undefined;
        if (d.tracking !== undefined && f.stage !== "À confirmer" && f.stage !== "En production" && f.stage !== "À livrer") {
          tracking = String(d.tracking || "").trim().slice(0, 80) || null;
          f.tracking = tracking || undefined;
        }
        f.editedAt = now;
        const after = {
          customer,
          phone,
          deliveryAddress: address,
          city,
          comment,
          amount,
          channel,
          tracking,
          lines: changedLines
            ? f.lines.map((l) => ({
                title: l.title,
                collection: l.collection,
                model: l.model,
                type: l.type,
                quantity: l.quantity,
              }))
            : undefined,
        };
        const changes = Object.fromEntries(
          Object.entries(after).filter(
            ([k, v]) =>
              v !== undefined &&
              JSON.stringify(v) !== JSON.stringify((before as any)[k] ?? null),
          ),
        );
        if (!Object.keys(changes).length)
          throw Error("Aucune modification à enregistrer.");
        editDetail = {
          before: Object.fromEntries(
            Object.keys(changes).map((k) => [k, (before as any)[k]]),
          ),
          after: changes,
        };
      } else if (action === "map") {
        if (
          ![
            "Choix du produit",
            "À attribuer",
            "En livraison",
            "Espèces à remettre",
            "Retour chez le livreur",
            "À ranger",
          ].includes(f.stage)
        )
          throw Error("Références verrouillées pendant la fabrication.");
        if (f.lines.some((l) => l.reserved.length))
          throw Error("Les produits réservés ne peuvent pas être remappés.");
        if (!Array.isArray(d.lines) || d.lines.length !== f.lines.length)
          throw Error("Produits invalides.");
        for (let i = 0; i < f.lines.length; i++) {
          const input = d.lines[i];
          if (!["2D", "3D"].includes(input.type)) throw Error("Type invalide.");
          f.lines[i] = {
            ...f.lines[i],
            model: requiredText(input.model, "Modèle iPhone", 80),
            type: input.type,
          };
        }
        f.lines = resolveOrderDesigns(
          f.lines,
          await rows("SELECT * FROM artworks"),
        );
        sql(
          "UPDATE orders SET line_items=?,design=?,collection=?,model=?,type=? WHERE id=?",
          JSON.stringify(f.lines),
          f.lines[0].title,
          f.lines[0].collection || "Hors collection",
          f.lines[0].model,
          f.lines[0].type,
          id,
        );
        if (order.shopify_order_id) f.channel = "Shopify";
        else {
          if (!["WhatsApp", "Vente directe"].includes(d.channel))
            throw Error("Canal invalide.");
          f.channel = d.channel;
        }
      } else if (action === "confirm") {
        assertStage(f, ["À confirmer", "À rappeler"]);
        if (!String(order.delivery_address || "").trim())
          throw Error("Renseignez l’adresse avant confirmation.");
        f.confirmedAt = now;
        f.stage = "Choix du produit";
        f.reason = undefined;
      } else if (action === "recall" || action === "reject") {
        assertStage(f, ["À confirmer", "À rappeler"]);
        f.reason = requiredText(d.reason, "Motif");
        f.stage =
          action === "recall" ? "À rappeler" : "Refusée avant production";
      } else if (action === "choose") {
        assertStage(f, ["Choix du produit"]);
        f.lines = resolveOrderDesigns(
          f.lines,
          await rows("SELECT * FROM artworks"),
        );
        mapped();
        if (!Array.isArray(d.reserve) || d.reserve.length !== f.lines.length)
          throw Error("Choix invalide.");
        const taken = new Set<string>();
        for (let i = 0; i < f.lines.length; i++) {
          const l = f.lines[i],
            requested = Number(d.reserve[i]);
          if (
            !Number.isInteger(requested) ||
            requested < 0 ||
            requested > l.quantity
          )
            throw Error("Quantité à réserver invalide.");
          const available = await rows(
            "SELECT * FROM finished_units WHERE artwork_ref IN (?,?) AND model=? AND type=? AND state=? ORDER BY created_at",
            l.artworkRef,
            designKey(l.title),
            l.model,
            l.type,
            "available",
          );
          const units = available
            .filter((u) => compatible(u, l) && !taken.has(u.id))
            .slice(0, requested);
          if (units.length !== requested)
            throw Error("Stock fini insuffisant pour " + l.title);
          for (const u of units) {
            taken.add(u.id);
            guard(
              "EXISTS(SELECT 1 FROM finished_units WHERE id=? AND state='available')",
              u.id,
            );
            sql(
              "UPDATE finished_units SET state='reserved',order_id=? WHERE id=?",
              id,
              u.id,
            );
          }
          l.reserved = units.map((u) => u.id);
          l.make = l.quantity - requested;
        }
        f.reused = f.lines.reduce((n, l) => n + l.reserved.length, 0);
        f.stage = f.lines.some((l) => l.make > 0)
          ? "À fabriquer"
          : "À emballer";
      } else if (action === "start") {
        assertStage(f, ["À fabriquer", "À refaire"]);
        f.lines = resolveOrderDesigns(
          f.lines,
          await rows("SELECT * FROM artworks"),
        );
        mapped();
        if (d.blankConfirmed !== true)
          throw Error("Vérifiez la compatibilité des pochettes vierges.");
        const blankStock = await rows(
          "SELECT * FROM inventory WHERE category='Pochettes vides'",
        );
        const consumes = planBlankConsumption(
          f.lines,
          blankStock,
          f.stage === "À refaire" ? f.reworkLine : undefined,
          f.stage === "À refaire" ? f.rework : undefined,
        );
        for (const stock of blankStock.filter((s) => consumes.has(s.id)))
          guard(
            "EXISTS(SELECT 1 FROM inventory WHERE id=? AND item=? AND category=? AND blank_type IS ?)",
            stock.id,
            stock.item,
            stock.category,
            stock.blank_type,
          );
        consume(consumes);
        f.stage = "En production";
      } else if (action === "qc") {
        assertStage(f, ["En production"]);
        if (d.result === "pass") {
          if (d.checks !== true)
            throw Error(
              "Validez le contrôle visuel, le modèle et l’impression.",
            );
          f.stage = "À emballer";
          f.productionCompletedAt = now;
          f.rework = undefined;
          f.reworkLine = undefined;
        } else if (d.result === "fail") {
          f.reason = requiredText(d.reason, "Défaut");
          const index = Number(d.lineIndex),
            count = quantity(d.quantity);
          if (!f.lines[index] || count > f.lines[index].make)
            throw Error("Quantité défectueuse invalide.");
          f.rework = count;
          f.reworkLine = index;
          f.stage = "À refaire";
        } else throw Error("Résultat invalide.");
      } else if (action === "beginPack") {
        assertStage(f, ["À emballer"]);
        f.packingStartedAt = now;
        f.stage = "En emballage";
      } else if (action === "pack") {
        assertStage(f, ["À emballer", "En emballage"]);
        const row = await one(
          "SELECT * FROM workflow_settings WHERE key='packaging'",
        );
        if (!row) throw Error("Configurez la recette d’emballage dans Stock.");
        const recipe = JSON.parse(row.value),
          count = f.lines.reduce((n, l) => n + l.quantity, 0),
          consumes = new Map<number, number>();
        for (const r of recipe) {
          const n =
            quantity(r.quantity) * (r.multi ? (count > 1 ? 1 : 0) : count);
          if (n)
            consumes.set(
              Number(r.inventoryId),
              (consumes.get(Number(r.inventoryId)) || 0) + n,
            );
        }
        guard(
          "EXISTS(SELECT 1 FROM workflow_settings WHERE key='packaging' AND value=?)",
          row.value,
        );
        consume(consumes);
        f.packedAt = now;
        f.stage = "À attribuer";
      } else if (action === "assign") {
        assertStage(f, ["À attribuer"]);
        if (!couriers.includes(d.courier)) throw Error("Livreur invalide.");
        if (d.available !== true)
          throw Error("Confirmez la disponibilité du livreur.");
        f.courier = d.courier;
        f.stage = "En livraison";
      } else if (action === "deliver") {
        assertStage(f, ["En livraison"]);
        if (!f.courier)
          throw Error("Attribuez un livreur avant de valider la livraison.");
        if (d.result === "delivered") {
          const cash = Number(d.cash);
          if (!Number.isFinite(cash) || cash < 0)
            throw Error("Montant encaissé invalide.");
          if (Math.abs(cash - order.amount) > 0.005)
            f.reason = requiredText(d.reason, "Motif de l’écart de paiement");
          f.cashCollected = cash;
          f.deliveredAt = now;
          f.stage = "Espèces à remettre";
          for (const l of f.lines)
            for (const unitId of l.reserved)
              sql(
                "UPDATE finished_units SET state='sold' WHERE id=? AND order_id=?",
                unitId,
                id,
              );
        } else if (
          ["refused", "notDelivered", "cancelled"].includes(d.result)
        ) {
          f.reason = requiredText(d.reason, "Motif de livraison");
          f.stage = "Retour chez le livreur";
        } else throw Error("Résultat invalide.");
      } else if (action === "cash") {
        assertStage(f, ["Espèces à remettre"]);
        if (!f.courier || f.cashCollected === undefined)
          throw Error("Renseignez le livreur et les espèces collectées.");
        const received = Number(d.cash);
        if (!Number.isFinite(received) || received < 0)
          throw Error("Montant reçu invalide.");
        const difference =
          Math.round((f.cashCollected - (f.deliveryFee || 0) - received) * 100) /
          100;
        if (difference) f.reason = requiredText(d.reason, "Motif de l’écart");
        f.cashReceived = received;
        f.cashDifference = difference;
        f.stage = "Clôturée";
      } else if (action === "return") {
        assertStage(f, ["Retour chez le livreur"]);
        f.lines = resolveOrderDesigns(
          f.lines,
          await rows("SELECT * FROM artworks"),
        );
        mapped();
        if (d.received !== true)
          throw Error("Confirmez la réception physique chez Ayman.");
        if (
          !Array.isArray(d.resalable) ||
          d.resalable.length !== f.lines.reduce((n, l) => n + l.quantity, 0)
        )
          throw Error("Vérifiez chaque pochette.");
        let index = 0;
        f.returnChecks = {};
        for (const l of f.lines) {
          for (let j = 0; j < l.quantity; j++) {
            const unitId = l.reserved[j] || crypto.randomUUID(),
              good = d.resalable[index++] === true;
            f.returnChecks[unitId] = good;
            if (!good)
              requiredText(d.reason, "Motif du produit non revendable");
            if (l.reserved[j])
              sql(
                "UPDATE finished_units SET state=?,location=?,order_id=? WHERE id=?",
                good ? "awaiting_storage" : "lost",
                "Chez Ayman",
                id,
                unitId,
              );
            else
              sql(
                "INSERT INTO finished_units(id,artwork_ref,model,type,location,state,order_id,origin_order_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
                unitId,
                l.artworkRef,
                l.model,
                l.type,
                "Chez Ayman",
                good ? "awaiting_storage" : "lost",
                id,
                id,
                now,
              );
          }
        }
        if (d.reason) f.reason = String(d.reason).slice(0, 500);
        f.stage = Object.values(f.returnChecks).some(Boolean)
          ? "À ranger"
          : "Retour clôturé";
      } else if (action === "restock") {
        assertStage(f, ["À ranger"]);
        const location = requiredText(d.location, "Emplacement", 120);
        if (d.received !== true)
          throw Error("Confirmez la réception et le rangement par Kaoutar.");
        for (const [unitId, good] of Object.entries(f.returnChecks || {}))
          if (good) {
            guard(
              "EXISTS(SELECT 1 FROM finished_units WHERE id=? AND state='awaiting_storage' AND order_id=?)",
              unitId,
              id,
            );
            sql(
              "UPDATE finished_units SET state='available',location=?,order_id=NULL WHERE id=?",
              location,
              unitId,
            );
          }
        f.stage = "Retour clôturé";
      } else if (action === "retry") {
        assertStage(f, ["Retour chez le livreur"]);
        f.reason = requiredText(d.reason, "Motif du nouveau passage");
        f.stage = "En livraison";
      } else if (action === "cancel") {
        assertStage(f, [
          "Choix du produit",
          "À fabriquer",
          "À emballer",
          "En emballage",
          "À attribuer",
        ]);
        f.reason = requiredText(d.reason, "Motif");
        if (["À emballer", "En emballage", "À attribuer"].includes(f.stage)) {
          f.stage = "Retour chez le livreur";
        } else {
          for (const l of f.lines)
            for (const unitId of l.reserved)
              sql(
                "UPDATE finished_units SET state='available',order_id=NULL WHERE id=? AND order_id=?",
                unitId,
                id,
              );
          f.stage = "Annulée";
        }
      } else throw Error("Action inconnue.");
      sql(
        "UPDATE workflow_orders SET payload=?,revision=revision+1 WHERE order_id=? AND revision=?",
        JSON.stringify(f),
        id,
        current.revision,
      );
      sql("UPDATE orders SET status=? WHERE id=?", summaryStatus(f.stage), id);
      log(id, {
        ...(editDetail || {}),
        stage: f.stage,
        reason: f.reason,
        result: d.result,
        lines: f.lines,
        courier: f.courier,
        cashCollected: f.cashCollected,
        cashReceived: f.cashReceived,
        returnChecks: f.returnChecks,
        consumptions: consumptionDetails,
      });
    }
    sql("DELETE FROM workflow_guard WHERE id=?", guardId);
    try {
      await db().batch(statements);
    } catch (e) {
      console.error("Workflow transaction rejected", e);
      return NextResponse.json(
        {
          error:
            "Stock insuffisant ou fiche modifiée par un collègue. Actualisez avant de réessayer.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Action impossible." },
      { status: 400 },
    );
  }
}
