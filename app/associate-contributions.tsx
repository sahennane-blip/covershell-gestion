"use client";
import React, { useEffect, useState } from "react";
import { associateTotals } from "@/lib/associate-totals";
import { todayInCasablanca } from "@/lib/expense-details";
import {
  associateNames,
  type AssociateContribution,
} from "@/lib/associate-contributions";
const money = (n: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(n) +
  " DH";
const date = (value: string) =>
  new Date(value + "T12:00:00").toLocaleDateString("fr-MA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
export default function AssociateContributions() {
  const [entries, setEntries] = useState<AssociateContribution[]>([]),
    [canManage, setCanManage] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [adding, setAdding] = useState(false),
    [editing, setEditing] = useState<AssociateContribution | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const load = async () => {
    const r = await fetch("/api/associate-contributions", {
      cache: "no-store",
    });
    const data = (await r.json()) as {
      entries: AssociateContribution[];
      canManage: boolean;
      error?: string;
    };
    if (!r.ok) throw Error(data.error || "Chargement impossible.");
    setEntries(data.entries);
    setCanManage(data.canManage);
  };
  useEffect(() => {
    void load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  const mutate = async (payload: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/associate-contributions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await r.json()) as { error?: string };
      if (!r.ok) throw Error(result.error || "Enregistrement impossible.");
      setAdding(false);
      setEditing(null);
      setNotice(
        payload.action === "delete" ? "Apport supprimé." : "Apport enregistré.",
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void mutate({
      ...fields,
      action: editing ? "update" : "create",
      ...(editing
        ? {
            id: editing.id,
            createdAt: editing.createdAt,
            revision: editing.revision,
          }
        : {}),
    });
  };
  const totals = associateTotals(entries, associateNames);
  const incomplete = entries.some(
    (entry) =>
      !associateNames.includes(entry.label) ||
      !["debit", "credit"].includes(entry.direction || ""),
  );
  return (
    <>
      <div
        className="financegrid associate-totals"
        aria-label="Apport net par associé"
      >
        {totals.map((total) => (
          <div className="kpi" key={total.name}>
            <span>{total.name}</span>
            <strong>
              {loading || (error && !entries.length) ? "—" : money(total.net)}
            </strong>
            <small>Apport net · Crédits − Débits</small>
            {!loading && !(error && !entries.length) && (
              <small>
                Crédits : {money(total.credit)} · Débits : {money(total.debit)}
              </small>
            )}
          </div>
        ))}
      </div>
      <section className="panel associate-contributions">
        <div className="sectionhead">
          <h2>Apports des associés</h2>
          {canManage && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                setAdding(true);
                setEditing(null);
                setError("");
                setNotice("");
              }}
            >
              Ajouter un apport
            </button>
          )}
        </div>
        <p className="muted">
          Suivi indépendant des apports personnels : aucun impact sur le solde
          indicatif, les charges, les revenus ou les encaissements.
        </p>
        {incomplete && (
          <p className="muted">
            Les opérations sans associé valide ou sans choix Débit/Crédit ne
            sont pas comptées dans ces trois totaux. Complétez-les avec «
            Modifier ».
          </p>
        )}
        {error && (
          <div className="alert" role="alert">
            {error}{" "}
            <button
              className="textbutton"
              disabled={busy}
              onClick={() => {
                setError("");
                void load().catch((e) => setError(e.message));
              }}
            >
              Actualiser la liste
            </button>
          </div>
        )}
        {notice && (
          <div className="success" role="status">
            {notice}
          </div>
        )}
        {canManage && (adding || editing) && (
          <form
            key={editing ? editing.id + ":" + editing.revision : "new"}
            onSubmit={submit}
          >
            <h3>{editing ? "Modifier l’apport" : "Nouvel apport"}</h3>
            <fieldset disabled={busy} className="contribution-fields entrygrid">
              <label>
                Nom de l’opération
                <select
                  name="label"
                  required
                  defaultValue={
                    editing && associateNames.includes(editing.label)
                      ? editing.label
                      : ""
                  }
                >
                  <option value="">Choisir un associé</option>
                  {associateNames.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
              <label>
                Date de l’opération
                <input
                  name="operationDate"
                  type="date"
                  required
                  defaultValue={editing?.operationDate || todayInCasablanca()}
                />
              </label>
              <label>
                Catégorie
                <input
                  name="category"
                  required
                  maxLength={80}
                  defaultValue={editing?.category || ""}
                  placeholder="Libellé libre de la catégorie"
                />
              </label>
              <label>
                Sens de l’opération
                <select
                  name="direction"
                  required
                  defaultValue={editing?.direction || ""}
                >
                  <option value="">Choisir</option>
                  <option value="debit">Débit</option>
                  <option value="credit">Crédit</option>
                </select>
              </label>
              <label>
                Montant (DH)
                <input
                  name="amount"
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  defaultValue={editing?.amount}
                />
              </label>
              <div className="contribution-form-actions">
                <button className="primary" type="submit">
                  {busy ? "Enregistrement…" : "Enregistrer"}
                </button>
                <button
                  className="textbutton"
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setEditing(null);
                  }}
                >
                  Annuler
                </button>
              </div>
            </fieldset>
          </form>
        )}
        {loading ? (
          <p className="muted">Chargement des apports…</p>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Opération</th>
                  <th>Date de l’opération</th>
                  <th>Catégorie</th>
                  <th>Débit / Crédit</th>
                  <th>Montant</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.label}</td>
                    <td>{date(entry.operationDate)}</td>
                    <td>{entry.category}</td>
                    <td>
                      {entry.direction === "debit"
                        ? "Débit"
                        : entry.direction === "credit"
                          ? "Crédit"
                          : "À préciser"}
                    </td>
                    <td>{money(entry.amount)}</td>
                    {canManage && (
                      <td>
                        <div className="expense-actions">
                          <button
                            className="textbutton"
                            disabled={busy}
                            onClick={() => {
                              setEditing(entry);
                              setAdding(false);
                              setError("");
                              setNotice("");
                            }}
                          >
                            Modifier
                          </button>
                          <button
                            className="textbutton delete-button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                confirm(
                                  "Supprimer l’apport « " +
                                    entry.label +
                                    " » ?",
                                )
                              )
                                void mutate({
                                  action: "delete",
                                  id: entry.id,
                                  createdAt: entry.createdAt,
                                  revision: entry.revision,
                                });
                            }}
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!entries.length && (
              <p className="empty">Aucun apport enregistré.</p>
            )}
          </div>
        )}
      </section>
    </>
  );
}
