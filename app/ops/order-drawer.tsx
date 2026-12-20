"use client";
import React, { useEffect, useMemo, useState } from "react";
import { X, Phone, MessageCircle, Pencil, History } from "lucide-react";
import {
  anyEditStages,
  settledStages,
  productEditableStages,
} from "@/lib/workflow";
import {
  ago,
  dateTime,
  itemsOf,
  missingInfo,
  money,
  ref,
  sourceOf,
  stageLabel,
  stageTone,
  suggestCourier,
  outsideCasa,
  type Courier,
  type Item,
  type Row,
  type OpsFlow,
} from "./shared";
import type { Ops } from "./use-ops";
import { useCatalog, CatalogLists } from "./catalog";
import WhatsAppPanel from "./whatsapp-panel";
import AddProduct from "./add-product";

const MODELS = Array.from({ length: 8 }, (_, i) => i + 11).flatMap((n) => [
  `iPhone ${n}`,
  ...(n >= 12 && n <= 13 ? [`iPhone ${n} mini`] : []),
  ...(n >= 14 && n !== 17 ? [`iPhone ${n} Plus`] : []),
  ...(n === 17 ? ["iPhone Air"] : []),
  `iPhone ${n} Pro`,
  `iPhone ${n} Pro Max`,
]);
export const modelOptions = MODELS;

export function waLink(phone?: string | null) {
  if (!phone) return null;
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "212" + d.slice(1);
  if (d.length < 9) return null;
  return "https://wa.me/" + d;
}

type Event = {
  id: string;
  action: string;
  actor: string;
  detail: string;
  created_at: string;
};
const actionLabel: Record<string, string> = {
  simpleConfirm: "Confirmée",
  simpleMap: "Produits précisés",
  simpleProduce: "Produite",
  simpleShip: "Expédiée",
  simpleDeliver: "Livraison",
  cash: "Remise reçue",
  settle: "Encaissée",
  simpleEdit: "Modifiée",
  simpleNoAnswer: "Pas de réponse",
  simpleCancel: "Annulée",
  cancelToReturn: "Annulée → retour",
  simpleReturn: "Retour réceptionné",
  simpleReship: "Renvoyée",
  simpleUnconfirm: "Remise à confirmer",
  simpleUnship: "Expédition annulée",
  addProduct: "Produit ajouté",
  setShipping: "Livraison modifiée",
  setTracking: "N° de suivi",
  setCourier: "Livreur modifié",
  simpleUncash: "Remise à encaisser",
  convertLegacy: "Migration",
  waMessage: "Message WhatsApp envoyé",
};
const fieldLabel: Record<string, string> = {
  customer: "Client",
  phone: "Téléphone",
  deliveryAddress: "Adresse",
  city: "Ville",
  comment: "Commentaire",
  amount: "Montant",
  channel: "Canal",
  lines: "Produits",
  tracking: "N° de suivi",
  shippingFee: "Livraison",
  courier: "Livreur",
  cashCollected: "Payé par le client",
  deliveryFee: "Frais livreur",
};
const show = (v: unknown) =>
  Array.isArray(v)
    ? v
        .map(
          (l: any) =>
            `${l.quantity}× ${l.title} · ${l.model}`,
        )
        .join(" / ")
    : v === null || v === undefined || v === ""
      ? "—"
      : String(v);

