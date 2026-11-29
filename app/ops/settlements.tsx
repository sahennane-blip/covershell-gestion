"use client";
import React, { useEffect, useMemo, useState } from "react";
import {
  buildRows,
  dateTime,
  money,
  ref,
  shortDate,
  type Courier,
  type Row,
} from "./shared";
import { postAction } from "./shared";
import type { Ops } from "./use-ops";

type Settlement = {
  id: string;
  courier: string;
  amount: number;
  expected: number;
  fees: number;
  order_count: number;
  reference: string | null;
  note: string | null;
  actor: string;
  created_at: string;
};
const expectedOf = (r: Row) =>
  Math.round(((r.flow?.cashCollected || 0) - (r.flow?.deliveryFee || 0)) * 100) /
  100;

/** Cash hand-overs from drivers and bank transfers from delivery companies. */
export default function Settlements({
  ops,
  initialCourier,
  onOpen,
}: {
  ops: Ops;
  initialCourier?: string;
  onOpen: (orderId: number) => void;
}) {
  const rows = useMemo(
    () => buildRows(ops.data).filter((r) => r.flow?.simple && r.stage === "Espèces à remettre"),
    [ops.data],
  );
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of rows) {
      const c = r.flow?.courier || "Non renseigné";
      m.set(c, [...(m.get(c) || []), r]);
    }
    return m;
  }, [rows]);
  const [wanted, setWanted] = useState<string>(initialCourier || "");
  const courier = groups.has(wanted) ? wanted : [...groups.keys()][0] || "";
  const list = groups.get(courier) || [];
  const info = ops.data.couriers.find((c) => c.name === courier);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<Settlement[]>([]);
  const loadHistory = async () => {
    const r = await fetch("/api/workflow?settlements=1", { cache: "no-store" });
    if (r.ok) setHistory(((await r.json()) as { settlements: Settlement[] }).settlements);
  };
  useEffect(() => {
    let alive = true;
    fetch("/api/workflow?settlements=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { settlements: [] }))
      .then((d) => alive && setHistory((d as { settlements: Settlement[] }).settlements));
    return () => {
      alive = false;
    };
  }, []);
  // Default: everything for this courier selected, received = expected.
  const picked = new Set(
    list.map((r) => r.order.id).filter((id) => !excluded.has(id)),
  );
  const setCourier = (name: string) => {
    setWanted(name);
    setExcluded(new Set());
    setAmounts({});
  };

  const chosen = list.filter((r) => picked.has(r.order.id));
  const received = (r: Row) =>
    amounts[r.order.id] !== undefined ? Number(amounts[r.order.id]) : expectedOf(r);
  const totalExpected = chosen.reduce((n, r) => n + expectedOf(r), 0);
  const totalReceived = chosen.reduce((n, r) => n + (received(r) || 0), 0);
  const totalFees = chosen.reduce((n, r) => n + (r.flow?.deliveryFee || 0), 0);
  const gap = Math.round((totalExpected - totalReceived) * 100) / 100;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || !chosen.length) return;
    const v = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await postAction({
        action: "settle",
        courier,
        reference: v.reference,
        note: v.note,
        items: chosen.map((r) => ({
          orderId: r.order.id,
          revision: r.flow!.revision,
          received: received(r),
        })),
      });
      setNotice(
        `${chosen.length} commande(s) clôturée(s) · ${money(totalReceived)} reçus de ${courier}.`,
      );
      setExcluded(new Set());
      setAmounts({});
      await ops.reload();
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Encaissement impossible.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settle">
      <div className="courier-cards">
        {[...groups.entries()].map(([name, rs]) => {
          const c = ops.data.couriers.find((x) => x.name === name);
          return (
            <button
              key={name}
              className={"courier-card " + (courier === name ? "on" : "")}
              onClick={() => setCourier(name)}
            >
              <span>
                {name}
                {c?.kind === "company" ? " · virement" : " · espèces"}
              </span>
              <strong>{money(rs.reduce((n, r) => n + expectedOf(r), 0))}</strong>
              <small>{rs.length} commande(s)</small>
            </button>
          );
        })}
        {!groups.size && (
          <p className="empty">Aucun montant en attente. Tout est encaissé.</p>
        )}
      </div>

      {error && <p className="alert">{error}</p>}
      {notice && <p className="success">{notice}</p>}

      {list.length > 0 && (
        <form className="panel stack" onSubmit={submit}>
          <div className="sectionhead">
            <h2>
              {info?.kind === "company" ? "Virement de " : "Remise de "}
              {courier}
            </h2>
            <label className="check-inline">
              <input
                type="checkbox"
                checked={chosen.length === list.length}
                onChange={() =>
                  setExcluded(
                    chosen.length === list.length
                      ? new Set(list.map((r) => r.order.id))
                      : new Set(),
                  )
                }
              />{" "}
              Tout
            </label>
          </div>
          <div className="tablewrap">
            <table className="settle-table">
              <thead>
                <tr>
                  <th></th>
                  <th>Commande</th>
                  <th>Livrée</th>
                  <th>Encaissé client</th>
                  {info?.kind === "company" && <th>Frais</th>}
                  <th>Attendu</th>
                  <th>Reçu</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.order.id} className={picked.has(r.order.id) ? "" : "dim"}>
                    <td>
                      <input
                        type="checkbox"
                        checked={picked.has(r.order.id)}
                        onChange={() => {
                          const n = new Set(excluded);
                          if (n.has(r.order.id)) n.delete(r.order.id);
                          else n.add(r.order.id);
                          setExcluded(n);
                        }}
                      />
                    </td>
                    <td>
                      <button className="textbutton" type="button" onClick={() => onOpen(r.order.id)}>
                        {ref(r.order)}
                      </button>
                      <small>{r.order.customer}</small>
                    </td>
                    <td>{r.flow?.deliveredAt ? shortDate(r.flow.deliveredAt) : "—"}</td>
                    <td>{money(r.flow?.cashCollected || 0)}</td>
                    {info?.kind === "company" && <td>−{money(r.flow?.deliveryFee || 0)}</td>}
                    <td>
                      <strong>{money(expectedOf(r))}</strong>
                    </td>
                    <td>
                      <input
                        className="amount-input"
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={!picked.has(r.order.id)}
                        value={amounts[r.order.id] ?? String(expectedOf(r))}
                        onChange={(e) =>
                          setAmounts({ ...amounts, [r.order.id]: e.target.value })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="settle-summary">
            <div>
              <span>Attendu</span>
              <strong>{money(totalExpected)}</strong>
            </div>
            {totalFees > 0 && (
              <div>
                <span>Frais {courier}</span>
                <strong>{money(totalFees)}</strong>
              </div>
            )}
            <div>
              <span>Reçu</span>
              <strong>{money(totalReceived)}</strong>
            </div>
            <div className={gap ? "gap" : ""}>
              <span>Écart</span>
              <strong>{money(gap)}</strong>
            </div>
          </div>
          <div className="grid2">
            {info?.kind === "company" && (
              <label>
                Référence du virement
                <input name="reference" maxLength={120} placeholder="Ex. VIR 28/11" />
              </label>
            )}
            <label>
              Motif {gap ? "de l’écart (obligatoire)" : "(facultatif)"}
              <input name="note" maxLength={500} required={!!gap} />
            </label>
          </div>
          <button className="primary" disabled={busy || !chosen.length}>
            {busy
              ? "Enregistrement…"
              : `Confirmer la réception · ${money(totalReceived)} (${chosen.length})`}
          </button>
        </form>
      )}

      <CourierSettings couriers={ops.data.couriers} onChanged={ops.reload} />

      <section className="panel">
        <h2>Derniers encaissements</h2>
        {history.map((s) => (
          <div className="row" key={s.id}>
            <span>
              {s.courier} · {s.order_count} commande(s)
              <small>
                {dateTime(s.created_at)} · par {s.actor}
                {s.reference ? " · " + s.reference : ""}
                {s.note ? " · " + s.note : ""}
              </small>
            </span>
            <strong>
              {money(s.amount)}
              {Math.abs(s.expected - s.amount) > 0.005 && (
                <small className="warn-text">attendu {money(s.expected)}</small>
              )}
            </strong>
          </div>
        ))}
        {!history.length && <p className="muted">Aucun encaissement groupé pour l’instant.</p>}
      </section>
    </section>
  );
}

