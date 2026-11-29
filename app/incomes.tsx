"use client";
import React, { useCallback, useEffect, useState } from "react";
import { INCOME_CATEGORIES, today, type Income } from "@/lib/incomes";

const money = (n: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(n) + " DH";
const day = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Other money coming in (machine sale, contribution…). Future dates = planned. */
export default function Incomes({
  canManage,
  received,
  planned,
  onChanged,
}: {
  canManage: boolean;
  received: number;
  planned: number;
  onChanged: () => Promise<void> | void;
}) {
  const [list, setList] = useState<Income[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Income | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/incomes", { cache: "no-store" });
    if (r.ok) setList(((await r.json()) as { incomes: Income[] }).incomes);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const send = async (body: Record<string, unknown>, done: string) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/incomes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw Error(j.error || "Enregistrement impossible.");
      await load();
      await onChanged();
      setNotice(done);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = Object.fromEntries(new FormData(form));
    const ok = editing
      ? await send({ ...v, action: "update", id: editing.id, revision: editing.revision }, "Rentrée modifiée.")
      : await send({ ...v, action: "create" }, "Rentrée ajoutée.");
    if (ok) {
      setEditing(null);
      form.reset();
    }
  };

  const now = today();
  return (
    <section className="panel incomes">
      <h2>Rentrées d’argent (hors commandes)</h2>
      <p className="muted">
        Vente de matériel, apport, remboursement… Une rentrée datée d’aujourd’hui ou
        avant s’ajoute au solde indicatif. Une date future = rentrée prévue, comptée
        automatiquement le jour venu.
      </p>
      <div className="financegrid">
        <div className="kpi">
          <span>Reçues</span>
          <strong>{money(received)}</strong>
        </div>
        <div className="kpi">
          <span>Prévues</span>
          <strong>{money(planned)}</strong>
        </div>
      </div>

      <form className="stack" key={editing ? "e" + editing.id + ":" + editing.revision : "new"} onSubmit={submit}>
        <h3>{editing ? "Modifier la rentrée" : "Ajouter une rentrée"}</h3>
        <div className="grid2">
          <label>
            Date
            <input name="operationDate" type="date" required defaultValue={editing?.operationDate || now} />
          </label>
          <label>
            Montant (DH)
            <input name="amount" type="number" min="0.01" step="0.01" required defaultValue={editing?.amount ?? ""} />
          </label>
          <label>
            Libellé
            <input
              name="label"
              required
              maxLength={160}
              placeholder="Ex. Vente machine RockSpace"
              defaultValue={editing?.label || ""}
            />
          </label>
          <label>
            Catégorie
            <input
              name="category"
              list="income-categories"
              required
              maxLength={60}
              placeholder="Choisir ou écrire"
              defaultValue={editing?.category || ""}
            />
            <datalist id="income-categories">
              {INCOME_CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        </div>
        {error && <p className="alert" role="alert">{error}</p>}
        {notice && <p className="success" role="status">{notice}</p>}
        <div className="button-row">
          <button className="primary" disabled={busy}>
            {busy ? "Enregistrement…" : editing ? "Enregistrer les modifications" : "Ajouter la rentrée"}
          </button>
          {editing && (
            <button type="button" className="ghost" onClick={() => setEditing(null)}>
              Annuler
            </button>
          )}
        </div>
      </form>

      <div>
        {list.map((i) => (
          <div className="row" key={i.id}>
            <span>
              {i.label}
              <small>
                {i.category} · {day(i.operationDate)}
                {i.operationDate > now ? " · prévue" : " · reçue"}
                {i.createdBy ? " · ajoutée par " + i.createdBy : ""}
              </small>
            </span>
            <span className="expense-actions">
              <strong>{money(i.amount)}</strong>
              {canManage && (
                <>
                  <button className="textbutton" disabled={busy} onClick={() => setEditing(i)}>
                    Modifier
                  </button>
                  <button
                    className="textbutton delete-button"
                    disabled={busy}
                    onClick={() =>
                      confirm("Supprimer la rentrée « " + i.label + " » de " + money(i.amount) + " ?") &&
                      void send({ action: "delete", id: i.id, revision: i.revision }, "Rentrée supprimée.")
                    }
                  >
                    Supprimer
                  </button>
                </>
              )}
            </span>
          </div>
        ))}
        {!list.length && <p className="muted">Aucune rentrée enregistrée.</p>}
      </div>
    </section>
  );
}
