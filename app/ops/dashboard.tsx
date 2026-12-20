"use client";
import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { boardStages, isCasablanca, cleanModel } from "@/lib/workflow";
import { lateness, sinceFor } from "./board";
import {
  ago,
  buildRows,
  dayKey,
  groupCounts,
  itemCount,
  itemsOf,
  missingInfo,
  money,
  ref,
  sourceOf,
  stageLabel,
  type Row,
} from "./shared";
import type { Ops } from "./use-ops";

// Validated categorical slots (light mode): Shopify, WhatsApp, Vente directe.
const SOURCES = [
  { key: "Shopify", color: "#257de0" },
  { key: "WhatsApp", color: "#00b894" },
  { key: "Vente directe", color: "#f47230" },
];
export const PERIODS = [
  { key: "today", label: "Aujourd’hui" },
  { key: "yesterday", label: "Hier" },
  { key: "7d", label: "7 jours" },
  { key: "30d", label: "30 jours" },
  { key: "month", label: "Ce mois" },
  { key: "lastMonth", label: "Mois dernier" },
];
const DAY = 86400000;
export const shiftDay = (key: string, days: number) =>
  dayKey(Date.parse(key + "T12:00:00Z") + days * DAY);

/** [start, end) for an inclusive custom range of day keys, plus the previous period of equal length. */
export function customRange(from: string, to: string) {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const start = a;
  const end = shiftDay(b, 1);
  const len = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / DAY));
  return { start, end, prevStart: shiftDay(start, -len), prevEnd: start, len };
}

/** [start, end) day keys for a period, and the previous period of equal length. */
export function range(period: string, now = Date.now()) {
  const today = dayKey(now);
  const shift = (key: string, days: number) =>
    dayKey(Date.parse(key + "T12:00:00Z") + days * DAY);
  const [y, m] = today.split("-").map(Number);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastMonthStart =
    m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  const r: Record<string, [string, string]> = {
    today: [today, shift(today, 1)],
    yesterday: [shift(today, -1), today],
    "7d": [shift(today, -6), shift(today, 1)],
    "30d": [shift(today, -29), shift(today, 1)],
    month: [monthStart, shift(today, 1)],
    lastMonth: [lastMonthStart, monthStart],
  };
  const [start, end] = r[period];
  const len = Math.round((Date.parse(end) - Date.parse(start)) / DAY);
  return { start, end, prevStart: shift(start, -len), prevEnd: start, len };
}
export const inRange = (d: string | undefined, a: string, b: string) => {
  if (!d) return false;
  const k = dayKey(d);
  return k >= a && k < b;
};

export function metrics(rows: Row[], a: string, b: string) {
  const received = rows.filter((r) => inRange(r.order.createdAt, a, b));
  const cancelled = received.filter((r) => r.stage === "Annulée");
  const kept = received.filter((r) => r.stage !== "Annulée");
  const deliveredAt = (r: Row) =>
    r.flow?.deliveredAt ||
    (!r.flow && r.order.status === "Livrée" ? r.order.createdAt : undefined);
  const delivered = rows.filter((r) => inRange(deliveredAt(r), a, b));
  const returned = rows.filter((r) => inRange(r.flow?.returnedAt, a, b));
  const lead = delivered
    .map((r) => (Date.parse(deliveredAt(r)!) - Date.parse(r.order.createdAt)) / DAY)
    .filter((d) => d >= 0);
  const value = kept.reduce((n, r) => n + r.order.amount, 0);
  return {
    received,
    kept,
    delivered,
    returned,
    count: received.length,
    value,
    basket: kept.length ? value / kept.length : 0,
    deliveredCount: delivered.length,
    deliveredValue: delivered.reduce((n, r) => n + (r.flow?.cashCollected ?? r.order.amount), 0),
    fees: [...delivered, ...returned].reduce((n, r) => n + (r.flow?.deliveryFee || 0), 0),
    // All orders received in the period, whatever their outcome.
    valueAll: received.reduce((n, r) => n + r.order.amount, 0),
    // Orders received in the period and now closed: their price, courier fees and net.
    closedCount: received.filter((r) => r.stage === "Clôturée").length,
    closedValue: received
      .filter((r) => r.stage === "Clôturée")
      // Order price (a deposit paid by bank is part of the sale, like in Finances).
      .reduce((n, r) => n + r.order.amount, 0),
    closedFees: received
      .filter((r) => r.stage === "Clôturée")
      .reduce((n, r) => n + (r.flow?.deliveryFee || 0), 0),
    // Orders received in the period that came back (return in progress or closed).
    returnedOrders: received.filter((r) => r.stage.startsWith("Retour")),
    // Cancelled / returned orders out of all orders received in the period.
    cancelRate: received.length ? cancelled.length / received.length : 0,
    returnRate: received.length
      ? received.filter((r) => r.stage.startsWith("Retour")).length / received.length
      : 0,
    leadDays: lead.length ? lead.reduce((n, d) => n + d, 0) / lead.length : 0,
    pieces: kept.reduce((n, r) => n + itemCount(itemsOf(r.order, r.flow)), 0),
  };
}