function CourierSettings({
  couriers,
  onChanged,
}: {
  couriers: Courier[];
  onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const save = async (values: Record<string, unknown>) => {
    setError("");
    try {
      await postAction({ action: "courier", ...values });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
    }
  };
  return (
    <details className="panel" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Livreurs et sociétés de livraison</summary>
      {error && <p className="alert">{error}</p>}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Nom</th>
              <th>Type</th>
              <th>Zone</th>
              <th>Frais / livrée</th>
              <th>Frais / retour</th>
              <th>Actif</th>
            </tr>
          </thead>
          <tbody>
            {couriers.map((c) => (
              <tr key={c.name}>
                <td>{c.name}</td>
                <td>{c.kind === "company" ? "Société (virement)" : "Livreur (espèces)"}</td>
                <td>{c.zone === "hors-casablanca" ? "Hors Casablanca" : "Casablanca"}</td>
                <td>{money(c.fee_per_delivered)}</td>
                <td>{money(c.fee_per_return)}</td>
                <td>
                  <input
                    type="checkbox"
                    checked={!!c.active}
                    onChange={() =>
                      void save({
                        name: c.name,
                        kind: c.kind,
                        zone: c.zone,
                        feePerDelivered: c.fee_per_delivered,
                        feePerReturn: c.fee_per_return,
                        active: !c.active,
                      })
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="entrygrid"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.currentTarget));
          void save({ ...v, active: true });
          e.currentTarget.reset();
        }}
      >
        <label>
          Nom
          <input name="name" required maxLength={40} />
        </label>
        <label>
          Type
          <select name="kind">
            <option value="internal">Livreur (espèces)</option>
            <option value="company">Société (virement)</option>
          </select>
        </label>
        <label>
          Zone
          <select name="zone">
            <option value="casablanca">Casablanca</option>
            <option value="hors-casablanca">Hors Casablanca</option>
          </select>
        </label>
        <label>
          Frais par colis livré (DH)
          <input name="feePerDelivered" type="number" min="0" step="0.01" defaultValue="0" />
        </label>
        <label>
          Frais par retour (DH)
          <input name="feePerReturn" type="number" min="0" step="0.01" defaultValue="0" />
        </label>
        <button className="primary submit">Ajouter / mettre à jour</button>
      </form>
    </details>
  );
}
