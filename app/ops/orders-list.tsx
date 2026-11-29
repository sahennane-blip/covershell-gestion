"use client";
import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import {
  buildRows,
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
  const rows = useMemo(() => buildRows(ops.data), [ops.data]);
  const list = useMemo(() => {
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

  return (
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
                        {i.quantity}× {i.title} · {i.model} · {i.type}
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
  );
}
