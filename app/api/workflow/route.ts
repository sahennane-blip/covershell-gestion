import { NextRequest, NextResponse } from "next/server";
import { storeCatalog } from "@/lib/store-catalog";
import { operationActor, operators } from "@/lib/operations-access";
import { env } from "cloudflare:workers";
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
    "SELECT * FROM orders WHERE deleted_at IS NULL AND tracking_version=2",
  );
  for (const o of orders)
    await db()
      .prepare(
        "INSERT OR IGNORE INTO workflow_orders(order_id,revision,payload) VALUES(?,0,?)",
      )
      .bind(o.id, JSON.stringify(initialFlow(o)))
      .run();
}
export async function GET(req: NextRequest) {
  try {
    await initialize();
    const [flows, artworks, units, settings, events] = await Promise.all([
      rows(
        "SELECT w.* FROM workflow_orders w JOIN orders o ON o.id=w.order_id WHERE o.deleted_at IS NULL",
      ),
      rows("SELECT * FROM artworks ORDER BY ref"),
      rows("SELECT * FROM finished_units ORDER BY created_at DESC"),
      rows("SELECT * FROM workflow_settings"),
      rows(
        "SELECT e.* FROM workflow_events e LEFT JOIN orders o ON o.id=e.order_id WHERE e.order_id IS NULL OR o.deleted_at IS NULL ORDER BY e.created_at DESC LIMIT 200",
      ),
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
        throw Error("Stock initial : Saad ou Kaoutar.");
      let ref: string,
        productId: string | null = null,
        productName: string | null = null,
        collectionId: string | null = null,
        collectionName: string | null = null;
      if (d.productId) {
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
    } else {
      const id = Number(d.orderId);
      const order = await one(
        "SELECT * FROM orders WHERE id=? AND deleted_at IS NULL",
        id,
      );
      if (!order) throw Error("Commande introuvable.");
      if (order.tracking_version !== 2)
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
      if (
        ![
          "simpleConfirm",
          "simpleMap",
          "simpleProduce",
          "simpleDeliver",
          "cash",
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
            throw Error("Renseignez le modèle et le type de chaque produit.");
      };
      const consumptionDetails: { inventoryId: number; quantity: number }[] =
        [];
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
          if (!["2D", "3D"].includes(d.lines[i].type))
            throw Error("Type invalide.");
          return {
            ...l,
            model: requiredText(d.lines[i].model, "Modèle", 80),
            type: d.lines[i].type,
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
      } else if (action === "simpleDeliver") {
        assertStage(f, ["À livrer"]);
        if (!couriers.includes(d.courier))
          throw Error("Choisissez le livreur.");
        f.courier = d.courier;
        if (d.result === "delivered") {
          const cash = Number(d.cash);
          if (!Number.isFinite(cash) || cash < 0)
            throw Error("Montant encaissé invalide.");
          if (Math.abs(cash - order.amount) > 0.005)
            f.reason = requiredText(d.reason, "Motif de l’écart");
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
        } else if (d.result === "notDelivered") {
          f.reason = requiredText(d.reason, "Motif de non-livraison");
        } else throw Error("Résultat invalide.");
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
        const difference = Math.round((f.cashCollected - received) * 100) / 100;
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
