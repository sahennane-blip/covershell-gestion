"use client";
import React, { useEffect, useState } from "react";
import { type StoreCatalog } from "@/lib/store-catalog";
export default function FinishedStockForm({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (values: Record<string, unknown>) => void;
}) {
  const [catalog, setCatalog] = useState<StoreCatalog>({
      products: [],
      collections: [],
    }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [name, setName] = useState(""),
    [collection, setCollection] = useState("");
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/store-catalog", { cache: "no-store" });
      const data = (await r.json()) as StoreCatalog & { error?: string };
      if (!r.ok) throw Error(data.error);
      setCatalog(data);
    } catch (e) {
      setError("Suggestions du catalogue indisponibles : écrivez le nom et la collection à la main.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  // Picking a known product pre-fills its collection; both stay editable.
  const onName = (v: string) => {
    setName(v);
    const p = catalog.products.find((x) => x.title.toLowerCase() === v.trim().toLowerCase());
    if (p) {
      const c = catalog.collections.find((x) => p.collectionIds.includes(x.id));
      setCollection(c?.title || "Hors collection");
    }
  };
  return (
    <>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <button
        className="textbutton"
        type="button"
        disabled={busy || loading}
        onClick={() => void load()}
      >
        Actualiser les produits et collections
      </button>
      {loading && <p className="muted">Chargement des suggestions du catalogue…</p>}
      {(
        <form
          className="entrygrid"
          onSubmit={(e) => {
            e.preventDefault();
            onSave({
              ...Object.fromEntries(new FormData(e.currentTarget)),
              productName: name,
              collectionName: collection,
            });
          }}
        >
          <label>
            Nom de la pochette
            <input
              required
              list="finished-products"
              disabled={busy}
              value={name}
              maxLength={180}
              placeholder="Choisir ou écrire un nom"
              onChange={(e) => onName(e.target.value)}
            />
            <datalist id="finished-products">
              {catalog.products.map((p) => (
                <option key={p.id} value={p.title} />
              ))}
            </datalist>
          </label>
          <label>
            Collection
            <input
              list="finished-collections"
              disabled={busy}
              value={collection}
              maxLength={80}
              placeholder="Choisir ou écrire (vide = Hors collection)"
              onChange={(e) => setCollection(e.target.value)}
            />
            <datalist id="finished-collections">
              {catalog.collections.map((c) => (
                <option key={c.id} value={c.title} />
              ))}
            </datalist>
          </label>
          <label>
            Modèle exact
            <input name="model" required placeholder="iPhone 15 Pro" />
          </label>
          <label>
            Type
            <select name="type" required>
              <option>2D</option>
              <option>3D</option>
            </select>
          </label>
          <label>
            Quantité
            <input name="quantity" type="number" min="1" max="999" required />
          </label>
          <label>
            Emplacement
            <input name="location" required />
          </label>
          <button disabled={busy || !name.trim()} className="primary">
            Enregistrer le stock initial
          </button>
        </form>
      )}
    </>
  );
}
