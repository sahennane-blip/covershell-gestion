"use client";
import React, { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { cleanModel, isCasablanca } from "@/lib/workflow";
import { Bars, customRange, Kpi, metrics, PERIODS, pct, range } from "./dashboard";
import {
  buildRows,
  dayKey,
  groupCounts,
  itemCount,
  itemsOf,
  money,
  ref,
  shortDate,
  sourceOf,
  stageLabel,
  stageTone,
} from "./shared";
import type { Ops } from "./use-ops";

const STAGES = [
  "Toutes",
  "En cours",
  "À confirmer",
  "En production",
  "À livrer",
  "Expédiée",
  "Espèces à remettre",
  "Clôturée",
  "Retour en cours",
  "Retour clôturé",
  "Annulée",
];

export default function OrdersList({
  ops,
  onOpen,
  canDelete,
  onDelete,
}: {
  ops: Ops;
  onOpen: (orderId: number) => void;
  canDelete?: boolean;
  onDelete?: (order: { id: number; createdAt: string; ref: string }) => void;
}) {
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("Toutes");
  const [source, setSource] = useState("Toutes");
  const [limit, setLimit] = useState(100);
  const [period, setPeriod] = useState("all");
  const [today] = useState(() => dayKey(Date.now()));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [details, setDetails] = useState(false);
  const rows = useMemo(() => buildRows(ops.data), [ops.data]);
  const span =
    period === "all"
      ? null
      : period === "custom"
        ? customRange(from || today, to || from || today)
        : range(period);
  // Stage, source and search filters (the period is applied after).
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (stage === "En cours" && ["Clôturée", "Annulée", "Retour clôturé"].includes(r.stage))
          return false;
        if (!["Toutes", "En cours"].includes(stage) && r.stage !== stage) return false;
        if (source !== "Toutes" && sourceOf(r.order) !== source) return false;
        if (!query) return true;
        return [
          ref(r.order),
          r.order.customer,
          r.order.phone,
          r.order.city,
          r.order.deliveryAddress,
          r.flow?.courier,
          ...itemsOf(r.order, r.flow).map((i) => i.title + " " + i.model),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => Date.parse(b.order.createdAt) - Date.parse(a.order.createdAt));
  }, [rows, q, stage, source]);
  const list = span
    ? filtered.filter((r) => {
        const k = dayKey(r.order.createdAt);
        return k >= span.start && k < span.end;
      })
    : filtered;
  const cur = metrics(filtered, span?.start || "0000", span?.end || "9999");
  const prev = span ? metrics(filtered, span.prevStart, span.prevEnd) : null;
  const k = (now: number, before?: number) => (prev ? { now, before } : {});
  const lines = cur.kept.flatMap((r) => itemsOf(r.order, r.flow));
  const qty = (i: { quantity: number }) => Number(i.quantity) || 1;
  const bySource = groupCounts(cur.kept, (r) => sourceOf(r.order));
  const byDesign = groupCounts(lines, (i) => i.title, qty);
  const byCollection = groupCounts(lines, (i) => i.collection || "", qty);
  const byModel = groupCounts(
    lines,
    (i) => (i.model && i.model !== "À préciser" ? cleanModel(i.model) : "À préciser"),
    qty,
  );
  const byCity = groupCounts(cur.kept, (r) =>
    isCasablanca(r.order.city || r.order.deliveryAddress)
      ? "Casablanca"
      : r.order.city || "Hors Casa (ville ?)",
  );
  const byBasket = groupCounts(cur.kept, (r) => {
    const n = itemCount(itemsOf(r.order, r.flow));
    return n >= 3 ? "3 pochettes et +" : n + " pochette" + (n > 1 ? "s" : "");
  });
  const lastDay = span ? dayKey(Date.parse(span.end + "T12:00:00Z") - 86400000) : "";
  const label = (d: string) => d.slice(8) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4);
  const spanLabel = !span
    ? "Toutes les dates"
    : span.len === 1
      ? label(span.start)
      : label(span.start) + " → " + label(lastDay);

  const exportCsv = () => {
    const esc = (v: unknown) => {
      const t = String(v ?? "");
      return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const head = ["Date", "Commande", "Source", "Client", "Téléphone", "Ville", "Produits", "Pochettes", "Montant (DH)", "Étape", "Livreur"];
    const body = list.map((r) => {
      const items = itemsOf(r.order, r.flow);
      return [
        dayKey(r.order.createdAt),
        ref(r.order),
        sourceOf(r.order),
        r.order.customer,
        r.order.phone,
        r.order.city,
        items.map((i) => i.quantity + "x " + i.title + " (" + i.model + ")").join(" | "),
        itemCount(items),
        r.order.amount,
        stageLabel[r.stage] || r.stage,
        r.flow?.courier,
      ];
    });
    const csv = "\ufeff" + [head, ...body].map((row) => row.map(esc).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "commandes-" + (span ? span.start + "_" + lastDay : "toutes") + ".csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
    <section className="panel period-panel">
      <div className="period-bar">
        <div className="chips">
          {[{ key: "all", label: "Tout" }, ...PERIODS, { key: "custom", label: "Personnalisée" }].map((p) => (
            <button
              key={p.key}
              className={"chip " + (period === p.key ? "on" : "")}
              onClick={() => setPeriod(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {period === "custom" && (
          <div className="date-range">
            <label>
              Du
              <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              Au
              <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
        )}
      </div>
      <p className="muted-inline period-label">
        {spanLabel}
        {prev ? " · comparé aux " + span!.len + " jour(s) précédent(s)" : ""}
        {(stage !== "Toutes" || source !== "Toutes" || q.trim()) && " · filtres de la liste appliqués"}
      </p>
      <div className="kpis kpis-5">
        <Kpi label="Commandes reçues" value={String(cur.count)} {...k(cur.count, prev?.count)} featured hint={cur.count - cur.kept.length + " annulée(s)"} />
        <Kpi label="Chiffre d’affaires commandé" value={money(cur.valueAll)} {...k(cur.valueAll, prev?.valueAll)} hint="toutes les commandes reçues (annulées et retours compris)" />
        <Kpi label="Chiffre d’affaires livré" value={money(cur.closedValue)} {...k(cur.closedValue, prev?.closedValue)} hint={cur.closedCount + " commande(s) reçue(s) sur la période et clôturée(s)"} />
        <Kpi
          label="Revenu net"
          value={money(cur.closedValue - cur.closedFees)}
          {...k(cur.closedValue - cur.closedFees, prev ? prev.closedValue - prev.closedFees : undefined)}
          hint={"CA livré − " + money(cur.closedFees) + " de frais de livraison"}
        />
        <Kpi label="Pochettes vendues" value={String(cur.pieces)} {...k(cur.pieces, prev?.pieces)} hint={cur.kept.length ? (cur.pieces / cur.kept.length).toFixed(1) + " par commande" : undefined} />
        <Kpi label="Panier moyen" value={money(cur.basket)} {...k(cur.basket, prev?.basket)} />
        <Kpi label="Taux d’annulation" value={pct(cur.cancelRate)} {...k(cur.cancelRate, prev?.cancelRate)} lowerIsBetter hint={cur.count - cur.kept.length + " annulée(s) sur " + cur.count + " commande(s) reçue(s)"} />
        <Kpi label="Taux de retour" value={pct(cur.returnRate)} {...k(cur.returnRate, prev?.returnRate)} lowerIsBetter hint={cur.returnedOrders.length + " retour(s) sur " + cur.count + " commande(s) reçue(s)"} />
      </div>
      <div className="period-actions">
        <button className="smallbutton" onClick={() => setDetails(!details)}>
          {details ? "Masquer le détail" : "Voir le détail des ventes"}
        </button>
        <button className="smallbutton" onClick={exportCsv} disabled={!list.length}>
          <Download size={14} /> Exporter la période (CSV)
        </button>
      </div>
    </section>
    {details && (
      <div className="dash-grid three period-details">
        <Bars title="Par source (commandes)" rows={bySource} />
        <Bars title="Taille du panier" rows={byBasket} />
        <Bars title="Top designs (pochettes)" rows={byDesign} />
        <Bars title="Par collection (pochettes)" rows={byCollection} />
        <Bars title="Par modèle iPhone" rows={byModel} />
        <Bars title="Par ville" rows={byCity} />
      </div>
    )}
    <section className="panel">
      <div className="list-toolbar">
        <label className="search">
          <Search size={16} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Réf, client, téléphone, ville, design…"
          />
        </label>
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Étape">
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {stageLabel[s] || s}
            </option>
          ))}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
          {["Toutes", "Shopify", "WhatsApp", "Vente directe"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span className="muted-inline">{list.length} commande(s)</span>
      </div>
      <div className="tablewrap">
        <table className="orders-table">
          <thead>
            <tr>
              <th>Commande</th>
              <th>Client</th>
              <th>Produits</th>
              <th>Montant</th>
              <th>Étape</th>
              <th>Livreur</th>
              {canDelete && <th></th>}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((r) => {
              const items = itemsOf(r.order, r.flow);
              return (
                <tr key={r.order.id} onClick={() => onOpen(r.order.id)} className="clickable">
                  <td>
                    <strong>{ref(r.order)}</strong>
                    <small>
                      {shortDate(r.order.createdAt)} · {sourceOf(r.order)}
                    </small>
                  </td>
                  <td>
                    {r.order.customer}
                    <small>
                      {r.order.phone || "—"}
                      {r.order.city ? " · " + r.order.city : ""}
                    </small>
                  </td>
                  <td className="wrapcell">
                    {items.map((i, k) => (
                      <small key={k}>
                        {i.quantity}× {i.title} · {i.model}
                      </small>
                    ))}
                  </td>
                  <td>{money(r.order.amount)}</td>
                  <td>
                    <span className={"pill " + (stageTone[r.stage] || "")}>
                      {stageLabel[r.stage] || r.stage}
                    </span>
                  </td>
                  <td>{r.flow?.courier || "—"}</td>
                  {canDelete && (
                    <td>
                      {(
                        <button
                          className="textbutton danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete?.({ id: r.order.id, createdAt: r.order.createdAt, ref: ref(r.order) });
                          }}
                        >
                          Supprimer
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <p className="empty">Aucune commande trouvée.</p>}
        {list.length > limit && (
          <button className="smallbutton more" onClick={() => setLimit(limit + 100)}>
            Afficher plus ({list.length - limit} restantes)
          </button>
        )}
      </div>
    </section>
    </>
  );
}
