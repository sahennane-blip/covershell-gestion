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
    [productId, setProductId] = useState(""),
    [collectionId, setCollectionId] = useState("");
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/store-catalog", { cache: "no-store" });
      const data = (await r.json()) as StoreCatalog & { error?: string };
      if (!r.ok) throw Error(data.error);
      setCatalog(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Catalogue indisponible.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const product = catalog.products.find((p) => p.id === productId),
    collections = catalog.collections.filter((c) =>
      product?.collectionIds.includes(c.id),
    );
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
      {loading ? (
        <p className="muted">Chargement du catalogue CoverShell…</p>
      ) : (
        <form
          className="entrygrid"
          onSubmit={(e) => {
            e.preventDefault();
            onSave({
              ...Object.fromEntries(new FormData(e.currentTarget)),
              productId,
              collectionId,
            });
          }}
        >
          <label>
            Produit actif de la boutique
            <select
              required
              disabled={busy || !!error}
              value={productId}
              onChange={(e) => {
                const p = catalog.products.find((p) => p.id === e.target.value);
                setProductId(e.target.value);
                setCollectionId(p?.collectionIds[0] || "none");
              }}
            >
              <option value="">Choisir un produit</option>
              {catalog.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Collection
            <select
              required
              disabled={busy || !product}
              value={collectionId}
              onChange={(e) => setCollectionId(e.target.value)}
            >
              <option value="">Choisir une collection</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
              {product && !collections.length && (
                <option value="none">Hors collection</option>
              )}
            </select>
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
          <button disabled={busy || !!error || !product} className="primary">
            Enregistrer le stock initial
          </button>
        </form>
      )}
    </>
  );
}
