import { NextRequest, NextResponse } from "next/server";
import { eq, isNull, isNotNull, and, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  orders,
  expenses,
  incomes,
  inventory,
  workflowOrders,
  workflowEvents,
  workflowSettings,
} from "@/db/schema";
import { blankStockType, cleanLabel, cleanModel } from "@/lib/workflow";
import { canDeleteExpense } from "@/lib/expense-permissions";
import { financeSummary, isFeeCharged } from "@/lib/finance";
import { expenseDetails } from "@/lib/expense-details";
import { phoneNumber } from "@/lib/order-details";
import { ensureManualReferences } from "@/lib/manual-references";
import { env } from "cloudflare:workers";
import { syncShopifyOrders } from "@/lib/shopify-import";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    // One-off historical cleanups (cleanupRequestedOrders / cleanupRequestedTestData)
    // were applied on the original database and are no longer run on every load.
    try {
      await syncShopifyOrders();
    } catch (e) {
      console.error("Shopify sync pending", e);
    }
    await ensureManualReferences();
    const db = getDb();
    const [o, e, i, w, balance, excludedOrders, inc] = await Promise.all([
      db.select().from(orders).where(isNull(orders.deletedAt)),
      db.select().from(expenses).where(isNull(expenses.deletedAt)),
      db.select().from(inventory),
      db.select().from(workflowOrders),
      db
        .select()
        .from(workflowSettings)
        .where(eq(workflowSettings.key, "opening_cash_balance")),
      db
        .select({ id: orders.id })
        .from(orders)
        .where(isNotNull(orders.financeExcludedAt)),
      db.select().from(incomes).where(isNull(incomes.deletedAt)),
    ]);
    const excluded = new Set(excludedOrders.map((row) => row.id));
    const flows = new Map(
      w.map((row) => [row.orderId, JSON.parse(row.payload)]),
    );
    return NextResponse.json({
      orders: o.map((order) => ({
        ...order,
        deliveredAt: flows.get(order.id)?.deliveredAt,
      })),
      expenses: e,
      // Courier fees (e.g. TAWSSIL 33 DH / parcel) of collected orders, automatic.
      autoExpenses: o
        .filter((order) => !excluded.has(order.id))
        .flatMap((order) => {
          const f = flows.get(order.id);
          if (!f || !isFeeCharged(f)) return [];
          const ref = order.shopifyOrderName || order.manualReference || "#" + order.id;
          return [
            {
              id: "auto-" + order.id,
              auto: true,
              orderId: order.id,
              label: "Frais " + f.courier + " · " + ref,
              category: "Frais de livraison",
              amount: Number(f.deliveryFee),
              operationDate: String(f.settledAt || f.deliveredAt || order.createdAt || "").slice(0, 10) || null,
            },
          ];
        }),
      inventory: i,
      finance: financeSummary(
        w
          .filter((row) => !excluded.has(row.orderId))
          .map((row) => flows.get(row.orderId)),
        e,
        balance[0] ? JSON.parse(balance[0].value).amount : 0,
        inc,
      ),
      canEditExpense: canDeleteExpense(
        req.headers,
        (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
      ),
      canDeleteExpense: canDeleteExpense(
        req.headers,
        (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
      ),
      canDeleteOrder:
        req.headers.get("oai-authenticated-user-email")?.toLowerCase() ===
          "sahennane@gmail.com" ||
        (!!(env as unknown as Record<string, string>)
          .COVERSHELL_OWNER_USER_ID &&
          req.headers.get("oai-authenticated-user-id") ===
            (env as unknown as Record<string, string>)
              .COVERSHELL_OWNER_USER_ID),
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Données indisponibles" },
      { status: 503 },
    );
  }
}
export async function POST(req: NextRequest) {
  try {
    const data = (await req.json()) as Record<string, any>;
    const db = getDb();
    const now = new Date().toISOString();
    if (data.kind === "orders") {
      // CoverShell only sells 2D cases now: 2D unless 3D is explicitly given.
      data.type = data.type === "3D" ? "3D" : "2D";
      // Product price + delivery fee → amount collected at delivery.
      if (data.subtotal !== undefined && data.subtotal !== "") {
        const sub = Number(data.subtotal),
          fee = Number(data.shippingFee || 0);
        if (!(sub > 0) || !(fee >= 0) || fee > 1000)
          throw Error("Prix produits ou livraison invalide");
        data.amount = Math.round((sub + fee) * 100) / 100;
        data.subtotal = sub;
        data.shippingFee = fee;
      } else {
        data.subtotal = null;
        data.shippingFee = null;
      }
      if (
        !data.customer ||
        !String(data.deliveryAddress || "").trim() ||
        !data.collection ||
        !data.design ||
        !data.model ||
        !["2D", "3D"].includes(data.type) ||
        !(Number(data.amount) > 0)
      )
        throw Error("Champs invalides");
      const extras = JSON.parse(String(data.extraItems || "[]"));
      if (!Array.isArray(extras)) throw Error("Produits invalides");
      const productItems = [
        {
          title: cleanLabel(data.design, 180),
          collection: cleanLabel(data.collection, 80),
          model: cleanModel(data.model),
          type: data.type,
          quantity: Number(data.quantity || 1),
        },
        ...extras.map((i: any) => ({
          ...i,
          title: cleanLabel(i.title, 180),
          collection: cleanLabel(i.collection, 80),
          model: cleanModel(i.model),
          type: i.type === "3D" ? "3D" : "2D",
          quantity: Number(i.quantity),
        })),
      ];
      if (
        !Array.isArray(extras) ||
        productItems.length > 20 ||
        productItems.some(
          (i) =>
            !i.title ||
            !i.collection ||
            !i.model ||
            !["2D", "3D"].includes(i.type) ||
            !Number.isInteger(i.quantity) ||
            i.quantity < 1 ||
            i.quantity > 99,
        )
      )
        throw Error("Produits invalides");
      const phone = phoneNumber(data.phone, true),
        channel = data.channel === "WhatsApp" ? "WhatsApp" : "Vente directe";
      const results = await db.batch([
        db
          .insert(workflowSettings)
          .values({ key: "manual_order_sequence", value: "1" })
          .onConflictDoUpdate({
            target: workflowSettings.key,
            set: { value: sql`CAST(CAST(value AS INTEGER)+1 AS TEXT)` },
          }),
        db
          .insert(orders)
          .values({
            trackingVersion: 2,
            phone,
            manualReference: sql`${channel === "WhatsApp" ? "WA-" : "VD-"}||printf('%04d',(SELECT CAST(value AS INTEGER) FROM workflow_settings WHERE key='manual_order_sequence'))`,
            lineItems: JSON.stringify(productItems),
            channel: data.channel === "WhatsApp" ? "WhatsApp" : "Vente directe",
            customer: String(data.customer).slice(0, 120),
            deliveryAddress: String(data.deliveryAddress || "").slice(0, 500),
            city: cleanLabel(data.city, 80) || null,
            subtotal: data.subtotal,
            shippingFee: data.shippingFee,
            comment: String(data.comment || "").slice(0, 2000),
            collection: productItems[0].collection,
            design: productItems[0].title.slice(0, 120),
            model: productItems[0].model.slice(0, 50),
            type: data.type,
            amount: Number(data.amount),
            status: "À confirmer",
            createdAt: now,
          })
          .returning({ id: orders.id, reference: orders.manualReference }),
      ]);
      const created = results[1][0];
      return NextResponse.json({
        ok: true,
        id: created.id,
        orderNumber: created.id + 1003,
        reference: created.reference,
      });
    } else if (data.kind === "expenses") {
      const details = expenseDetails(data);
      await db.insert(expenses).values({ ...details, createdAt: now });
    } else if (data.kind === "inventory") {
      if (
        !data.item ||
        !data.category ||
        !Number.isInteger(Number(data.quantity)) ||
        Number(data.quantity) < 0
      )
        throw Error("Champs invalides");
      const blankType =
        data.category === "Pochettes vides"
          ? data.blankType === undefined
            ? blankStockType(data)
            : data.blankType
          : null;
      if (
        data.category === "Pochettes vides" &&
        !["2D", "3D"].includes(blankType)
      )
        throw Error("Choisissez 2D ou 3D");
      await db
        .insert(inventory)
        .values({
          blankType,
          item: String(data.item).slice(0, 120),
          category: String(data.category).slice(0, 80),
          quantity: Number(data.quantity),
          minimum: Math.max(0, Number(data.minimum) || 0),
        });
    } else throw Error("Type invalide");
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Vérifiez les champs saisis" },
      { status: 400 },
    );
  }
}
export async function PATCH(req: NextRequest) {
  try {
    const data = (await req.json()) as Record<string, any>,
      db = getDb(),
      id = Number(data.id);
    if (!Number.isInteger(id) || id < 1) throw Error("ID invalide");
    if (data.kind === "orders") {
      // CoverShell only sells 2D cases now: 2D unless 3D is explicitly given.
      data.type = data.type === "3D" ? "3D" : "2D";
      if (data.status !== undefined) {
        throw Error("Utilisez les étapes du workflow pour changer le statut");
      } else if (
        data.deliveryAddress !== undefined ||
        data.comment !== undefined ||
        data.phone !== undefined
      ) {
        await db
          .update(orders)
          .set({
            ...(data.deliveryAddress !== undefined
              ? {
                  deliveryAddress: String(data.deliveryAddress || "").slice(
                    0,
                    500,
                  ),
                }
              : {}),
            ...(data.comment !== undefined
              ? { comment: String(data.comment || "").slice(0, 2000) }
              : {}),
            ...(data.phone !== undefined
              ? { phone: phoneNumber(data.phone) }
              : {}),
          })
          .where(and(eq(orders.id, id), isNull(orders.deletedAt)));
      } else throw Error("Champs invalides");
    } else if (data.kind === "inventory") {
      const current = (
        await db.select().from(inventory).where(eq(inventory.id, id))
      )[0];
      if (!current) throw Error("Article introuvable");
      if (data.mergeInto !== undefined) {
        // Merge a duplicate stock line into another one of the same category.
        const intoId = Number(data.mergeInto);
        const target = (
          await db.select().from(inventory).where(eq(inventory.id, intoId))
        )[0];
        if (!target || target.id === current.id || target.category !== current.category)
          throw Error("Fusion impossible");
        const { env: e } = await import("cloudflare:workers");
        await e.DB!.batch([
          e.DB!.prepare("UPDATE inventory SET quantity=quantity+? WHERE id=?").bind(current.quantity, target.id),
          e.DB!.prepare("DELETE FROM inventory WHERE id=?").bind(current.id),
          e.DB!.prepare(
            "INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,NULL,'inventory_merge','Ajustement de stock',?,?,?)",
          ).bind(
            crypto.randomUUID(),
            req.headers.get("oai-authenticated-user-email") || "Session autorisée",
            JSON.stringify({ from: current, into: target.id, added: current.quantity }),
            new Date().toISOString(),
          ),
        ]);
        return NextResponse.json({ ok: true });
      }
      const changes: { quantity?: number; blankType?: string; item?: string } = {};
      if (data.item !== undefined) {
        const item = String(data.item).replace(/\s+/g, " ").trim().slice(0, 120);
        if (!item) throw Error("Nom invalide");
        changes.item = item;
      }
      if (data.quantity !== undefined) {
        const quantity = Number(data.quantity);
        if (!Number.isInteger(quantity) || quantity < 0)
          throw Error("Quantité invalide");
        changes.quantity = quantity;
      }
      if (data.blankType !== undefined) {
        if (
          current.category !== "Pochettes vides" ||
          !["2D", "3D"].includes(data.blankType)
        )
          throw Error("Type invalide");
        changes.blankType = data.blankType;
      }
      if (!Object.keys(changes).length) throw Error("Champs invalides");
      await db.batch([
        db.update(inventory).set(changes).where(eq(inventory.id, id)),
        db
          .insert(workflowEvents)
          .values({
            id: crypto.randomUUID(),
            action: "inventory_adjustment",
            actor: "Ajustement de stock",
            account:
              req.headers.get("oai-authenticated-user-email") ||
              "Session autorisée",
            detail: JSON.stringify({
              inventoryId: id,
              ...changes,
              previousBlankType: current.blankType,
              previousItem: current.item,
            }),
            createdAt: new Date().toISOString(),
          }),
      ]);
    } else throw Error("Type invalide");
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Mise à jour impossible" },
      { status: 400 },
    );
  }
}