export default function OrderDrawer({
  row: baseRow,
  ops,
  onClose,
}: {
  row: Row;
  ops: Ops;
  onClose: () => void;
}) {
  // Old cancelled orders without a tracking sheet can still be corrected to a return.
  const row: Row =
    !baseRow.flow && baseRow.stage === "Annulée"
      ? {
          ...baseRow,
          flow: { orderId: baseRow.order.id, revision: 0, stage: "Annulée", lines: [] } as unknown as OpsFlow,
        }
      : baseRow;
  const { order, flow, stage } = row;
  const couriers = ops.data.couriers;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [events, setEvents] = useState<Event[] | null>(null);
  const items = itemsOf(order, flow);
  const editable = !!flow?.simple && anyEditStages.includes(stage);
  // Products (design, collection, model, quantity) can be corrected at every step.
  const productsEditable = editable;
  // Adding / removing lines only before production (afterwards: "Ajouter un produit").
  const linesFree = editable && productEditableStages.includes(stage);
  const wa = waLink(order.phone);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const loadHistory = async () => {
    const r = await fetch("/api/workflow?order=" + order.id, {
      cache: "no-store",
    });
    const d = (await r.json()) as { events: Event[] };
    setEvents(d.events || []);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset while refetching
    setEvents(null);
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id, flow?.revision]);

  const run = async (action: string, values: Record<string, unknown> = {}) => {
    if (!flow || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ops.act(flow, action, values);
      setNotice("Enregistré.");
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
    } finally {
      setBusy(false);
    }
  };
  const form =
    (action: string, map?: (v: Record<string, any>) => Record<string, unknown>) =>
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<
        string,
        any
      >;
      void run(action, map ? map(v) : v);
    };

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-label={"Commande " + ref(order)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="drawer-head">
          <div>
            <div className="drawer-ref">
              {ref(order)}
              <span className={"pill " + (stageTone[stage] || "")}>
                {stageLabel[stage] || stage}
              </span>
            </div>
            <h2>{order.customer}</h2>
            <div className="drawer-meta">
              <span className="pill tone-outline">{sourceOf(order)}</span>
              <span>Reçue {dateTime(order.createdAt)}</span>
              {order.city && <span>· {order.city}</span>}
            </div>
          </div>
          <button className="iconbutton" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>

        <div className="drawer-body">
          <div className="contact-row">
            {order.phone && (
              <a className="chip-link" href={"tel:" + order.phone.replace(/[^+\d]/g, "")}>
                <Phone size={15} /> {order.phone}
              </a>
            )}
            {wa && (
              <a className="chip-link wa" href={wa} target="_blank" rel="noreferrer">
                <MessageCircle size={15} /> WhatsApp
              </a>
            )}
            {editable && !editing && (
              <button className="chip-link" onClick={() => setEditing(true)}>
                <Pencil size={15} /> Modifier
              </button>
            )}
          </div>

          {error && <p className="alert" role="alert">{error}</p>}
          {notice && <p className="success" role="status">{notice}</p>}

          {editing && flow ? (
            <EditForm
              row={row}
              items={items}
              tracking={["À confirmer", "En production", "À livrer"].includes(stage) ? undefined : flow.tracking || ""}
              stage={stage}
              linesFree={linesFree}
              productsEditable={productsEditable}
              busy={busy}
              onCancel={() => setEditing(false)}
              onSave={(values) => run("simpleEdit", values)}
            />
          ) : (
            <>
              <section className="drawer-section">
                <div className="kv">
                  <span>Adresse</span>
                  <strong className="prewrap">
                    {order.deliveryAddress || "Non renseignée"}
                  </strong>
                </div>
                <div className="kv">
                  <span>Montant</span>
                  <strong>
                    {money(order.amount)}
                    {order.subtotal !== null && (
                      <small className="muted-inline">
                        {" "}
                        = {money(order.subtotal)} produits +{" "}
                        {order.shippingFee ? money(order.shippingFee) + " livraison" : "livraison incluse"}
                      </small>
                    )}
                  </strong>
                </div>
                {order.comment && (
                  <div className="kv">
                    <span>Commentaire</span>
                    <strong className="prewrap">{order.comment}</strong>
                  </div>
                )}
                {flow?.courier &&
                  (flow.simple &&
                  !flow.settlementId &&
                  ["Expédiée", "Espèces à remettre", "Clôturée", "Retour en cours"].includes(stage) ? (
                    <CourierField
                      key={flow.revision + ":c"}
                      current={flow.courier}
                      couriers={couriers}
                      delivered={stage === "Espèces à remettre" || stage === "Clôturée"}
                      returned={stage === "Retour en cours"}
                      amount={order.amount}
                      cash={flow.cashCollected ?? order.amount}
                      busy={busy}
                      onSave={(v) => run("setCourier", v)}
                    />
                  ) : (
                    <div className="kv">
                      <span>Livreur</span>
                      <strong>{flow.courier}</strong>
                    </div>
                  ))}
                {flow?.simple &&
                  ["Expédiée", "Espèces à remettre", "Clôturée", "Retour en cours", "Retour clôturé"].includes(stage) && (
                    <TrackingField
                      key={flow.revision}
                      value={flow.tracking || ""}
                      busy={busy}
                      onSave={(tracking) => run("setTracking", { tracking })}
                    />
                  )}
                {flow?.reason && (
                  <div className="kv">
                    <span>Dernier motif</span>
                    <strong>{flow.reason}</strong>
                  </div>
                )}
              </section>
              <section className="drawer-section">
                <h3>Produits</h3>
                {items.map((i, k) => (
                  <div className="line-item" key={k}>
                    <strong>
                      {i.quantity} × {i.title}
                    </strong>
                    <span
                      className={
                        missingInfo([i]) ? "warn-text" : "muted-inline"
                      }
                    >
                      {i.model || "Modèle ?"}
                      {i.collection ? " · " + i.collection : ""}
                    </span>
                  </div>
                ))}
                {flow?.simple &&
                  ["À confirmer", "En production", "À livrer", "Expédiée", "Espèces à remettre", "Clôturée"].includes(stage) && (
                    <AddProduct key={order.id} row={row} ops={ops} />
                  )}
              </section>
            </>
          )}

          {!editing && flow?.simple && (
            <WhatsAppPanel
              key={order.id + ":" + order.amount + ":" + (order.phone || "") + ":" + (order.deliveryAddress || "") + ":" + JSON.stringify(items)}
              row={row}
              items={items}
              ops={ops}
              defaultOpen={stage === "À confirmer"}
            />
          )}
          {!editing && (flow?.simple || stage === "Annulée") && (
            <StageActions
              row={row}
              items={items}
              couriers={couriers}
              busy={busy}
              run={run}
              form={form}
              onEdit={() => setEditing(true)}
            />
          )}
          {!flow?.simple && stage !== "Annulée" && (
            <p className="muted">
              Ancienne commande : consultation uniquement (état conservé).
            </p>
          )}

          <section className="drawer-section">
            <h3>
              <History size={16} /> Historique
            </h3>
            {events === null && <p className="muted">Chargement…</p>}
            {events?.length === 0 && (
              <p className="muted">Aucune action enregistrée.</p>
            )}
            <ol className="timeline">
              {events?.map((e) => {
                let d: any = {};
                try {
                  d = JSON.parse(e.detail);
                } catch {}
                return (
                  <li key={e.id}>
                    <div>
                      <strong>{actionLabel[e.action] || e.action}</strong>
                      <span className="muted-inline">
                        {" "}
                        · {e.actor} · {dateTime(e.created_at)}
                      </span>
                    </div>
                    {d.after && !d.added && (
                      <ul className="diff">
                        {Object.keys(d.after).map((k) => (
                          <li key={k}>
                            {fieldLabel[k] || k} : <s>{show(d.before?.[k])}</s>{" "}
                            → {show(d.after[k])}
                          </li>
                        ))}
                      </ul>
                    )}
                    {d.added && (
                      <small className="muted-inline">
                        + {d.added.quantity}× {d.added.title} · {d.added.model} ·{" "}
                        {money(d.added.unitPrice * d.added.quantity)} → total {money(d.after?.amount)}
                      </small>
                    )}
                    {!d.after && (d.reason || d.courier || d.cashReceived !== undefined) && (
                      <small className="muted-inline">
                        {[
                          d.courier,
                          d.cashCollected !== undefined && e.action === "simpleDeliver"
                            ? "encaissé " + money(d.cashCollected)
                            : "",
                          d.cashReceived !== undefined &&
                          ["cash", "settle"].includes(e.action)
                            ? "reçu " + money(d.cashReceived)
                            : "",
                          d.reason,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </aside>
    </div>
  );
}

function StageActions({
  row,
  items,
  couriers,
  busy,
  run,
  form,
  onEdit,
}: {
  row: Row;
  items: Item[];
  couriers: Courier[];
  busy: boolean;
  run: (a: string, v?: Record<string, unknown>) => Promise<void>;
  form: (
    a: string,
    map?: (v: Record<string, any>) => Record<string, unknown>,
  ) => (e: React.FormEvent<HTMLFormElement>) => void;
  onEdit: () => void;
}) {
  const { order, flow, stage } = row;
  const [more, setMore] = useState<string | null>(null);
  const active = couriers.filter((c) => c.active);
  const suggested = suggestCourier(order, couriers);
  const missing = missingInfo(items);
  if (!flow) return null;
  const courier = couriers.find((c) => c.name === flow.courier);

  return (
    <section className="drawer-section actions-section">
      <h3>Étape suivante</h3>
      {stage === "À confirmer" && (
        <>
          <div className="button-row">
            <button
              className="primary"
              disabled={busy}
              onClick={() => run("simpleConfirm")}
            >
              Client confirmé → production
            </button>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => run("simpleNoAnswer")}
            >
              Pas de réponse{flow.attempts ? ` (${flow.attempts})` : ""}
            </button>
          </div>
          <p className="muted">
            Changement de modèle ou de design demandé sur WhatsApp ?{" "}
            <button className="textbutton" onClick={onEdit}>
              Modifier la commande
            </button>
          </p>
        </>
      )}
      {stage === "En production" && (
        <form className="stack" onSubmit={form("simpleProduce", () => ({ checked: true }))}>
          {missing && (
            <p className="alert">
              Précisez le modèle iPhone de chaque produit avant de valider.{" "}
              <button type="button" className="textbutton" onClick={onEdit}>
                Modifier
              </button>
            </p>
          )}
          <label className="check-label">
            <input type="checkbox" required /> Produits conformes et emballés
          </label>
          <div className="button-row">
            <button className="primary" disabled={busy || missing}>
              Produite → prête à expédier
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() => run("simpleUnconfirm")}
            >
              Remettre à confirmer
            </button>
          </div>
        </form>
      )}
      {stage === "À livrer" && (
        <form className="stack" onSubmit={form("simpleShip")}>
          <div className="grid2">
            <label>
              Livreur
              <select name="courier" required defaultValue={flow.courier || suggested || ""}>
                <option value="">Choisir</option>
                {active.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                    {c.kind === "company" ? " (société)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              N° de suivi (facultatif)
              <input name="tracking" maxLength={80} placeholder="Ex. TW123456" />
            </label>
          </div>
          {outsideCasa(order) && (
            <p className="muted">Hors Casablanca : TAWSSIL est proposé.</p>
          )}
          <button className="primary" disabled={busy}>
            Remis au livreur → en livraison
          </button>
        </form>
      )}
      {stage === "Expédiée" && (
        <>
          <form
            className="stack"
            onSubmit={form("simpleDeliver", (v) => ({ ...v, result: "delivered" }))}
          >
            <div className="grid2">
              <label>
                Montant encaissé (DH)
                <input
                  name="cash"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={order.amount}
                  required
                />
              </label>
              <label>
                Motif si montant différent
                <input name="reason" maxLength={500} />
              </label>
            </div>
            {courier?.kind === "company" && (
              <p className="muted">
                Frais {courier.name} : {money(courier.fee_per_delivered)} déduits du
                virement.
              </p>
            )}
            <button className="primary" disabled={busy}>
              Livrée et payée
            </button>
          </form>
          <div className="button-row">
            <button className="ghost" onClick={() => setMore(more === "nd" ? null : "nd")}>
              Pas livrée, à repasser
            </button>
            <button className="ghost danger" onClick={() => setMore(more === "ret" ? null : "ret")}>
              Retour (refusée)
            </button>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => run("simpleUnship", { reason: "Remise en « prête à expédier »" })}
            >
              Annuler l’expédition
            </button>
          </div>
          {more === "nd" && (
            <form
              className="stack"
              onSubmit={form("simpleDeliver", (v) => ({ ...v, result: "notDelivered" }))}
            >
              <label>
                Motif
                <input name="reason" required maxLength={500} placeholder="Client absent, téléphone éteint…" />
              </label>
              <button className="primary" disabled={busy}>Enregistrer</button>
            </form>
          )}
          {more === "ret" && (
            <form
              className="stack"
              onSubmit={form("simpleDeliver", (v) => ({ ...v, result: "returned" }))}
            >
              <label>
                Motif du retour
                <input name="reason" required maxLength={500} placeholder="Refusée, injoignable…" />
              </label>
              <button className="primary danger-bg" disabled={busy}>
                Confirmer le retour
              </button>
            </form>
          )}
        </>
      )}
      {stage === "Espèces à remettre" && (
        <form className="stack" onSubmit={form("cash")}>
          <p>
            {flow.courier} doit remettre{" "}
            <strong>
              {money((flow.cashCollected || 0) - (flow.deliveryFee || 0))}
            </strong>
            {flow.deliveryFee ? ` (frais ${money(flow.deliveryFee)} déduits)` : ""}.
          </p>
          <div className="grid2">
            <label>
              Montant reçu (DH)
              <input
                name="cash"
                type="number"
                min="0"
                step="0.01"
                required
                defaultValue={(flow.cashCollected || 0) - (flow.deliveryFee || 0)}
              />
            </label>
            <label>
              Motif d’un écart
              <input name="reason" maxLength={500} />
            </label>
          </div>
          <button className="primary" disabled={busy}>
            Reçu → clôturer
          </button>
          <p className="muted">Plusieurs commandes ? Utilisez Encaissements.</p>
        </form>
      )}
      {stage === "Clôturée" && flow.simple && !flow.settlementId && (flow.cashReceived || 0) > 0 && (
        <div className="stack">
          <p className="muted">
            {money(flow.cashReceived || 0)} reçus de {flow.courier || "livreur"}.
            Argent pas encore remis en réalité ?
          </p>
          <button
            className="ghost"
            disabled={busy}
            onClick={() => run("simpleUncash")}
          >
            Pas encore encaissé → remettre « À encaisser »
          </button>
        </div>
      )}
      {stage === "Retour en cours" && (
        <>
          <form
            className="stack"
            onSubmit={form("simpleReturn", (v) => ({
              ...v,
              resalable: v.resalable === "on",
            }))}
          >
            <label className="check-label">
              <input type="checkbox" name="resalable" defaultChecked /> Pochettes
              en bon état (remises en stock fini)
            </label>
            <label>
              Emplacement de rangement
              <input name="location" defaultValue="Atelier" maxLength={120} />
            </label>
            <button className="primary" disabled={busy}>
              Retour réceptionné → clôturer
            </button>
          </form>
          <form className="stack" onSubmit={form("simpleReship")}>
            <label>
              Ou renvoyer au client — motif
              <input name="reason" required maxLength={500} placeholder="Client rappelé, nouvelle date…" />
            </label>
            <button className="ghost" disabled={busy}>Renvoyer (prête à expédier)</button>
          </form>
        </>
      )}
      {stage === "Annulée" && (
        <details className="danger-zone">
          <summary>Pas une annulation ? Passer en retour</summary>
          <form className="stack" onSubmit={form("cancelToReturn")}>
            <p className="muted">
              Pour une commande expédiée puis refusée ou revenue. Elle passe en « Retour en cours » ;
              la réception du retour se fait ensuite comme d’habitude.
            </p>
            <label>
              Livreur
              <select name="courier" defaultValue={flow.courier || suggested || ""} required>
                <option value="">Choisir</option>
                {active.map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
              </select>
            </label>
            <label>
              Motif du retour
              <input name="reason" required maxLength={500} defaultValue={flow.reason || ""} placeholder="Refusée à la livraison…" />
            </label>
            <button className="primary" disabled={busy}>
              Passer en retour
            </button>
          </form>
        </details>
      )}
      {["À confirmer", "En production", "À livrer"].includes(stage) && (
        <details className="danger-zone">
          <summary>Annuler la commande</summary>
          <form className="stack" onSubmit={form("simpleCancel")}>
            <label>
              Motif
              <input name="reason" required maxLength={500} placeholder="Client a annulé, doublon…" />
            </label>
            {stage === "À livrer" && (
              <label>
                Emplacement des pochettes (remises en stock fini)
                <input name="location" defaultValue="Atelier" maxLength={120} />
              </label>
            )}
            <button className="primary danger-bg" disabled={busy}>
              Annuler la commande
            </button>
          </form>
        </details>
      )}
    </section>
  );
}

function EditForm({
  row,
  items,
  tracking,
  stage,
  linesFree,
  productsEditable,
  busy,
  onCancel,
  onSave,
}: {
  row: Row;
  items: Item[];
  tracking?: string;
  stage: string;
  linesFree: boolean;
  productsEditable: boolean;
  busy: boolean;
  onCancel: () => void;
  onSave: (values: Record<string, unknown>) => void;
}) {
  const { order } = row;
  const catalog = useCatalog();
  const [lines, setLines] = useState<Item[]>(() =>
    items.map((i) => ({
      title: i.title,
      collection: i.collection || "",
      model: i.model === "À préciser" ? "" : i.model,
      type: "2D",
      quantity: i.quantity,
    })),
  );
  const set = (k: number, patch: Partial<Item>) =>
    setLines(lines.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  const collectionFor = useMemo(() => catalog.collectionFor, [catalog]);
  const settled = settledStages.includes(stage);
  const produced = ["À livrer", "Expédiée"].includes(stage);
  const [remake, setRemake] = useState(true);
  const [adjustCash, setAdjustCash] = useState(true);
  return (
    <form
      className="stack edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.currentTarget));
        onSave({
          ...v,
          ...(productsEditable ? { lines } : {}),
          ...(produced ? { remake } : {}),
          ...(settled ? { adjustCash } : {}),
        });
      }}
    >
      <CatalogLists catalog={catalog} />
      <div className="grid2">
        <label>
          Client
          <input name="customer" required defaultValue={order.customer} maxLength={120} />
        </label>
        <label>
          Téléphone
          <input name="phone" type="tel" defaultValue={order.phone || ""} maxLength={40} />
        </label>
        <label>
          Ville
          <input name="city" list="cities" defaultValue={order.city || ""} maxLength={80} />
        </label>
        <label>
          Prix produits (DH)
          <input
            name="subtotal"
            type="number"
            min="1"
            step="0.01"
            required
            defaultValue={order.subtotal ?? order.amount - (order.shippingFee ?? 0)}
          />
        </label>
        <label>
          Livraison (DH)
          <input name="shippingFee" type="number" min="0" step="0.01" defaultValue={order.shippingFee ?? 0} />
        </label>
        {tracking !== undefined && (
          <label>
            N° de suivi (facultatif)
            <input name="tracking" defaultValue={tracking} maxLength={80} placeholder="Ex. TW123456789" />
          </label>
        )}
        {!order.shopifyOrderId && !settled && (
          <label>
            Canal
            <select name="channel" defaultValue={order.channel}>
              <option>WhatsApp</option>
              <option>Vente directe</option>
            </select>
          </label>
        )}
      </div>
      <label>
        Adresse de livraison
        <textarea name="deliveryAddress" required rows={2} maxLength={500} defaultValue={order.deliveryAddress || ""} />
      </label>
      <label>
        Commentaire
        <textarea name="comment" rows={2} maxLength={2000} defaultValue={order.comment || ""} />
      </label>
      <h3>Produits</h3>
      {settled && (
        <p className="muted">
          Commande déjà livrée ou retournée : le stock ne bouge pas.
        </p>
      )}
      {settled && ["Espèces à remettre", "Clôturée"].includes(stage) && (
        <label className="check-line">
          <input type="checkbox" checked={adjustCash} onChange={(e) => setAdjustCash(e.target.checked)} />
          <span>
            Si le prix change, le client a payé le nouveau montant
            {stage === "Clôturée"
              ? " (la différence est comptée comme déjà encaissée)."
              : " (la différence s’ajoute à ce que le livreur doit remettre)."}{" "}
            Décochez pour corriger le prix sans toucher à l’encaissement.
          </span>
        </label>
      )}
      {produced && (
        <label className="check-line">
          <input type="checkbox" checked={remake} onChange={(e) => setRemake(e.target.checked)} />
          <span>
            Refabriquer ce qui change : un nouveau modèle ou une quantité en plus
            consomme les pochettes vierges correspondantes. Décochez pour une
            simple correction d’erreur de saisie.
          </span>
        </label>
      )}
      {lines.map((l, k) => (
        <div className="line-editor" key={k}>
          <label className="span2">
            Design
            <input
              list="designs"
              value={l.title}
              disabled={!productsEditable}
              required
              onChange={(e) => {
                const title = e.target.value;
                const c = collectionFor(title);
                set(k, { title, ...(c ? { collection: c } : {}) });
              }}
            />
          </label>
          <label>
            Collection
            <input
              list="collections"
              value={l.collection || ""}
              disabled={!productsEditable}
              onChange={(e) => set(k, { collection: e.target.value })}
            />
          </label>
          <label>
            Modèle
            <input
              list="models"
              value={l.model}
              disabled={!productsEditable}
              required
              placeholder="iPhone 15 Pro"
              onChange={(e) => set(k, { model: e.target.value })}
            />
          </label>
          <label>
            Qté
            <input
              type="number"
              min="1"
              max="99"
              value={l.quantity}
              disabled={!productsEditable}
              onChange={(e) => set(k, { quantity: Number(e.target.value) })}
            />
          </label>
          {linesFree && lines.length > 1 && (
            <button
              type="button"
              className="textbutton danger"
              onClick={() => setLines(lines.filter((_, j) => j !== k))}
            >
              Retirer
            </button>
          )}
        </div>
      ))}
      {linesFree && (
        <button
          type="button"
          className="smallbutton"
          onClick={() =>
            setLines([
              ...lines,
              { title: "", collection: "", model: "", type: "2D", quantity: 1 },
            ])
          }
        >
          + Ajouter un produit
        </button>
      )}
      <div className="button-row sticky-actions">
        <button className="primary" disabled={busy}>
          Enregistrer les modifications
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
export { ago };

function CourierField({
  current,
  couriers,
  delivered,
  returned,
  amount,
  cash,
  busy,
  onSave,
}: {
  current: string;
  couriers: Courier[];
  delivered: boolean;
  returned: boolean;
  amount: number;
  cash: number;
  busy: boolean;
  onSave: (v: { courier: string; cash?: number }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(current);
  // A company courier deducts its fee: the client paid the full amount.
  const [paid, setPaid] = useState(String(amount));
  const c = couriers.find((x) => x.name === name);
  const fee = c ? Number(delivered ? c.fee_per_delivered : returned ? c.fee_per_return : 0) || 0 : 0;
  if (!editing)
    return (
      <div className="kv">
        <span>Livreur</span>
        <strong>
          {current}{" "}
          <button className="textbutton" onClick={() => setEditing(true)}>
            Changer
          </button>
        </strong>
      </div>
    );
  const net = Number(paid) - fee;
  return (
    <form
      className="kv tracking-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ courier: name, ...(delivered ? { cash: Number(paid) } : {}) });
      }}
    >
      <span>Livreur</span>
      <div className="stack">
        <select value={name} onChange={(e) => setName(e.target.value)}>
          {couriers
            .filter((x) => x.active || x.name === current)
            .map((x) => (
              <option key={x.name}>{x.name}</option>
            ))}
        </select>
        {delivered && (
          <label>
            Payé par le client (DH)
            <input type="number" min="0" step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} />
          </label>
        )}
        {(delivered || returned) && (
          <small className="muted">
            Frais {name} : {fee} DH
            {delivered && Number.isFinite(net) ? ` · à recevoir : ${net} DH` : ""}
            {delivered && cash !== amount ? ` (actuellement enregistré : ${cash} DH encaissés)` : ""}
          </small>
        )}
        <div className="button-row">
          <button className="primary" disabled={busy || name === "" }>
            Enregistrer
          </button>
          <button type="button" className="ghost" onClick={() => { setName(current); setEditing(false); }}>
            Annuler
          </button>
        </div>
      </div>
    </form>
  );
}

function TrackingField({
  value,
  busy,
  onSave,
}: {
  value: string;
  busy: boolean;
  onSave: (tracking: string) => void;
}) {
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <div className="kv">
        <span>N° de suivi</span>
        <strong>
          {value || <span className="muted-inline">Aucun (facultatif)</span>}{" "}
          <button className="textbutton" onClick={() => setEditing(true)}>
            {value ? "Modifier" : "Ajouter"}
          </button>
        </strong>
      </div>
    );
  return (
    <form
      className="kv tracking-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(text);
      }}
    >
      <span>N° de suivi</span>
      <div className="button-row">
        <input
          autoFocus
          value={text}
          maxLength={80}
          placeholder="Ex. TW123456 (laisser vide pour retirer)"
          onChange={(e) => setText(e.target.value)}
        />
        <button className="primary" disabled={busy}>
          Enregistrer
        </button>
        <button type="button" className="ghost" onClick={() => { setText(value); setEditing(false); }}>
          Annuler
        </button>
      </div>
    </form>
  );
}
