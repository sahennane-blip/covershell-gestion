import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { canDeleteExpense } from "@/lib/expense-permissions";
import { operatorFor } from "@/lib/identity";
import { incomeDetails } from "@/lib/incomes";
export const dynamic = "force-dynamic";

const row = (r: any) => ({
  id: r.id,
  operationDate: r.operation_date,
  label: r.label,
  category: r.category,
  amount: r.amount,
  createdAt: r.created_at,
  createdBy: r.created_by,
  revision: r.revision,
});

export async function GET() {
  const { results } = await env
    .DB!.prepare("SELECT * FROM incomes WHERE deleted_at IS NULL ORDER BY operation_date DESC, id DESC")
    .all();
  return NextResponse.json({ incomes: results.map(row) });
}

/** action: create (whole team) · update / delete (Saad & Wael), optimistic revision. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  const email = req.headers.get("oai-authenticated-user-email");
  const who = operatorFor(email) || email || "Équipe";
  try {
    const d = (await req.json()) as Record<string, any>;
    const db = env.DB!;
    const now = new Date().toISOString();
    if (d.action === "create") {
      const v = incomeDetails(d);
      await db
        .prepare(
          "INSERT INTO incomes(operation_date,label,category,amount,created_at,created_by) VALUES(?,?,?,?,?,?)",
        )
        .bind(v.operationDate, v.label, v.category, v.amount, now, String(who))
        .run();
      return NextResponse.json({ ok: true });
    }
    if (!["update", "delete"].includes(d.action))
      return NextResponse.json({ error: "Action invalide." }, { status: 400 });
    if (
      !canDeleteExpense(
        req.headers,
        (env as unknown as Record<string, string>).COVERSHELL_OWNER_USER_ID,
      )
    )
      return NextResponse.json(
        { error: "Modification et suppression réservées à Saad et Wael." },
        { status: 403 },
      );
    const id = Number(d.id),
      revision = Number(d.revision);
    if (!Number.isInteger(id) || !Number.isInteger(revision))
      return NextResponse.json({ error: "Rentrée invalide." }, { status: 400 });
    let res;
    if (d.action === "delete") {
      res = await db
        .prepare("UPDATE incomes SET deleted_at=?,revision=revision+1 WHERE id=? AND revision=? AND deleted_at IS NULL")
        .bind(now, id, revision)
        .run();
    } else {
      const v = incomeDetails(d);
      res = await db
        .prepare(
          "UPDATE incomes SET operation_date=?,label=?,category=?,amount=?,revision=revision+1 WHERE id=? AND revision=? AND deleted_at IS NULL",
        )
        .bind(v.operationDate, v.label, v.category, v.amount, id, revision)
        .run();
    }
    if (!res.meta.changes)
      return NextResponse.json(
        { error: "Rentrée déjà modifiée ou supprimée. Actualisez." },
        { status: 409 },
      );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Enregistrement impossible." },
      { status: 400 },
    );
  }
}