// Owner-only removal of exact, untouched manual orders; never reimports Shopify orders.
export async function DELETE(req: NextRequest) {
  const { env } = await import("cloudflare:workers");
  const ownerId = (env as unknown as Record<string, string>)
    .COVERSHELL_OWNER_USER_ID;
  const account = req.headers
    .get("oai-authenticated-user-email")
    ?.trim()
    .toLowerCase();
  if (!(
    (ownerId && req.headers.get("oai-authenticated-user-id") === ownerId) ||
    account === "sahennane@gmail.com"
  ))
    return NextResponse.json(
      { error: "Action réservée au propriétaire." },
      { status: 403 },
    );
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  try {
    const { targets } = (await req.json()) as {
      targets: { id: number; createdAt: string }[];
    };
    if (
      !Array.isArray(targets) ||
      targets.length < 1 ||
      targets.length > 3 ||
      new Set(targets.map((t) => t.id)).size !== targets.length ||
      targets.some(
        (t) =>
          !Number.isInteger(t.id) ||
          t.id < 1 ||
          typeof t.createdAt !== "string",
      )
    )
      return NextResponse.json(
        { error: "Commandes invalides." },
        { status: 400 },
      );
    if (!env.DB) throw Error("Base indisponible");
    const connection = env.DB,
      guardId = crypto.randomUUID();
    const statements = [
      connection
        .prepare("INSERT INTO workflow_guard(id,value) VALUES(?,1)")
        .bind(guardId),
    ];
    for (const target of targets) {
      // A concurrent confirmation or stock movement invalidates the entire removal batch.
      statements.push(
        connection
          .prepare(
            `INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT (
    EXISTS(SELECT 1 FROM orders WHERE id=? AND created_at=? AND shopify_order_id IS NULL AND status='À confirmer')
    AND NOT EXISTS(SELECT 1 FROM workflow_orders WHERE order_id=? AND revision<>0)
    AND NOT EXISTS(SELECT 1 FROM finished_units WHERE order_id=? OR origin_order_id=?)
    AND NOT EXISTS(SELECT 1 FROM workflow_events WHERE order_id=?)
   )`,
          )
          .bind(
            guardId,
            target.id,
            target.createdAt,
            target.id,
            target.id,
            target.id,
            target.id,
          ),
      );
      statements.push(
        connection
          .prepare("DELETE FROM workflow_orders WHERE order_id=?")
          .bind(target.id),
      );
      statements.push(
        connection
          .prepare("DELETE FROM orders WHERE id=? AND created_at=?")
          .bind(target.id, target.createdAt),
      );
    }
    statements.push(
      connection.prepare("DELETE FROM workflow_guard WHERE id=?").bind(guardId),
    );
    try {
      await connection.batch(statements);
    } catch {
      return NextResponse.json(
        {
          error:
            "Une commande a été modifiée ou possède des mouvements. Aucune suppression effectuée.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ deleted: targets.map((t) => t.id) });
  } catch {
    return NextResponse.json(
      { error: "Suppression impossible." },
      { status: 400 },
    );
  }
}
