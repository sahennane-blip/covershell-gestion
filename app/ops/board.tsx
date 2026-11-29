"use client";
import React, { useMemo, useState } from "react";
import { RefreshCw, Search, AlertTriangle, Truck } from "lucide-react";
import { boardStages } from "@/lib/workflow";
import {
  ago,
  buildRows,
  hoursSince,
  itemCount,
  itemsOf,
  missingInfo,
  money,
  outsideCasa,
  ref,
  sourceOf,
  suggestCourier,
  type OpsFlow,
  type Row,
} from "./shared";
import type { Ops } from "./use-ops";

const COLUMNS = [
  ...boardStages,
  { stage: "Retour en cours", label: "Retours", short: "Retours" },
] as const;

/** Hours after which a card is flagged late, per stage. */
export function lateness(row: Row, now = Date.now()) {
  const f = row.flow;
  switch (row.stage) {
    case "À confirmer":
      return hoursSince(row.order.createdAt, now) > 24;
    case "En production":
      return hoursSince(f?.confirmedAt || row.order.createdAt, now) > 48;
    case "À livrer":
      return hoursSince(f?.productionCompletedAt, now) > 24;
    case "Expédiée":
      return hoursSince(f?.shippedAt, now) > (f?.courier === "TAWSSIL" ? 120 : 36);
    case "Espèces à remettre":
      return hoursSince(f?.deliveredAt, now) > (f?.courier === "TAWSSIL" ? 240 : 72);
    case "Retour en cours":
      return hoursSince(f?.returnedAt, now) > 72;
  }
  return false;
}
export const sinceFor = (row: Row) => {
  const f = row.flow;
  return (
    {
      "À confirmer": row.order.createdAt,
      "En production": f?.confirmedAt,
      "À livrer": f?.productionCompletedAt,
      Expédiée: f?.shippedAt,
      "Espèces à remettre": f?.deliveredAt,
      "Retour en cours": f?.returnedAt,
    } as Record<string, string | undefined>
  )[row.stage] || row.order.createdAt;
};

