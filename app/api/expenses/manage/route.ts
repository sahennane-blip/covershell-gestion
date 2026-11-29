import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { canDeleteExpense } from "@/lib/expense-permissions";
import { expenseDetails } from "@/lib/expense-details";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  if (
    !canDeleteExpense(
      req.headers,
      (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
    )
  )
    return NextResponse.json(
      {
        error:
          "Modification et suppression réservées à Wael et au propriétaire.",
      },
      { status: 403 },
    );
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  try {
    const input = (await req.json()) as {
      action?: string;
      id: number;
      createdAt: string;
      revision?: number;
      label?: string;
      category?: string;
      amount?: number;
      operationDate?: string;
    };
    const action = input.action || "delete";
    if (
      !Number.isInteger(input.id) ||
      input.id < 1 ||
      typeof input.createdAt !== "string" ||
      !["delete", "update"].includes(action)
    )
      return NextResponse.json({ error: "Charge invalide." }, { status: 400 });
    let changes: ReturnType<typeof expenseDetails> | undefined;
    if (action === "update") {
      if (!Number.isInteger(input.revision) || (input.revision ?? -1) < 0)
        return NextResponse.json(
          { error: "Version de la charge invalide." },
          { status: 400 },
        );
      try {
        changes = expenseDetails(input);
      } catch (e) {
        return NextResponse.json(
          { error: e instanceof Error ? e.message : "Champs invalides." },
          { status: 400 },
        );
      }
    }
    if (!env.DB) throw Error("Base indisponible.");
    const db = env.DB;
    const expense = await db
      .prepare("SELECT * FROM expenses WHERE id=?")
      .bind(input.id)
      .first<any>();
    if (!expense)
      return NextResponse.json(
        { error: "Charge introuvable." },
        { status: 404 },
      );
    if (
      expense.deleted_at ||
      input.createdAt !== expense.created_at ||
      (input.revision !== undefined && input.revision !== expense.revision)
    )
      return NextResponse.json(
        { error: "Charge déjà supprimée ou modifiée. Actualisez." },
        { status: 409 },
      );
    const now = new Date().toISOString(),
      guard = crypto.randomUUID(),
      email =
        req.headers.get("oai-authenticated-user-email")?.trim().toLowerCase() ||
        "Propriétaire";
    const before = {
      label: expense.label,
      category: expense.category,
      amount: expense.amount,
      operationDate: expense.operation_date,
    };
    const mutation = changes
      ? db
          .prepare(
            "UPDATE expenses SET label=?,category=?,amount=?,operation_date=?,revision=revision+1 WHERE id=?",
          )
          .bind(
            changes.label,
            changes.category,
            changes.amount,
            changes.operationDate,
            input.id,
          )
      : db
          .prepare(
            "UPDATE expenses SET deleted_at=?,revision=revision+1 WHERE id=?",
          )
          .bind(now, input.id);
    try {
      await db.batch([
        db
          .prepare("INSERT INTO workflow_guard(id,value) VALUES(?,1)")
          .bind(guard),
        db
          .prepare(
            "INSERT INTO workflow_guard(id,value) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM expenses WHERE id=? AND created_at=? AND deleted_at IS NULL AND revision=? AND label=? AND category=? AND amount=? AND operation_date IS ?)",
          )
          .bind(
            guard,
            input.id,
            input.createdAt,
            expense.revision,
            expense.label,
            expense.category,
            expense.amount,
            expense.operation_date,
          ),
        mutation,
        db
          .prepare(
            "INSERT INTO workflow_events(id,order_id,action,actor,account,detail,created_at) VALUES(?,NULL,?,?,?,?,?)",
          )
          .bind(
            crypto.randomUUID(),
            changes ? "expense_updated" : "expense_deleted",
            email === "tazzitwael@gmail.com" ? "Wael" : "Saad",
            email,
            JSON.stringify({
              expenseId: expense.id,
              ...before,
              createdAt: expense.created_at,
              ...(changes ? { before, after: changes } : {}),
            }),
            now,
          ),
        db.prepare("DELETE FROM workflow_guard WHERE id=?").bind(guard),
      ]);
    } catch {
      return NextResponse.json(
        { error: "Charge modifiée par un collègue. Actualisez." },
        { status: 409 },
      );
    }
    return NextResponse.json({
      ok: true,
      id: input.id,
      revision: expense.revision + 1,
    });
  } catch {
    return NextResponse.json(
      { error: "Enregistrement impossible." },
      { status: 503 },
    );
  }
}
