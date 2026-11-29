import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const ownerId = (env as unknown as Record<string, string>)
      .COVERSHELL_OWNER_USER_ID,
    email = req.headers
      .get("oai-authenticated-user-email")
      ?.trim()
      .toLowerCase();
  if (!(
    (ownerId && req.headers.get("oai-authenticated-user-id") === ownerId) ||
    email === "sahennane@gmail.com"
  ))
    return NextResponse.json(
      { error: "Suppression réservée au propriétaire." },
      { status: 403 },
    );
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  try {
    const input = (await req.json()) as {
      action: string;
      id: number;
      createdAt?: string;
      deletedAt?: string;
    };
    if (
      !Number.isInteger(input.id) ||
      input.id < 1 ||
      !["delete", "restore"].includes(input.action)
    )
      throw Error("Action invalide.");
    if (!env.DB) throw Error("Base indisponible.");
    const db = env.DB;
    const order = await db
      .prepare("SELECT * FROM orders WHERE id=?")
      .bind(input.id)
      .first<any>();
    if (!order)
      return NextResponse.json(
        { error: "Commande introuvable." },
        { status: 404 },
      );
    const flow = await db
      .prepare("SELECT revision FROM workflow_orders WHERE order_id=?")
      .bind(input.id)
      .first<{ revision: number }>();
    const now = new Date().toISOString(),
      guard = crypto.randomUUID(),
      statements = [
        db
          .prepare("INSERT INTO workflow_guard(id,value) VALUES(?,1)")
          .bind(guard),
      ];
    if (input.action === "delete") {
      if (order.deleted_at)
        return NextResponse.json(
          { error: "Commande déjà supprimée." },
          { status: 409 },
        );
      if (input.createdAt !== order.created_at)
        throw Error("La fiche a changé. Actualisez.");
      statements.push(
        db
          .prepare(
            "INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM orders WHERE id=? AND deleted_at IS NULL AND created_at=?)",
          )
          .bind(guard, input.id, input.createdAt),
      );
      statements.push(
        db
          .prepare("UPDATE orders SET deleted_at=? WHERE id=?")
          .bind(now, input.id),
      );
    } else {
      if (!order.deleted_at || input.deletedAt !== order.deleted_at)
        return NextResponse.json(
          { error: "Cette suppression ne peut plus être annulée." },
          { status: 409 },
        );
      statements.push(
        db
          .prepare(
            "INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM orders WHERE id=? AND deleted_at=?)",
          )
          .bind(guard, input.id, input.deletedAt),
      );
      statements.push(
        db
          .prepare("UPDATE orders SET deleted_at=NULL WHERE id=?")
          .bind(input.id),
      );
    }
    statements.push(
      db
        .prepare(
          "INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE COALESCE((SELECT revision FROM workflow_orders WHERE order_id=?),-1)<>?",
        )
        .bind(guard, input.id, flow?.revision ?? -1),
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          input.id,
          input.action === "delete" ? "order_deleted" : "order_restored",
          "Saad",
          email || "Propriétaire",
          JSON.stringify({
            manualReference: order.manual_reference,
            shopifyOrderName: order.shopify_order_name,
          }),
          now,
        ),
    );
    statements.push(
      db.prepare("DELETE FROM workflow_guard WHERE id=?").bind(guard),
    );
    try {
      await db.batch(statements);
    } catch {
      return NextResponse.json(
        {
          error: "Commande modifiée par un collègue. Actualisez et réessayez.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({
      ok: true,
      id: input.id,
      deletedAt: input.action === "delete" ? now : null,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Action impossible." },
      { status: 400 },
    );
  }
}
