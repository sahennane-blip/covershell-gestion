"use client";
import React, { useState } from "react";
import { X } from "lucide-react";
import { useCatalog, CatalogLists } from "./catalog";
import { isCasablanca } from "@/lib/workflow";
import { OUTSIDE_CASA_FEE } from "@/lib/whatsapp";

type Line = {
  title: string;
  collection: string;
  model: string;
  type: string;
  quantity: number;
};
const blank = (): Line => ({
  title: "",
  collection: "",
  model: "",
  type: "2D",
  quantity: 1,
});

/** Quick manual order (WhatsApp / direct sale), usable on phone. */
export default function NewOrder({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (reference: string) => void;
}) {
  const catalog = useCatalog();
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [city, setCity] = useState("");
  const [subtotal, setSubtotal] = useState("");
  const [fee, setFee] = useState<string | null>(null);
  const autoFee = city.trim() && !isCasablanca(city) ? OUTSIDE_CASA_FEE : 0;
  const shipping = fee ?? String(autoFee);
  const total = (Number(subtotal) || 0) + (Number(shipping) || 0);
  const [error, setError] = useState("");
  const set = (k: number, patch: Partial<Line>) =>
    setLines(lines.map((l, j) => (j === k ? { ...l, ...patch } : l)));

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const v = Object.fromEntries(new FormData(e.currentTarget));
    const [first, ...rest] = lines.map((l) => ({
      ...l,
      collection: l.collection || "Hors collection",
    }));
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "orders",
          ...v,
          design: first.title,
          collection: first.collection,
          model: first.model,
          type: first.type,
          quantity: first.quantity,
          extraItems: JSON.stringify(rest),
          subtotal,
          shippingFee: shipping,
        }),
      });
      const d = (await r.json()) as { reference?: string; error?: string };
      if (!r.ok) throw Error(d.error || "Enregistrement impossible.");
      onCreated(d.reference || "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Enregistrement impossible.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-label="Nouvelle commande"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="drawer-head">
          <h2>Nouvelle commande</h2>
          <button className="iconbutton" onClick={onClose} aria-label="Fermer">
            <X size={20} />
          </button>
        </header>
        <form className="drawer-body stack edit-form" onSubmit={submit}>
          <CatalogLists catalog={catalog} />
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <div className="segmented">
            {["WhatsApp", "Vente directe"].map((c, i) => (
              <label key={c}>
                <input
                  type="radio"
                  name="channel"
                  value={c}
                  defaultChecked={i === 0}
                />
                <span>{c}</span>
              </label>
            ))}
          </div>
          <div className="grid2">
            <label>
              Client
              <input name="customer" required maxLength={120} autoFocus />
            </label>
            <label>
              Téléphone
              <input
                name="phone"
                type="tel"
                required
                maxLength={40}
                placeholder="06… ou +212…"
              />
            </label>
            <label>
              Ville
              <input
                name="city"
                list="cities"
                required
                maxLength={80}
                placeholder="Casablanca"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </label>
            <label>
              Prix produits (DH)
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={subtotal}
                onChange={(e) => setSubtotal(e.target.value)}
              />
            </label>
            <label>
              Livraison (DH){fee === null && city.trim() ? (autoFee ? " · hors Casa" : " · Casa, incluse") : ""}
              <input
                type="number"
                min="0"
                step="0.01"
                value={shipping}
                onChange={(e) => setFee(e.target.value)}
              />
            </label>
            <div className="total-line">
              Total à encaisser : <strong>{total.toLocaleString("fr-MA")} DH</strong>
            </div>
          </div>
          <label>
            Adresse de livraison
            <textarea
              name="deliveryAddress"
              required
              rows={2}
              maxLength={500}
              placeholder="Rue, quartier, repères"
            />
          </label>
          <h3>Produits</h3>
          {lines.map((l, k) => (
            <div className="line-editor" key={k}>
              <label className="span2">
                Design
                <input
                  list="designs"
                  required
                  value={l.title}
                  onChange={(e) => {
                    const title = e.target.value;
                    const c = catalog.collectionFor(title);
                    set(k, { title, ...(c ? { collection: c } : {}) });
                  }}
                />
              </label>
              <label>
                Collection
                <input
                  list="collections"
                  value={l.collection}
                  placeholder="Auto"
                  onChange={(e) => set(k, { collection: e.target.value })}
                />
              </label>
              <label>
                Modèle
                <input
                  list="models"
                  required
                  value={l.model}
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
                  onChange={(e) => set(k, { quantity: Number(e.target.value) })}
                />
              </label>
              {lines.length > 1 && (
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
          <button
            type="button"
            className="smallbutton"
            onClick={() => setLines([...lines, blank()])}
          >
            + Ajouter un produit
          </button>
          <label>
            Commentaire (facultatif)
            <textarea name="comment" rows={2} maxLength={2000} />
          </label>
          <div className="button-row sticky-actions">
            <button className="primary" disabled={busy}>
              {busy ? "Enregistrement…" : "Créer la commande"}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
