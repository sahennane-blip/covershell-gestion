"use client";
import React, { useState } from "react";
import { Plus } from "lucide-react";
import { useCatalog, CatalogLists } from "./catalog";
import { money, type Row } from "./shared";
import type { Ops } from "./use-ops";

/** Add another product to an open order (any stage before delivery). */
export default function AddProduct({ row, ops }: { row: Row; ops: Ops }) {
  const { flow, stage } = row;
  const catalog = useCatalog();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [collection, setCollection] = useState("");
  const [model, setModel] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [paid, setPaid] = useState("");
  const [consume, setConsume] = useState(true);
  if (!flow) return null;
  const produced = ["À livrer", "Expédiée"].includes(stage);
  const delivered = ["Espèces à remettre", "Clôturée"].includes(stage);
  const total = Number(price) * quantity;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await ops.act(flow, "addProduct", {
        title,
        collection,
        model,
        quantity,
        unitPrice: price,
        ...(delivered ? { paid: paid === "" ? total : Number(paid), consume } : {}),
      });
      setOpen(false);
      setTitle("");
      setCollection("");
      setModel("");
      setQuantity(1);
      setPrice("");
      setPaid("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ajout impossible.");
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <button className="smallbutton add-product-btn" onClick={() => setOpen(true)}>
        <Plus size={15} /> Ajouter un produit
      </button>
    );
  return (
    <form className="stack add-product" onSubmit={submit}>
      <CatalogLists catalog={catalog} />
      <div className="line-editor">
        <label>
          Design
          <input
            list="designs"
            required
            autoFocus
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              const c = catalog.collectionFor(e.target.value);
              if (c) setCollection(c);
            }}
          />
        </label>
        <label>
          Collection
          <input list="collections" value={collection} placeholder="Auto" onChange={(e) => setCollection(e.target.value)} />
        </label>
        <label>
          Modèle
          <input list="models" required value={model} placeholder="iPhone 15 Pro" onChange={(e) => setModel(e.target.value)} />
        </label>
        <label>
          Qté
          <input type="number" min="1" max="99" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
        </label>
        <label>
          Prix unitaire (DH)
          <input type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
      </div>
      {produced && (
        <p className="muted">
          Commande déjà emballée : la pochette est prise dans le stock maintenant
          (stock fini si disponible, sinon une pochette vierge).
        </p>
      )}
      {delivered && (
        <>
          <label>
            Payé par le client pour ce produit (DH)
            <input
              type="number"
              min="0"
              step="0.01"
              value={paid}
              placeholder={Number.isFinite(total) ? String(total) : ""}
              onChange={(e) => setPaid(e.target.value)}
            />
          </label>
          <p className="muted">
            {stage === "Clôturée"
              ? "Commande clôturée : ce montant est compté comme déjà encaissé."
              : "Commande livrée : ce montant s’ajoute à ce que le livreur doit remettre."}
          </p>
          <label className="check-line">
            <input type="checkbox" checked={consume} onChange={(e) => setConsume(e.target.checked)} />
            <span>Retirer la pochette du stock (décochez si le stock a déjà été compté)</span>
          </label>
        </>
      )}
      {error && <p className="alert">{error}</p>}
      <div className="button-row">
        <button className="primary" disabled={busy}>
          {busy ? "Ajout…" : `Ajouter${price ? " · +" + money(Number(price) * quantity) : ""}`}
        </button>
        <button type="button" className="ghost" onClick={() => setOpen(false)}>
          Annuler
        </button>
      </div>
    </form>
  );
}