export default function Dashboard({
  ops,
  inventory,
  onStage,
  onOpen,
  onSettle,
}: {
  ops: Ops;
  inventory: { item: string; quantity: number; minimum: number }[];
  onStage: (stage: string) => void;
  onOpen: (orderId: number) => void;
  onSettle: (courier?: string) => void;
}) {
  const [period, setPeriod] = useState("7d");
  const now = Date.now();
  const rows = useMemo(() => buildRows(ops.data), [ops.data]);
  const live = rows.filter((r) => r.flow?.simple);

  // ---------- Live pipeline ----------
  const pipeline = boardStages.map((s) => {
    const list = live.filter((r) => r.stage === s.stage);
    return {
      ...s,
      n: list.length,
      late: list.filter((r) => lateness(r, now)).length,
      value: list.reduce((n, r) => n + r.order.amount, 0),
    };
  });
  const returns = live.filter((r) => r.stage === "Retour en cours");
  const late = live
    .filter((r) => lateness(r, now))
    .sort((a, b) => Date.parse(sinceFor(a)) - Date.parse(sinceFor(b)));
  const toPrecise = live.filter(
    (r) =>
      ["À confirmer", "En production"].includes(r.stage) &&
      missingInfo(itemsOf(r.order, r.flow)),
  );
  const lowStock = inventory.filter((i) => i.quantity <= i.minimum);

  // Money held by couriers (net of delivery-company fees).
  const owed = new Map<string, { amount: number; n: number }>();
  for (const r of live.filter((r) => r.stage === "Espèces à remettre")) {
    const c = r.flow?.courier || "Non renseigné";
    const v = owed.get(c) || { amount: 0, n: 0 };
    v.amount += (r.flow?.cashCollected || 0) - (r.flow?.deliveryFee || 0);
    v.n += 1;
    owed.set(c, v);
  }
  const inDelivery = new Map<string, number>();
  for (const r of live.filter((r) => r.stage === "Expédiée")) {
    const c = r.flow?.courier || "—";
    inDelivery.set(c, (inDelivery.get(c) || 0) + r.order.amount);
  }

  // ---------- Analysis ----------
  const { start, end, prevStart, prevEnd, len } = range(period, now);
  const cur = metrics(rows, start, end);
  const prev = metrics(rows, prevStart, prevEnd);

  const days = useMemo(() => {
    const span = Math.max(len, 7);
    const first = dayKey(Date.parse(end + "T12:00:00Z") - span * DAY);
    const list: Record<string, string | number>[] = [];
    for (let i = 0; i < span; i++) {
      const k = dayKey(Date.parse(first + "T12:00:00Z") + i * DAY);
      list.push({ key: k, label: k.slice(8) + "/" + k.slice(5, 7), Shopify: 0, WhatsApp: 0, "Vente directe": 0 });
    }
    const index = new Map(list.map((d, i) => [d.key as string, i]));
    for (const r of rows) {
      if (r.stage === "Annulée") continue;
      const i = index.get(dayKey(r.order.createdAt));
      if (i !== undefined) (list[i][sourceOf(r.order)] as number) += 1;
    }
    return list;
  }, [rows, end, len]);

  const lines = cur.kept.flatMap((r) =>
    itemsOf(r.order, r.flow).map((i) => ({ ...i, order: r.order })),
  );
  const qty = (i: { quantity: number }) => Number(i.quantity) || 1;
  const bySource = SOURCES.map((s) => {
    const list = cur.kept.filter((r) => sourceOf(r.order) === s.key);
    return [s.key, list.length, list.reduce((n, r) => n + r.order.amount, 0)] as const;
  });
  const byCollection = groupCounts(lines, (i) => i.collection || "", qty);
  const byModel = groupCounts(lines, (i) => (i.model && i.model !== "À préciser" ? cleanModel(i.model) : "À préciser"), qty);
  const byDesign = groupCounts(lines, (i) => i.title, qty).slice(0, 8);
  const byCity = groupCounts(cur.kept, (r) =>
    isCasablanca(r.order.city || r.order.deliveryAddress)
      ? "Casablanca"
      : r.order.city || "Hors Casa (ville ?)",
  ).slice(0, 8);
  const couriers = new Map<string, { d: number; r: number }>();
  for (const r of cur.delivered) {
    const c = r.flow?.courier || "—";
    couriers.set(c, { ...(couriers.get(c) || { d: 0, r: 0 }), d: (couriers.get(c)?.d || 0) + 1 });
  }
  for (const r of cur.returned) {
    const c = r.flow?.courier || "—";
    couriers.set(c, { ...(couriers.get(c) || { d: 0, r: 0 }), r: (couriers.get(c)?.r || 0) + 1 });
  }

  return (
    <div className="dash">
      {/* LIVE */}
      <section>
        <div className="dash-head">
          <h2>En direct</h2>
          <span className="muted-inline">
            Actualisé {ops.updatedAt ? ago(new Date(ops.updatedAt).toISOString()) : "…"}
          </span>
        </div>
        <div className="pipeline">
          {pipeline.map((p) => (
            <button key={p.stage} className="pipe" onClick={() => onStage(p.stage)}>
              <span>{p.label}</span>
              <strong>{p.n}</strong>
              <small>
                {money(p.value)}
                {p.late > 0 && (
                  <em className="late-text">
                    {" "}
                    · <AlertTriangle size={11} /> {p.late} en retard
                  </em>
                )}
              </small>
            </button>
          ))}
          {returns.length > 0 && (
            <button className="pipe pipe-red" onClick={() => onStage("Retour en cours")}>
              <span>Retours à traiter</span>
              <strong>{returns.length}</strong>
              <small>{money(returns.reduce((n, r) => n + r.order.amount, 0))}</small>
            </button>
          )}
        </div>
      </section>

      <div className="dash-grid">
        <section className="panel">
          <h2>À surveiller</h2>
          {!late.length && !toPrecise.length && !lowStock.length && (
            <p className="muted">Rien en retard. 👌</p>
          )}
          {toPrecise.length > 0 && (
            <div className="row">
              <span>Modèle ou type à préciser</span>
              <strong>
                <button className="textbutton" onClick={() => onOpen(toPrecise[0].order.id)}>
                  {toPrecise.length} commande(s)
                </button>
              </strong>
            </div>
          )}
          {late.slice(0, 8).map((r) => (
            <div className="row" key={r.order.id}>
              <span>
                <button className="textbutton" onClick={() => onOpen(r.order.id)}>
                  {ref(r.order)}
                </button>{" "}
                {r.order.customer}
                <small>
                  {stageLabel[r.stage]} depuis {ago(sinceFor(r), now)}
                  {r.flow?.courier ? " · " + r.flow.courier : ""}
                </small>
              </span>
              <strong className="late-text">
                <AlertTriangle size={13} />
              </strong>
            </div>
          ))}
          {late.length > 8 && <p className="muted">+ {late.length - 8} autres en retard.</p>}
          {lowStock.map((i) => (
            <div className="row" key={i.item}>
              <span>
                Stock bas : {i.item}
                <small>seuil {i.minimum}</small>
              </span>
              <strong className="warn-text">{i.quantity}</strong>
            </div>
          ))}
        </section>

        <section className="panel">
          <h2>Argent en circulation</h2>
          {[...owed.entries()].map(([c, v]) => (
            <div className="row" key={c}>
              <span>
                À encaisser · {c}
                <small>
                  {v.n} commande(s) livrée(s)
                  {ops.data.couriers.find((x) => x.name === c)?.kind === "company"
                    ? " · net des frais, par virement"
                    : " · espèces"}
                </small>
              </span>
              <strong>
                <button className="textbutton" onClick={() => onSettle(c)}>
                  {money(v.amount)}
                </button>
              </strong>
            </div>
          ))}
          {[...inDelivery.entries()].map(([c, v]) => (
            <div className="row" key={"d" + c}>
              <span>
                En cours de livraison · {c}
                <small>valeur des colis</small>
              </span>
              <strong className="muted-strong">{money(v)}</strong>
            </div>
          ))}
          {!owed.size && !inDelivery.size && (
            <p className="muted">Aucun montant en circulation.</p>
          )}
        </section>
      </div>

      {/* ANALYSIS */}
      <section>
        <div className="dash-head">
          <h2>Analyse</h2>
          <div className="chips">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                className={"chip " + (period === p.key ? "on" : "")}
                onClick={() => setPeriod(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="kpis kpis-5">
          <Kpi label="Commandes reçues" value={String(cur.count)} now={cur.count} before={prev.count} featured />
          <Kpi label="Valeur commandée" value={money(cur.value)} now={cur.value} before={prev.value} />
          <Kpi label="Livrées" value={String(cur.deliveredCount)} now={cur.deliveredCount} before={prev.deliveredCount} hint={money(cur.deliveredValue) + " encaissés"} />
          <Kpi label="Panier moyen" value={money(cur.basket)} now={cur.basket} before={prev.basket} hint={cur.pieces + " pochettes"} />
          <Kpi
            label="Délai commande → livraison"
            value={cur.leadDays ? cur.leadDays.toFixed(1) + " j" : "—"}
            now={cur.leadDays}
            before={prev.leadDays}
            lowerIsBetter
          />
          <Kpi label="Taux d’annulation" value={pct(cur.cancelRate)} now={cur.cancelRate} before={prev.cancelRate} lowerIsBetter />
          <Kpi label="Taux de retour" value={pct(cur.returnRate)} now={cur.returnRate} before={prev.returnRate} lowerIsBetter hint={cur.returnedOrders.length + " retour(s)"} />
          <Kpi label="Frais de livraison" value={money(cur.fees)} hint="sociétés de livraison" />
        </div>

        <section className="panel chart-panel">
          <div className="sectionhead">
            <h2>Commandes reçues par jour</h2>
            <div className="legend">
              {SOURCES.map((s) => (
                <span key={s.key}>
                  <i style={{ background: s.color }} /> {s.key}
                </span>
              ))}
            </div>
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} barCategoryGap="22%">
                <CartesianGrid vertical={false} stroke="#ece7df" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#687083" }} interval="preserveStartEnd" minTickGap={10} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#687083" }} width={40} />
                <Tooltip
                  cursor={{ fill: "#0b205710" }}
                  contentStyle={{ borderRadius: 10, border: "1px solid #e6dfd5", fontSize: 13 }}
                  formatter={(v, name) => [String(v), String(name)]}
                />
                {SOURCES.map((s, i) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    stackId="a"
                    fill={s.color}
                    stroke="#ffffff"
                    strokeWidth={1}
                    radius={i === SOURCES.length - 1 ? [4, 4, 0, 0] : 0}
                    maxBarSize={28}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <div className="dash-grid three">
          <section className="panel">
            <h2>Par source</h2>
            {bySource.map(([k, n, v]) => (
              <div className="row" key={k}>
                <span>
                  {k}
                  <small>{money(v)}</small>
                </span>
                <strong>{n}</strong>
              </div>
            ))}
          </section>
          <Bars title="Par collection (pochettes)" rows={byCollection} />
          <Bars title="Par modèle iPhone" rows={byModel} />
          <Bars title="Top designs" rows={byDesign} />
          <Bars title="Par ville" rows={byCity} />
          <section className="panel">
            <h2>Livreurs</h2>
            {[...couriers.entries()].map(([c, v]) => (
              <div className="row" key={c}>
                <span>
                  {c}
                  <small>
                    {v.d} livrée(s) · {v.r} retour(s)
                  </small>
                </span>
                <strong>{pct(v.r / Math.max(1, v.d + v.r))} retour</strong>
              </div>
            ))}
            {!couriers.size && <p className="muted">Aucune livraison sur la période.</p>}
          </section>
        </div>
      </section>
    </div>
  );
}

export const pct = (x: number) => Math.round(x * 100) + " %";

export function Kpi({
  label,
  value,
  now,
  before,
  hint,
  featured,
  lowerIsBetter,
}: {
  label: string;
  value: string;
  now?: number;
  before?: number;
  hint?: string;
  featured?: boolean;
  lowerIsBetter?: boolean;
}) {
  let delta: React.ReactNode = null;
  if (now !== undefined && before !== undefined && (now || before)) {
    const change = before ? (now - before) / before : 1;
    const good = lowerIsBetter ? change < 0 : change > 0;
    const Icon = change >= 0 ? ArrowUpRight : ArrowDownRight;
    delta =
      Math.abs(change) < 0.005 ? (
        <small className="delta">= période précédente</small>
      ) : (
        <small className={"delta " + (good ? "up" : "down")}>
          <Icon size={12} /> {before ? Math.round(Math.abs(change) * 100) + " %" : "nouveau"} vs
          période préc.
        </small>
      );
  }
  return (
    <div className={"kpi " + (featured ? "featured" : "")}>
      <span>{label}</span>
      <strong>{value}</strong>
      {delta}
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function Bars({ title, rows }: { title: string; rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <section className="panel breakdown">
      <h2>{title}</h2>
      {rows.slice(0, 8).map(([name, n]) => (
        <div className="barrow" key={name} title={name + " : " + n}>
          <div>
            <span>{name}</span>
            <strong>{n}</strong>
          </div>
          <div className="bar">
            <i style={{ width: (n / max) * 100 + "%" }} />
          </div>
        </div>
      ))}
      {!rows.length && <p className="muted">Pas de données sur la période.</p>}
    </section>
  );
}
