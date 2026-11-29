import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { canDeleteExpense as canManageContributions } from "@/lib/expense-permissions";
import { contributionDetails as operationDetails } from "@/lib/associate-contributions";
export const dynamic = "force-dynamic";
const allowed = (req: NextRequest) =>
  canManageContributions(
    req.headers,
    (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
  );
export async function GET(req: NextRequest) {
  try {
    if (!env.DB) throw Error("Base indisponible.");
    const result = await env.DB.prepare(
      "SELECT id,label,operation_date,category,amount,direction,revision,created_at FROM associate_contributions WHERE deleted_at IS NULL ORDER BY operation_date DESC,created_at DESC,id",
    ).all<any>();
    return NextResponse.json({
      canManage: allowed(req),
      entries: result.results.map((row) => ({
        id: row.id,
        label: row.label,
        operationDate: row.operation_date,
        category: row.category,
        amount: row.amount,
        direction: row.direction,
        revision: row.revision,
        createdAt: row.created_at,
      })),
    });
  } catch {
    return NextResponse.json(
      { error: "Impossible de charger les apports." },
      { status: 503 },
    );
  }
}
export async function POST(req: NextRequest) {
  if (!allowed(req))
    return NextResponse.json(
      { error: "Gestion des apports réservée à Wael et au propriétaire." },
      { status: 403 },
    );
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  let input: Record<string, unknown>;
  try {
    input = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Données invalides." }, { status: 400 });
  }
  if (!input || !["create", "update", "delete"].includes(String(input.action)))
    return NextResponse.json({ error: "Action invalide." }, { status: 400 });
  const action = String(input.action);
  let details: ReturnType<typeof operationDetails> | undefined;
  if (action !== "delete") {
    try {
      details = operationDetails(input);
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Champs invalides." },
        { status: 400 },
      );
    }
  }
  try {
    if (!env.DB) throw Error("Base indisponible.");
    const db = env.DB,
      now = new Date().toISOString(),
      account =
        req.headers.get("oai-authenticated-user-email")?.trim().toLowerCase() ||
        "Propriétaire";
    if (action === "create" && details) {
      const id = crypto.randomUUID();
      await db.batch([
        db
          .prepare(
            "INSERT INTO associate_contributions(id,label,operation_date,category,amount,direction,revision,created_at) VALUES(?,?,?,?,?,?,0,?)",
          )
          .bind(
            id,
            details.label,
            details.operationDate,
            details.category,
            details.amount,
            details.direction,
            now,
          ),
        db
          .prepare(
            "INSERT INTO associate_contribution_events(id,contribution_id,action,account,detail,created_at) VALUES(?,?,?,?,?,?)",
          )
          .bind(
            crypto.randomUUID(),
            id,
            "created",
            account,
            JSON.stringify({ after: details }),
            now,
          ),
      ]);
      return NextResponse.json({ ok: true, id, revision: 0 });
    }
    const id = String(input.id || "");
    if (
      !id ||
      id.length > 80 ||
      typeof input.createdAt !== "string" ||
      !Number.isInteger(input.revision) ||
      Number(input.revision) < 0
    )
      return NextResponse.json({ error: "Apport invalide." }, { status: 400 });
    const record = await db
      .prepare("SELECT * FROM associate_contributions WHERE id=?")
      .bind(id)
      .first<any>();
    if (!record)
      return NextResponse.json(
        { error: "Apport introuvable." },
        { status: 404 },
      );
    if (
      record.deleted_at ||
      record.created_at !== input.createdAt ||
      record.revision !== input.revision
    )
      return NextResponse.json(
        { error: "Apport déjà modifié ou supprimé. Actualisez la liste." },
        { status: 409 },
      );
    const before = {
      label: record.label,
      operationDate: record.operation_date,
      category: record.category,
      amount: record.amount,
      direction: record.direction,
    };
    const mutation =
      action === "update" && details
        ? db
            .prepare(
              "UPDATE associate_contributions SET label=?,operation_date=?,category=?,amount=?,direction=?,revision=revision+1 WHERE id=? AND revision=? AND created_at=? AND deleted_at IS NULL",
            )
            .bind(
              details.label,
              details.operationDate,
              details.category,
              details.amount,
              details.direction,
              id,
              input.revision,
              input.createdAt,
            )
        : db
            .prepare(
              "UPDATE associate_contributions SET deleted_at=?,revision=revision+1 WHERE id=? AND revision=? AND created_at=? AND deleted_at IS NULL",
            )
            .bind(now, id, input.revision, input.createdAt);
    const results = await db.batch([
      mutation,
      db
        .prepare(
          "INSERT INTO associate_contribution_events(id,contribution_id,action,account,detail,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1",
        )
        .bind(
          crypto.randomUUID(),
          id,
          action === "update" ? "updated" : "deleted",
          account,
          JSON.stringify({ before, ...(details ? { after: details } : {}) }),
          now,
        ),
    ]);
    if (results[0].meta.changes !== 1)
      return NextResponse.json(
        { error: "Apport modifié par un collègue. Actualisez la liste." },
        { status: 409 },
      );
    return NextResponse.json({ ok: true, id, revision: record.revision + 1 });
  } catch (e) {
    console.error("Contribution operation failed", e);
    return NextResponse.json(
      { error: "Enregistrement de l’apport impossible." },
      { status: 503 },
    );
  }
}
