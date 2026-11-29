"use client";
import React, { useEffect, useState } from "react";
import { simpleStages, couriers, type Flow } from "@/lib/workflow";
import { orderReference } from "@/lib/order-details";
type W = Flow & { orderId: number; revision: number };
const money = (n: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(n) +
  " DH";
export default function SimpleWorkflowPanel({
  tab,
  orders,
  onChanged,
  onNavigate,
}: {
  tab: string;
  orders: any[];
  onChanged: () => Promise<void>;
  onNavigate: (tab: string) => void;
}) {
  const [flows, setFlows] = useState<W[]>([]),
    [operator, setOperator] = useState(""),
    [selected, setSelected] = useState<number | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const load = async () => {
    const r = await fetch("/api/workflow", { cache: "no-store" });
    const d = (await r.json()) as {
      flows: W[];
      operator: string;
      error?: string;
    };
    if (!r.ok) throw Error(d.error || "Chargement impossible.");
    setFlows(d.flows);
    setOperator(d.operator || "");
    return d.flows;
  };
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, [orders]);
  const stage = simpleStages.find((s) => s.tab === tab),
    active = flows.filter((f) => f.simple && f.stage === stage?.stage),
    legacy = orders.filter((o) => o.trackingVersion !== 2),
    f = flows.find(
      (f) => f.orderId === selected && f.simple && f.stage === stage?.stage,
    ),
    order = orders.find((o) => o.id === selected);
  const act = async (
    action: string,
    values: Record<string, unknown>,
    flow: W,
  ) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          orderId: flow.orderId,
          revision: flow.revision,
          ...values,
        }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw Error(d.error || "Action impossible.");
      await onChanged();
      const next = await load(),
        updated = next.find((w) => w.orderId === flow.orderId),
        destination = simpleStages.find((s) => s.stage === updated?.stage);
      if (destination) onNavigate(destination.tab);
      else setSelected(null);
      setNotice("Action enregistrée.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
    } finally {
      setBusy(false);
    }
  };
  const submit =
    (action: string, flow: W) => (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.currentTarget));
      void act(action, values, flow);
    };
  return (
    <section className="workflow-area">
      <div className="simple-stages">
        {simpleStages.map((s) => (
          <button
            key={s.tab}
            className={"queue-tab " + (tab === s.tab ? "selected" : "")}
            onClick={() => {
              setSelected(null);
              onNavigate(s.tab);
            }}
          >
            <span>{s.label}</span>
            <strong>
              {flows.filter((f) => f.simple && f.stage === s.stage).length}
            </strong>
          </button>
        ))}
      </div>
      <p className="muted">
        {operator
          ? "Compte responsable : " + operator
          : "Suivi accessible à Saad, Ayman et Wael."}
      </p>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="success" role="status">
          {notice}
        </p>
      )}
      <div className="flow-cards">
        {active.map((w) => {
          const o = orders.find((o) => o.id === w.orderId);
          return (
            o && (
              <button
                key={w.orderId}
                className={
                  "panel flow-summary " +
                  (selected === w.orderId ? "chosen" : "")
                }
                onClick={() => setSelected(w.orderId)}
              >
                <strong>
                  {orderReference(o)} · {o.customer}
                </strong>
                <span className="badge">{stage?.label}</span>
                <span>
                  {w.lines.map((l) => l.quantity + " × " + l.title).join(" / ")}
                </span>
                <small>
                  {w.channel}
                  {w.courier ? " · " + w.courier : ""}
                </small>
              </button>
            )
          );
        })}
      </div>
      {!active.length && (
        <p className="empty">Aucune commande à cette étape.</p>
      )}
      {f && order && (
        <section
          className="panel flow-detail"
          key={f.orderId + ":" + f.revision}
        >
          <div className="sectionhead">
            <h2>
              {orderReference(order)} · {stage?.label}
            </h2>
            <button className="textbutton" onClick={() => setSelected(null)}>
              Fermer
            </button>
          </div>
          <p>
            {order.customer} · {order.deliveryAddress}
          </p>
          {order.phone && (
            <p>
              <a href={"tel:" + order.phone.replace(/[^+\d]/g, "")}>
                {order.phone}
              </a>
            </p>
          )}
          {order.comment && <p>{order.comment}</p>}
          <p>Montant de la commande : {money(order.amount)}</p>
          {f.lines.map((l, i) => (
            <p key={i}>
              {l.quantity} × {l.title} · {l.model} · {l.type}
            </p>
          ))}
          {operator && (
            <>
              {["À confirmer", "En production"].includes(f.stage) && (
                <details
                  open={f.lines.some(
                    (l) =>
                      l.model === "À préciser" ||
                      !["2D", "3D"].includes(l.type),
                  )}
                >
                  <summary>Modèle et type des produits</summary>
                  <form
                    className="entrygrid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void act(
                        "simpleMap",
                        {
                          lines: f.lines.map((l, i) => ({
                            model: v["model" + i],
                            type: v["type" + i],
                          })),
                        },
                        f,
                      );
                    }}
                  >
                    {f.lines.map((l, i) => (
                      <React.Fragment key={i}>
                        <label>
                          Modèle exact
                          <input
                            name={"model" + i}
                            required
                            defaultValue={
                              l.model === "À préciser" ? "" : l.model
                            }
                          />
                        </label>
                        <label>
                          Type
                          <select
                            name={"type" + i}
                            required
                            defaultValue={
                              ["2D", "3D"].includes(l.type) ? l.type : ""
                            }
                          >
                            <option value="">Choisir</option>
                            <option>2D</option>
                            <option>3D</option>
                          </select>
                        </label>
                      </React.Fragment>
                    ))}
                    <button disabled={busy} className="primary">
                      Enregistrer les produits
                    </button>
                  </form>
                </details>
              )}
              {f.stage === "À confirmer" && (
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() => void act("simpleConfirm", {}, f)}
                >
                  Client confirmé, passer en production
                </button>
              )}
              {f.stage === "En production" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act("simpleProduce", { checked: true }, f);
                  }}
                >
                  <p className="muted">
                    Le stock fini compatible sera utilisé en priorité. Les
                    pochettes vierges et les consommables configurés sont
                    décomptés à cette validation.
                  </p>
                  <label className="check-label">
                    <input type="checkbox" required />
                    Tous les produits sont conformes et préparés pour la
                    livraison.
                  </label>
                  <button disabled={busy} className="primary">
                    Produite, prête à livrer
                  </button>
                </form>
              )}
              {f.stage === "À livrer" && (
                <form
                  className="entrygrid"
                  onSubmit={submit("simpleDeliver", f)}
                >
                  <label>
                    Livreur
                    <select
                      name="courier"
                      required
                      defaultValue={f.courier || ""}
                    >
                      <option value="">Choisir</option>
                      {couriers.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Résultat
                    <select name="result">
                      <option value="delivered">Livrée et acceptée</option>
                      <option value="notDelivered">
                        Non livrée, à reprogrammer
                      </option>
                    </select>
                  </label>
                  <label>
                    Montant encaissé (DH)
                    <input
                      name="cash"
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={order.amount}
                    />
                  </label>
                  <label>
                    Motif si non livrée ou écart de paiement
                    <input name="reason" maxLength={500} />
                  </label>
                  <button disabled={busy} className="primary">
                    Valider la livraison
                  </button>
                </form>
              )}
              {f.stage === "Espèces à remettre" && (
                <form className="entrygrid" onSubmit={submit("cash", f)}>
                  <p>
                    {f.courier} doit remettre {money(f.cashCollected || 0)}.
                  </p>
                  <label>
                    Montant réellement remis (DH)
                    <input
                      name="cash"
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={f.cashCollected}
                      required
                    />
                  </label>
                  <label>
                    Motif d’un éventuel écart
                    <input name="reason" maxLength={500} />
                  </label>
                  <label className="check-label">
                    <input type="checkbox" required />
                    Les espèces ont été reçues.
                  </label>
                  <button disabled={busy} className="primary">
                    Remise reçue, clôturer
                  </button>
                </form>
              )}
            </>
          )}
          {f.stage === "Clôturée" && (
            <p>
              Commande clôturée · Montant remis : {money(f.cashReceived || 0)}
            </p>
          )}
          {f.reason && <p>Dernier motif : {f.reason}</p>}
        </section>
      )}
      {tab === "Commandes" && legacy.length > 0 && (
        <details className="panel">
          <summary>Anciennes commandes · états et montants conservés</summary>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Commande</th>
                  <th>Client</th>
                  <th>État conservé</th>
                  <th>Montant</th>
                </tr>
              </thead>
              <tbody>
                {legacy.map((o) => (
                  <tr key={o.id}>
                    <td>{orderReference(o)}</td>
                    <td>{o.customer}</td>
                    <td>
                      {flows.find((f) => f.orderId === o.id)?.stage || o.status}
                    </td>
                    <td>{money(o.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