export default function Board({
  ops,
  onOpen,
  onSettle,
  initialStage,
}: {
  ops: Ops;
  onOpen: (orderId: number) => void;
  onSettle: (courier?: string) => void;
  initialStage?: string;
}) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("Tous");
  const [mobileStage, setMobileStage] = useState(initialStage || "À confirmer");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  // eslint-disable-next-line react-hooks/purity -- re-rendered on every 20 s refresh
  const now = Date.now();

  const rows = useMemo(
    () => buildRows(ops.data).filter((r) => r.flow?.simple),
    [ops.data],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (source !== "Tous" && sourceOf(r.order) !== source) return false;
      if (!q) return true;
      const items = itemsOf(r.order, r.flow);
      return [
        ref(r.order),
        r.order.customer,
        r.order.phone,
        r.order.city,
        r.order.deliveryAddress,
        r.flow?.courier,
        r.flow?.tracking,
        ...items.map((i) => i.title + " " + i.model),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rows, query, source]);
  const byStage = (stage: string) =>
    filtered
      .filter((r) => r.stage === stage)
      .sort((a, b) => Date.parse(sinceFor(a)) - Date.parse(sinceFor(b)));

  const flash = (kind: "ok" | "err", text: string) => {
    setMessage({ kind, text });
    window.setTimeout(() => setMessage(null), kind === "ok" ? 3500 : 8000);
  };
  const run = async (
    targets: Row[],
    action: string,
    values: (f: OpsFlow) => Record<string, unknown> = () => ({}),
    done = "Enregistré",
  ) => {
    if (busy || !targets.length) return;
    setBusy(true);
    try {
      const failures = await ops.actMany(
        targets.map((t) => t.flow!) as OpsFlow[],
        action,
        values,
      );
      setSelected(new Set());
      if (failures.length) {
        const names = failures
          .map((f) => {
            const r = rows.find((x) => x.order.id === f.orderId);
            return (r ? ref(r.order) : "#" + f.orderId) + " : " + f.error;
          })
          .join(" · ");
        flash("err", names);
      } else flash("ok", done + (targets.length > 1 ? ` (${targets.length})` : "") + ".");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const selectedRows = filtered.filter((r) => selected.has(r.order.id));
  const selectedStages = [...new Set(selectedRows.map((r) => r.stage))];
  const activeCouriers = ops.data.couriers.filter((c) => c.active);

  const quick = (r: Row) => {
    const items = itemsOf(r.order, r.flow);
    switch (r.stage) {
      case "À confirmer":
        return (
          <button className="quick" disabled={busy} onClick={() => run([r], "simpleConfirm", undefined, "Confirmée")}>
            Confirmer
          </button>
        );
      case "En production":
        return missingInfo(items) ? (
          <button className="quick warn" onClick={() => onOpen(r.order.id)}>
            Préciser modèle
          </button>
        ) : (
          <button
            className="quick"
            disabled={busy}
            onClick={() => run([r], "simpleProduce", () => ({ checked: true }), "Produite")}
          >
            Produite
          </button>
        );
      case "À livrer": {
        const suggested = suggestCourier(r.order, ops.data.couriers);
        return (
          <select
            className="quick-select"
            disabled={busy}
            value=""
            aria-label="Expédier via"
            onChange={(e) =>
              e.target.value &&
              run([r], "simpleShip", () => ({ courier: e.target.value }), "Expédiée via " + e.target.value)
            }
          >
            <option value="">Expédier via…{suggested ? ` (${suggested})` : ""}</option>
            {activeCouriers.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        );
      }
      case "Expédiée":
        return (
          <button
            className="quick"
            disabled={busy}
            onClick={() => run([r], "simpleDeliver", () => ({ result: "delivered" }), "Livrée")}
          >
            Livrée
          </button>
        );
      case "Espèces à remettre":
        return (
          <button className="quick" onClick={() => onSettle(r.flow?.courier)}>
            Encaisser
          </button>
        );
      default:
        return (
          <button className="quick ghosty" onClick={() => onOpen(r.order.id)}>
            Traiter
          </button>
        );
    }
  };

  const visibleColumns = COLUMNS.filter(
    (c) => c.stage !== "Retour en cours" || byStage(c.stage).length,
  );

  return (
    <section className="board-wrap">
      <div className="board-toolbar">
        <label className="search">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher : réf, client, téléphone, design…"
          />
        </label>
        <div className="chips">
          {["Tous", "Shopify", "WhatsApp", "Vente directe"].map((s) => (
            <button
              key={s}
              className={"chip " + (source === s ? "on" : "")}
              onClick={() => setSource(s)}
            >
              {s}
            </button>
          ))}
        </div>
        <button className="ghost sync" onClick={() => void ops.reload()} title="Actualiser">
          <RefreshCw size={15} />
          <span>{ops.updatedAt ? "à jour " + ago(new Date(ops.updatedAt).toISOString()) : "…"}</span>
        </button>
      </div>

      <div className="stage-tabs" role="tablist">
        {visibleColumns.map((c) => {
          const n = byStage(c.stage).length;
          const late = byStage(c.stage).filter((r) => lateness(r, now)).length;
          return (
            <button
              key={c.stage}
              role="tab"
              aria-selected={mobileStage === c.stage}
              className={"stage-tab " + (mobileStage === c.stage ? "on" : "")}
              onClick={() => setMobileStage(c.stage)}
            >
              <span>{c.short}</span>
              <strong>{n}</strong>
              {late > 0 && <i className="late-dot" title={late + " en retard"} />}
            </button>
          );
        })}
      </div>

      {message && (
        <p className={message.kind === "ok" ? "success toast" : "alert toast"} role="status">
          {message.text}
        </p>
      )}

      {selectedRows.length > 0 && (
        <div className="bulkbar">
          <strong>{selectedRows.length} sélectionnée(s)</strong>
          {selectedStages.length === 1 && selectedStages[0] === "À confirmer" && (
            <button className="primary" disabled={busy} onClick={() => run(selectedRows, "simpleConfirm", undefined, "Confirmées")}>
              Confirmer
            </button>
          )}
          {selectedStages.length === 1 && selectedStages[0] === "En production" && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                confirm(
                  `Marquer ${selectedRows.length} commande(s) comme produites, contrôlées et emballées ?`,
                ) && run(selectedRows, "simpleProduce", () => ({ checked: true }), "Produites")
              }
            >
              Produites
            </button>
          )}
          {selectedStages.length === 1 && selectedStages[0] === "À livrer" && (
            <select
              className="quick-select"
              value=""
              disabled={busy}
              onChange={(e) =>
                e.target.value &&
                run(selectedRows, "simpleShip", () => ({ courier: e.target.value }), "Expédiées via " + e.target.value)
              }
            >
              <option value="">Expédier via…</option>
              {activeCouriers.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          )}
          {selectedStages.length === 1 && selectedStages[0] === "Expédiée" && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                confirm(
                  `Marquer ${selectedRows.length} commande(s) livrées avec le montant total encaissé ?`,
                ) && run(selectedRows, "simpleDeliver", () => ({ result: "delivered" }), "Livrées")
              }
            >
              Livrées
            </button>
          )}
          {selectedStages.length > 1 && (
            <span className="muted-inline">Sélectionnez une seule colonne pour agir.</span>
          )}
          <button className="textbutton" onClick={() => setSelected(new Set())}>
            Vider
          </button>
        </div>
      )}

      {ops.error && <p className="alert">{ops.error}</p>}

      <div className="board">
        {visibleColumns.map((c) => {
          const list = byStage(c.stage);
          const all = list.length > 0 && list.every((r) => selected.has(r.order.id));
          return (
            <div
              key={c.stage}
              className={"column " + (mobileStage === c.stage ? "mobile-on" : "")}
            >
              <div className="column-head">
                <label className="column-check" title="Tout sélectionner">
                  <input
                    type="checkbox"
                    checked={all}
                    disabled={!list.length || ["Espèces à remettre", "Retour en cours"].includes(c.stage)}
                    onChange={() => {
                      const next = new Set(selected);
                      for (const r of list) {
                        if (all) next.delete(r.order.id);
                        else next.add(r.order.id);
                      }
                      setSelected(next);
                    }}
                  />
                </label>
                <h3>{c.label}</h3>
                <span className="count">{list.length}</span>
                {c.stage === "Espèces à remettre" && list.length > 0 && (
                  <span className="column-total">
                    {money(
                      list.reduce(
                        (n, r) => n + (r.flow?.cashCollected || 0) - (r.flow?.deliveryFee || 0),
                        0,
                      ),
                    )}
                  </span>
                )}
              </div>
              <div className="cards">
                {list.map((r) => {
                  const items = itemsOf(r.order, r.flow);
                  const late = lateness(r, now);
                  const missing = missingInfo(items);
                  return (
                    <article
                      key={r.order.id}
                      className={
                        "card " +
                        (late ? "late " : "") +
                        (selected.has(r.order.id) ? "picked" : "")
                      }
                    >
                      <div className="card-top">
                        {!["Espèces à remettre", "Retour en cours"].includes(r.stage) && (
                          <input
                            type="checkbox"
                            aria-label={"Sélectionner " + ref(r.order)}
                            checked={selected.has(r.order.id)}
                            onChange={() => toggle(r.order.id)}
                          />
                        )}
                        <button className="card-ref" onClick={() => onOpen(r.order.id)}>
                          {ref(r.order)}
                        </button>
                        <span className={"src src-" + sourceOf(r.order).replace(" ", "-").toLowerCase()}>
                          {sourceOf(r.order) === "Vente directe" ? "VD" : sourceOf(r.order) === "WhatsApp" ? "WA" : "Shop"}
                        </span>
                        <span className={"age " + (late ? "late-text" : "")}>
                          {late && <AlertTriangle size={12} />} {ago(sinceFor(r), now)}
                        </span>
                      </div>
                      <button className="card-body" onClick={() => onOpen(r.order.id)}>
                        <strong>{r.order.customer}</strong>
                        <span className="card-products">
                          {items
                            .map((i) => `${i.quantity}× ${i.title} · ${i.model}`)
                            .join(" / ")}
                        </span>
                        <span className="card-meta">
                          {money(r.order.amount)}
                          {r.order.city ? " · " + r.order.city : ""}
                          {itemCount(items) > 1 ? ` · ${itemCount(items)} pochettes` : ""}
                        </span>
                        <span className="card-tags">
                          {missing && <em className="tag warn">Modèle à préciser</em>}
                          {r.stage === "À confirmer" &&
                            (r.flow?.waSentAt ? (
                              <em className="tag green">WhatsApp envoyé</em>
                            ) : (
                              <em className="tag">Message à envoyer</em>
                            ))}
                          {!!r.flow?.attempts && r.stage === "À confirmer" && (
                            <em className="tag">Sans réponse ×{r.flow.attempts}</em>
                          )}
                          {r.stage === "À livrer" && outsideCasa(r.order) && (
                            <em className="tag blue">Hors Casa</em>
                          )}
                          {r.flow?.courier && ["Expédiée", "Espèces à remettre", "Retour en cours"].includes(r.stage) && (
                            <em className="tag">
                              <Truck size={11} /> {r.flow.courier}
                            </em>
                          )}
                          {r.stage === "Expédiée" && !!r.flow?.attempts && (
                            <em className="tag warn">Tentatives ×{r.flow.attempts}</em>
                          )}
                        </span>
                      </button>
                      <div className="card-actions">{quick(r)}</div>
                    </article>
                  );
                })}
                {!list.length && <p className="column-empty">Rien ici.</p>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
