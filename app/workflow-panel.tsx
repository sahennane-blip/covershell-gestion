"use client";
import React, { useEffect, useState } from "react";
import FinishedStockForm from "./finished-stock-form";
import { type FinanceSummary } from "@/lib/finance";
import { orderReference } from "@/lib/order-details";
import {
  productionBucket,
  packagingBucket,
  workflowWindow,
  couriers,
  compatible,
  matchesBlank,
  type Flow,
} from "@/lib/workflow";
type W = Flow & { orderId: number; revision: number };
const money = (n: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(n) +
  " DH";
const number = orderReference;
const recipeLabels = [
  "Carton standard",
  "Sachet bulle",
  "Thank You Card",
  "Sticker",
  "Sachet e-commerce (commandes multiples)",
];
export default function WorkflowPanel({
  tab,
  orders,
  inventory,
  onChanged,
  onNavigate,
  finance,
}: {
  finance: FinanceSummary;
  tab: string;
  orders: any[];
  inventory: any[];
  onChanged: () => Promise<void>;
  onNavigate: (tab: string) => void;
}) {
  const [data, setData] = useState<any>({
      flows: [],
      artworks: [],
      units: [],
      events: [],
      settings: {},
    }),
    [selected, setSelected] = useState<number | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [actor, setActor] = useState("Saad"),
    [productionView, setProductionView] = useState("pending"),
    [packagingView, setPackagingView] = useState("pending");
  const load = async () => {
    const r = await fetch("/api/workflow", { cache: "no-store" });
    if (!r.ok) throw Error("Impossible de charger le workflow.");
    const next = (await r.json()) as {
      operator?: string;
      flows: W[];
      artworks: any[];
      units: any[];
      events: any[];
      settings: Record<string, any>;
    };
    setData(next);
    if (next.operator) setActor(next.operator);
    return next;
  };
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [orders]);
  const act = async (action: string, values: any = {}, f?: W) => {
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
          actor,
          ...(f ? { orderId: f.orderId, revision: f.revision } : {}),
          ...values,
        }),
      });
      const body = (await r.json()) as any;
      if (!r.ok) throw Error(body.error);
      await onChanged();
      const next = await load();
      const updated = f
        ? next.flows.find((w: W) => w.orderId === f.orderId)
        : null;
      if (updated) {
        const destination = workflowWindow(updated.stage);
        if (!destination) {
          setSelected(null);
          setNotice("Étape terminée. Commande conservée dans l’historique.");
        } else {
          if (destination === "Production")
            setProductionView(productionBucket(updated) || "pending");
          if (destination === "Emballage")
            setPackagingView(packagingBucket(updated) || "pending");
          if (destination !== tab) onNavigate(destination);
          setNotice("Action enregistrée · " + updated.stage + ".");
        }
      } else setNotice("Action enregistrée.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  };
  const submit =
    (action: string, f?: W, transform?: (v: any) => any) =>
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.currentTarget));
      void act(action, transform ? transform(v) : v, f);
    };
  const flows: W[] = data.flows,
    units: any[] = data.units,
    artworks: any[] = data.artworks;
  const hiddenReasonReferences: string[] = Array.isArray(
    data.settings.dashboard_hidden_reason_references,
  )
    ? data.settings.dashboard_hidden_reason_references
    : [];
  const reasonFlows = flows.filter(
    (w) =>
      w.reason &&
      !hiddenReasonReferences.includes(
        number(orders.find((o) => o.id === w.orderId) || { id: w.orderId }),
      ),
  );
  const delivered = flows.filter((f) => f.deliveredAt),
    confirmed = flows.filter((f) => f.confirmedAt),
    received = finance.cashReceived;
  const eligible = (f: W) =>
    tab === "Production"
      ? productionBucket(f) === productionView
      : tab === "Emballage"
        ? packagingBucket(f) === packagingView
        : workflowWindow(f.stage) === tab;
  const queueOptions =
    tab === "Production"
      ? [
          ["pending", "À produire"],
          ["working", "En production"],
          ["done", "Produites"],
        ]
      : tab === "Emballage"
        ? [
            ["pending", "À emballer"],
            ["working", "En emballage"],
            ["done", "Emballées · prêtes à livrer"],
          ]
        : [];
  const queueCount = (key: string) => {
    const matched = flows.filter(
      (w) =>
        (tab === "Production" ? productionBucket(w) : packagingBucket(w)) ===
        key,
    );
    return tab === "Production"
      ? matched.reduce(
          (n, w) => n + w.lines.reduce((sum, l) => sum + l.make, 0),
          0,
        )
      : matched.length;
  };
  const f = flows.find((f) => f.orderId === selected && eligible(f)),
    order = orders.find((o) => o.id === selected);
  const field = (
    label: string,
    name: string,
    options: any[],
    defaultValue?: any,
  ) => (
    <label>
      {label}
      <select name={name} defaultValue={defaultValue} required>
        <option value="">Choisir</option>
        {options.map((x) => (
          <option key={x.value ?? x} value={x.value ?? x}>
            {x.label ?? x}
          </option>
        ))}
      </select>
    </label>
  );
  const artworkOptions = artworks.map((a) => ({
    value: a.ref,
    label: a.ref + " · " + a.name,
  }));
  return (
    <section className="workflow-area">
      {queueOptions.length > 0 && (
        <div className="queue-tabs" aria-label={tab + " par état"}>
          {queueOptions.map(([key, label]) => (
            <button
              key={key}
              className={
                (tab === "Production" ? productionView : packagingView) === key
                  ? "queue-tab selected"
                  : "queue-tab"
              }
              aria-pressed={
                (tab === "Production" ? productionView : packagingView) === key
              }
              onClick={() => {
                if (tab === "Production") setProductionView(key);
                else setPackagingView(key);
                setSelected(null);
              }}
            >
              <span>{label}</span>
              <strong>{queueCount(key)}</strong>
              <small>
                {tab === "Production" ? "pochette(s)" : "commande(s)"}
              </small>
            </button>
          ))}
        </div>
      )}
      {["Dashboard", "Finances"].includes(tab) && (
        <>
          <div className="financegrid">
            {tab === "Dashboard" && (
              <div className="kpi">
                <span>Espèces chez les livreurs</span>
                <strong>{money(finance.pendingCollection)}</strong>
              </div>
            )}
            <div className="kpi">
              <span>Espèces reçues par Ayman</span>
              <strong>{money(received)}</strong>
            </div>
            <div className="kpi">
              <span>Pochettes finies disponibles</span>
              <strong>
                {units.filter((u) => u.state === "available").length}
              </strong>
            </div>
          </div>
          <div className="dashgrid">
            <section className="panel">
              <h2>Espèces à remettre par livreur</h2>
              {finance.courierBalances.map((c) => (
                <div className="row" key={c.courier}>
                  <span>{c.courier}</span>
                  <strong>{money(c.amount)}</strong>
                </div>
              ))}
              {!finance.courierBalances.length && (
                <p className="muted">Aucun encaissement en attente.</p>
              )}
              <p className="muted">
                Les écarts constatés à la remise sont conservés dans
                l’historique.
              </p>
            </section>
            <section className="panel">
              <h2>Indicateurs du workflow</h2>
              {["Shopify", "WhatsApp", "Vente directe"].map((c) => {
                const all = flows.filter((f) => f.channel === c);
                return (
                  <div className="row" key={c}>
                    <span>Confirmation · {c}</span>
                    <strong>
                      {all.length
                        ? Math.round(
                            (all.filter((f) => f.confirmedAt).length /
                              all.length) *
                              100,
                          ) + " %"
                        : "—"}{" "}
                      <small>
                        {all.filter((f) => f.confirmedAt).length}/{all.length}
                      </small>
                    </strong>
                  </div>
                );
              })}
              <div className="row">
                <span>Pochettes issues du stock fini</span>
                <strong>
                  {flows.reduce((n, f) => n + (f.reused || 0), 0)}
                </strong>
              </div>
              <div className="row">
                <span>Délai moyen confirmation → livraison</span>
                <strong>
                  {delivered.filter((f) => f.confirmedAt).length
                    ? (
                        delivered
                          .filter((f) => f.confirmedAt)
                          .reduce(
                            (n, f) =>
                              n +
                              (Date.parse(f.deliveredAt!) -
                                Date.parse(f.confirmedAt!)),
                            0,
                          ) /
                        delivered.filter((f) => f.confirmedAt).length /
                        86400000
                      ).toFixed(1) + " j"
                    : "—"}
                </strong>
              </div>
              <div className="row">
                <span>Défauts (200 dernières opérations)</span>
                <strong>
                  {
                    data.events.filter(
                      (e: any) =>
                        e.action === "qc" &&
                        JSON.parse(e.detail).result === "fail",
                    ).length
                  }
                </strong>
              </div>
              <div className="row">
                <span>Commandes confirmées</span>
                <strong>{confirmed.length}</strong>
              </div>
            </section>
          </div>
          <section className="panel">
            <h2>Motifs de refus, retour et défaut</h2>
            {reasonFlows.map((f) => (
              <div className="row" key={f.orderId}>
                <span>
                  {number(
                    orders.find((o) => o.id === f.orderId) || { id: f.orderId },
                  )}{" "}
                  · {f.stage}
                </span>
                <span>{f.reason}</span>
              </div>
            ))}
            {!reasonFlows.length && (
              <p className="muted">Aucun motif enregistré.</p>
            )}
          </section>
        </>
      )}
      {!["Dashboard", "Finances"].includes(tab) && (
        <div className="workflow-toolbar">
          <label>
            Compte responsable
            <input value={actor} readOnly />
          </label>
          <small>
            L’historique conserve ce responsable et le compte connecté.
          </small>
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="success" role="status">
          {notice}
        </div>
      )}
      {[
        "Commandes",
        "Production",
        "Emballage",
        "Livraison",
        "Retours",
      ].includes(tab) && (
        <>
          <p className="view-intro">
            {tab === "Retours"
              ? "Livreur → réception et contrôle par Ayman → rangement par Kaoutar. Le stock disponible augmente uniquement après rangement."
              : tab === "Commandes"
                ? "Confirmez le client ; la commande passe ensuite dans Production pour choisir le stock fini ou la fabrication."
                : tab === "Production"
                  ? "Les pochettes vierges sont décomptées au lancement. Chaque reprise consomme les vierges nécessaires."
                  : tab === "Emballage"
                    ? "L’emballage décompte automatiquement les consommables configurés."
                    : "Ayman attribue les commandes, valide seul le résultat de livraison et confirme la remise des espèces."}
          </p>
          <div className="flow-cards">
            {flows.filter(eligible).map((w) => {
              const o = orders.find((o) => o.id === w.orderId);
              if (!o) return null;
              return (
                <button
                  className={
                    "panel flow-summary " +
                    (selected === w.orderId ? "chosen" : "")
                  }
                  key={w.orderId}
                  onClick={() => setSelected(w.orderId)}
                >
                  <strong>
                    {number(o)} · {o.customer}
                  </strong>
                  <span className="badge">{w.stage}</span>
                  <small>
                    {w.channel}
                    {w.courier ? " · " + w.courier : ""}
                  </small>
                  <span>
                    {w.lines
                      .map((l) => l.quantity + " × " + l.title)
                      .join(" / ")}
                  </span>
                </button>
              );
            })}
          </div>
          {!flows.some(eligible) && (
            <div className="empty">Aucune commande à cette étape.</div>
          )}
          {f && order && (
            <section
              className="panel flow-detail"
              key={f.orderId + ":" + f.revision}
            >
              <div className="sectionhead">
                <h2>
                  {number(order)} · {f.stage}
                </h2>
                <button
                  className="textbutton"
                  onClick={() => setSelected(null)}
                >
                  Fermer
                </button>
              </div>
              {order.phone && (
                <p>
                  <a href={"tel:" + order.phone.replace(/[^+\d]/g, "")}>
                    {order.phone}
                  </a>
                </p>
              )}
              <p>
                {order.customer} ·{" "}
                {order.deliveryAddress ||
                  "Adresse à renseigner dans la fiche commande"}
              </p>
              {order.comment && <p>{order.comment}</p>}
              {f.legacy && (
                <p className="muted">
                  Commande existante : les anciennes étapes et consommations ne
                  sont pas recréées.
                </p>
              )}
              <div className="line-list">
                {f.lines.map((l, i) => {
                  const a = artworks.find((a) => a.ref === l.artworkRef);
                  return (
                    <div className="product-line" key={i}>
                      <strong>
                        {l.quantity} × {l.title}
                      </strong>
                      <p>
                        {l.artworkRef && !l.artworkRef.startsWith("design:")
                          ? l.artworkRef
                          : "Design de la commande"}{" "}
                        · {l.model} · {l.type}
                      </p>
                      {a && (
                        <>
                          <label>
                            Fichier artwork
                            <input
                              value={a.file}
                              readOnly
                              onFocus={(e) => e.target.select()}
                            />
                          </label>
                          <label>
                            Template Photoshop
                            <input
                              value={a.template}
                              readOnly
                              onFocus={(e) => e.target.select()}
                            />
                          </label>
                        </>
                      )}
                      <small>
                        {l.reserved.length} réservée(s) · {l.make} à fabriquer
                      </small>
                    </div>
                  );
                })}
              </div>
              {workflowWindow(f.stage) === tab && (
                <>
                  {[
                    "Choix du produit",
                    "À attribuer",
                    "En livraison",
                    "Espèces à remettre",
                    "Retour chez le livreur",
                    "À ranger",
                  ].includes(f.stage) &&
                    !f.lines.some((l) => l.reserved.length) && (
                      <details
                        open={f.lines.some(
                          (l) =>
                            l.model === "À préciser" ||
                            !["2D", "3D"].includes(l.type),
                        )}
                      >
                        <summary>Modèle et type du produit</summary>
                        <form
                          className="entrygrid"
                          onSubmit={submit("map", f, (v) => ({
                            channel: v.channel,
                            lines: f.lines.map((l, i) => ({
                              model: v["model" + i],
                              type: v["type" + i],
                            })),
                          }))}
                        >
                          {field(
                            "Canal",
                            "channel",
                            order.shopifyOrderId
                              ? ["Shopify"]
                              : ["WhatsApp", "Vente directe"],
                            f.channel,
                          )}
                          {f.lines.map((l, i) => (
                            <React.Fragment key={i}>
                              <label>
                                Modèle exact
                                <input
                                  name={"model" + i}
                                  defaultValue={
                                    l.model === "À préciser" ? "" : l.model
                                  }
                                  required
                                  placeholder="iPhone 15 Pro"
                                />
                              </label>
                              {field("Type", "type" + i, ["2D", "3D"], l.type)}
                            </React.Fragment>
                          ))}
                          <button className="primary" disabled={busy}>
                            Enregistrer les informations
                          </button>
                        </form>
                        <p className="muted">
                          Le design indiqué dans la commande est utilisé
                          automatiquement.
                        </p>
                      </details>
                    )}
                  {["À confirmer", "À rappeler"].includes(f.stage) && (
                    <>
                      <button
                        disabled={busy}
                        className="primary"
                        onClick={() => act("confirm", {}, f)}
                      >
                        Client confirmé → Choix du produit
                      </button>
                      <form
                        className="entrygrid"
                        onSubmit={submit("recall", f)}
                      >
                        <label>
                          Motif / date du rappel
                          <input name="reason" required />
                        </label>
                        <button disabled={busy} className="smallbutton">
                          À rappeler
                        </button>
                      </form>
                      <form
                        className="entrygrid"
                        onSubmit={submit("reject", f)}
                      >
                        <label>
                          Motif de refus
                          <input name="reason" required />
                        </label>
                        <button disabled={busy} className="smallbutton">
                          Client non intéressé
                        </button>
                      </form>
                    </>
                  )}
                  {f.stage === "Choix du produit" && (
                    <form
                      className="entrygrid"
                      onSubmit={submit("choose", f, (v) => ({
                        reserve: f.lines.map((_, i) =>
                          Number(v["reserve" + i]),
                        ),
                      }))}
                    >
                      {f.lines.map((l, i) => {
                        const available = units.filter((u) => compatible(u, l));
                        return (
                          <label key={i}>
                            Stock fini à réserver · {l.title}
                            <input
                              type="number"
                              name={"reserve" + i}
                              min={0}
                              max={Math.min(l.quantity, available.length)}
                              defaultValue={Math.min(
                                l.quantity,
                                available.length,
                              )}
                              required
                            />
                            <small>
                              {available.length} compatible(s) :{" "}
                              {available.map((u) => u.location).join(", ") ||
                                "aucune"}
                              . Le reste sera fabriqué.
                            </small>
                          </label>
                        );
                      })}
                      <button disabled={busy} className="primary">
                        Réserver et préparer
                      </button>
                    </form>
                  )}
                  {["À fabriquer", "À refaire"].includes(f.stage) && (
                    <form
                      className="entrygrid"
                      onSubmit={submit("start", f, (v) => ({
                        blankConfirmed: v.blankConfirmed === "on",
                      }))}
                    >
                      {f.lines.map(
                        (l, i) =>
                          (f.stage === "À refaire"
                            ? i === f.reworkLine
                            : l.make > 0) && (
                            <div className="product-line" key={i}>
                              <strong>
                                {l.model} · {l.type}
                              </strong>
                              <p>
                                {f.stage === "À refaire" ? f.rework : l.make}{" "}
                                pochette(s) vierge(s) à utiliser ·{" "}
                                {inventory
                                  .filter((s) => matchesBlank(s, l))
                                  .reduce((n, s) => n + s.quantity, 0)}{" "}
                                disponible(s)
                              </p>
                              <small>Décompte automatique au lancement.</small>
                            </div>
                          ),
                      )}
                      <label className="check-label">
                        <input type="checkbox" name="blankConfirmed" required />
                        J’ai vérifié le modèle et le type de chaque pochette
                        vierge.
                      </label>
                      <button disabled={busy} className="primary">
                        Lancer la fabrication
                      </button>
                      {f.reason && <p>Défaut à corriger : {f.reason}</p>}
                    </form>
                  )}
                  {f.stage === "En production" && (
                    <>
                      <form
                        className="entrygrid"
                        onSubmit={submit("qc", f, (v) => ({
                          result: "pass",
                          checks: v.checks === "on",
                        }))}
                      >
                        <label className="check-label">
                          <input type="checkbox" name="checks" required />
                          Modèle et type corrects ; artwork, couleurs et
                          centrage conformes ; aucun défaut de surface ou de
                          sublimation.
                        </label>
                        <button disabled={busy} className="primary">
                          Contrôle conforme → Emballage
                        </button>
                      </form>
                      <details>
                        <summary>Déclarer un défaut / refaire</summary>
                        <form
                          className="entrygrid"
                          onSubmit={submit("qc", f, (v) => ({
                            ...v,
                            result: "fail",
                          }))}
                        >
                          {field(
                            "Produit défectueux",
                            "lineIndex",
                            f.lines.map((l, i) => ({
                              value: i,
                              label: l.title + " · " + l.model,
                            })),
                            0,
                          )}
                          <label>
                            Quantité à refaire
                            <input
                              name="quantity"
                              type="number"
                              min="1"
                              defaultValue="1"
                              required
                            />
                          </label>
                          <label>
                            Motif du défaut
                            <input name="reason" required />
                          </label>
                          <button disabled={busy} className="smallbutton">
                            Enregistrer le défaut
                          </button>
                        </form>
                      </details>
                    </>
                  )}
                  {f.stage === "À emballer" && (
                    <button
                      disabled={busy}
                      className="primary"
                      onClick={() => act("beginPack", {}, f)}
                    >
                      Commencer l’emballage
                    </button>
                  )}
                  {f.stage === "En emballage" && (
                    <>
                      <p>
                        Par pochette : carton + sachet bulle + Thank You Card +
                        sticker. Commande multiple : un sachet e-commerce
                        supplémentaire.
                      </p>
                      <button
                        disabled={busy}
                        className="primary"
                        onClick={() => act("pack", {}, f)}
                      >
                        Emballée → Décompter les consommables
                      </button>
                    </>
                  )}
                  {f.stage === "À attribuer" && (
                    <form
                      className="entrygrid"
                      onSubmit={submit("assign", f, (v) => ({
                        ...v,
                        available: v.available === "on",
                      }))}
                    >
                      {field("Livreur", "courier", couriers, f.courier)}
                      <label className="check-label">
                        <input type="checkbox" name="available" required />
                        Disponibilité confirmée avec le livreur.
                      </label>
                      <button disabled={busy} className="primary">
                        Attribuer et remettre au livreur
                      </button>
                    </form>
                  )}
                  {f.stage === "En livraison" && (
                    <form className="entrygrid" onSubmit={submit("deliver", f)}>
                      <p>
                        Validation par Ayman · Livreur assigné :{" "}
                        {f.courier || "À renseigner"}
                      </p>
                      {field(
                        "Résultat",
                        "result",
                        [
                          { value: "delivered", label: "Livrée et acceptée" },
                          { value: "refused", label: "Refusée" },
                          { value: "notDelivered", label: "Non livrée" },
                          {
                            value: "cancelled",
                            label: "Annulée par le client",
                          },
                        ],
                        "delivered",
                      )}
                      <label>
                        Espèces encaissées (DH, si livrée)
                        <input
                          name="cash"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={order.amount}
                        />
                      </label>
                      <label>
                        Motif (obligatoire si échec ou écart)
                        <input name="reason" />
                      </label>
                      <button
                        disabled={busy || actor !== "Ayman"}
                        className="primary"
                      >
                        Valider le résultat · Ayman
                      </button>
                      {actor !== "Ayman" && (
                        <p className="muted">
                          Sélectionnez Ayman comme responsable pour valider la
                          livraison.
                        </p>
                      )}
                    </form>
                  )}
                  {f.stage === "Espèces à remettre" && (
                    <form className="entrygrid" onSubmit={submit("cash", f)}>
                      <p>
                        {f.courier || "Livreur historique non renseigné"} doit
                        remettre {money(f.cashCollected || 0)}.
                      </p>
                      <label>
                        Espèces reçues par Ayman (DH)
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
                        <input name="reason" />
                      </label>
                      <button disabled={busy} className="primary">
                        Confirmer la remise et clôturer
                      </button>
                    </form>
                  )}
                  {f.stage === "Retour chez le livreur" && (
                    <>
                      <form
                        className="entrygrid"
                        onSubmit={submit("return", f, (v) => ({
                          received: v.received === "on",
                          resalable: f.lines.flatMap((l, i) =>
                            Array.from(
                              { length: l.quantity },
                              (_, j) => v["good" + i + "_" + j] === "on",
                            ),
                          ),
                          reason: v.reason,
                        }))}
                      >
                        <label className="check-label">
                          <input name="received" type="checkbox" required />
                          Ayman a reçu physiquement le colis et vérifié son
                          état.
                        </label>
                        {f.lines.flatMap((l, i) =>
                          Array.from({ length: l.quantity }, (_, j) => (
                            <label className="check-label" key={i + "_" + j}>
                              <input
                                name={"good" + i + "_" + j}
                                type="checkbox"
                                defaultChecked
                              />
                              {l.artworkRef} · {l.model} · {l.type} · pochette{" "}
                              {j + 1} : revendable
                            </label>
                          )),
                        )}
                        <label>
                          Motif si pochette non revendable
                          <input name="reason" />
                        </label>
                        <button disabled={busy} className="primary">
                          Confirmer la réception chez Ayman
                        </button>
                      </form>
                      <details>
                        <summary>
                          Planifier un nouveau passage avant réception du retour
                        </summary>
                        <form
                          className="entrygrid"
                          onSubmit={submit("retry", f)}
                        >
                          <label>
                            Motif / instructions
                            <input name="reason" required />
                          </label>
                          <button disabled={busy} className="smallbutton">
                            Relancer la livraison avec le même livreur
                          </button>
                        </form>
                      </details>
                    </>
                  )}
                  {f.stage === "À ranger" && (
                    <form
                      className="entrygrid"
                      onSubmit={submit("restock", f, (v) => ({
                        ...v,
                        received: v.received === "on",
                      }))}
                    >
                      <label>
                        Emplacement du stock fini
                        <input
                          name="location"
                          required
                          placeholder="Ex. Étagère A / Bac 15 Pro"
                        />
                      </label>
                      <label className="check-label">
                        <input name="received" type="checkbox" required />
                        Kaoutar a reçu et rangé les pochettes revendables.
                      </label>
                      <button disabled={busy} className="primary">
                        Rangées → Ajouter au stock disponible
                      </button>
                    </form>
                  )}
                  {[
                    "Choix du produit",
                    "À fabriquer",
                    "À emballer",
                    "En emballage",
                    "À attribuer",
                  ].includes(f.stage) && (
                    <details>
                      <summary>Annuler la commande</summary>
                      <form
                        className="entrygrid"
                        onSubmit={submit("cancel", f)}
                      >
                        <label>
                          Motif
                          <input name="reason" required />
                        </label>
                        <button disabled={busy} className="smallbutton">
                          Annuler · restituer le produit via le circuit de
                          retour si fabriqué
                        </button>
                      </form>
                    </details>
                  )}
                  {f.stage === "Clôturée" && (
                    <p>
                      Espèces reçues : {money(f.cashReceived || 0)} · Écart
                      enregistré : {money(f.cashDifference || 0)}
                    </p>
                  )}
                  {f.reason && (
                    <p>
                      <strong>Dernier motif :</strong> {f.reason}
                    </p>
                  )}
                </>
              )}
              <details>
                <summary>
                  Historique de cette commande (parmi les 200 dernières
                  opérations)
                </summary>
                {data.events
                  .filter((e: any) => e.order_id === f.orderId)
                  .map((e: any) => (
                    <div className="row" key={e.id}>
                      <span>
                        {e.action} · {e.actor}
                        <small>
                          {e.account} ·{" "}
                          {new Date(e.created_at).toLocaleString("fr-MA")}
                        </small>
                      </span>
                      <span>
                        {JSON.parse(e.detail).stage || ""}
                        {JSON.parse(e.detail).reason
                          ? " · " + JSON.parse(e.detail).reason
                          : ""}
                      </span>
                    </div>
                  ))}
              </details>
            </section>
          )}
        </>
      )}
      {tab === "Stock" && (
        <>
          <section className="panel">
            <h2>Pochettes finies</h2>
            <p>
              {units.filter((u) => u.state === "available").length} disponibles
              · {units.filter((u) => u.state === "reserved").length} réservées ·{" "}
              {units.filter((u) => u.state === "awaiting_storage").length} chez
              Ayman, à ranger · {units.filter((u) => u.state === "lost").length}{" "}
              non revendables
            </p>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Collection</th>
                    <th>Modèle</th>
                    <th>Type</th>
                    <th>Emplacement</th>
                    <th>État</th>
                    <th>Origine</th>
                  </tr>
                </thead>
                <tbody>
                  {units
                    .filter((u) => u.state !== "sold")
                    .map((u) => (
                      <tr key={u.id}>
                        <td>
                          {u.product_name ||
                            artworks.find((a) => a.ref === u.artwork_ref)
                              ?.name ||
                            u.artwork_ref.replace(/^design:/, "")}
                        </td>
                        <td>
                          {u.collection_name ||
                            artworks.find((a) => a.ref === u.artwork_ref)
                              ?.collection ||
                            "—"}
                        </td>
                        <td>{u.model}</td>
                        <td>{u.type}</td>
                        <td>{u.location}</td>
                        <td>
                          {
                            {
                              available: "Disponible",
                              reserved: "Réservée",
                              awaiting_storage: "Chez Ayman · à ranger",
                              lost: "Perte · non revendable",
                            }[u.state as string]
                          }
                        </td>
                        <td>
                          {u.origin_order_id
                            ? number(
                                orders.find(
                                  (o) => o.id === u.origin_order_id,
                                ) || { id: u.origin_order_id },
                              )
                            : "Stock initial"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <details>
              <summary>Enregistrer le stock fini déjà présent</summary>
              <FinishedStockForm
                busy={busy}
                onSave={(values) => void act("seedUnit", values)}
              />
              <p className="muted">
                Pour les retours de commandes suivies, utilisez exclusivement
                l’onglet Retours.
              </p>
            </details>
          </section>
          <section className="panel">
            <h2>Catalogue des artworks</h2>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Artwork / collection</th>
                    <th>Types</th>
                    <th>Fichier</th>
                    <th>Template</th>
                  </tr>
                </thead>
                <tbody>
                  {artworks.map((a) => (
                    <tr key={a.ref}>
                      <td>{a.ref}</td>
                      <td>
                        {a.name}
                        <small>{a.collection}</small>
                      </td>
                      <td>{a.types}</td>
                      <td>{a.file}</td>
                      <td>{a.template}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details>
              <summary>Ajouter un artwork</summary>
              <form className="entrygrid" onSubmit={submit("artwork")}>
                <label>
                  Référence unique
                  <input name="ref" required placeholder="ART-0001" />
                </label>
                <label>
                  Nom
                  <input name="name" required />
                </label>
                <label>
                  Collection
                  <input name="collection" placeholder="Hors collection" />
                </label>
                {field(
                  "Compatibilité",
                  "types",
                  [
                    { value: "2D", label: "2D" },
                    { value: "3D", label: "3D" },
                    { value: "2D,3D", label: "2D et 3D" },
                  ],
                  "2D,3D",
                )}
                <label>
                  Chemin / lien du fichier artwork
                  <input name="file" required />
                </label>
                <label>
                  Chemin / nom du template Photoshop
                  <input name="template" required />
                </label>
                <button disabled={busy} className="primary">
                  Créer la référence
                </button>
              </form>
            </details>
          </section>
          <section className="panel">
            <h2>Recette d’emballage</h2>
            <p>
              La quantité est appliquée à chaque pochette ; le sachet e-commerce
              est appliqué une fois aux commandes de plusieurs pochettes.
            </p>
            <form
              className="entrygrid"
              onSubmit={submit("recipe", undefined, (v) => ({
                recipe: recipeLabels.map((label, i) => ({
                  label,
                  inventoryId: Number(v["item" + i]),
                  quantity: Number(v["qty" + i]),
                  multi: i === 4,
                })),
              }))}
            >
              {recipeLabels.map((label, i) => (
                <React.Fragment key={i}>
                  {field(
                    label,
                    "item" + i,
                    inventory
                      .filter((s) => s.category === "Emballage")
                      .map((s) => ({ value: s.id, label: s.item })),
                    data.settings.packaging?.[i]?.inventoryId,
                  )}
                  <label>
                    Quantité
                    <input
                      name={"qty" + i}
                      type="number"
                      min="1"
                      defaultValue={data.settings.packaging?.[i]?.quantity || 1}
                      required
                    />
                  </label>
                </React.Fragment>
              ))}
              <button disabled={busy} className="primary">
                Enregistrer la recette
              </button>
            </form>
            <p className="muted">
              Ajoutez d’abord vos consommables dans les articles en stock
              ci-dessus.
            </p>
          </section>
        </>
      )}
    </section>
  );
}
