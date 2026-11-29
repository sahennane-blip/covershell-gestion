"use client";
import React, { useEffect, useState } from "react";
import type { StoreCatalog } from "@/lib/store-catalog";
import { labelKey } from "@/lib/workflow";

const MODELS = Array.from({ length: 8 }, (_, i) => i + 11).flatMap((n) => [
  `iPhone ${n}`,
  ...(n >= 12 && n <= 13 ? [`iPhone ${n} mini`] : []),
  ...(n >= 14 && n !== 17 ? [`iPhone ${n} Plus`] : []),
  ...(n === 17 ? ["iPhone Air"] : []),
  `iPhone ${n} Pro`,
  `iPhone ${n} Pro Max`,
]);
const CITIES = [
  "Casablanca",
  "Rabat",
  "Salé",
  "Témara",
  "Mohammédia",
  "Marrakech",
  "Fès",
  "Meknès",
  "Tanger",
  "Tétouan",
  "Agadir",
  "Oujda",
  "Kénitra",
  "El Jadida",
  "Settat",
  "Berrechid",
  "Béni Mellal",
  "Nador",
  "Safi",
  "Laâyoune",
];
const GENERIC =
  /^(all|tous|toutes|home|accueil|frontpage|best|nouveau|new|promo|sale|black)/i;

let cache: Promise<StoreCatalog> | null = null;
function load() {
  cache ||= fetch("/api/store-catalog")
    .then((r) => (r.ok ? (r.json() as Promise<StoreCatalog>) : null))
    .then((d) => d || { products: [], collections: [] })
    .catch(() => {
      cache = null;
      return { products: [], collections: [] };
    });
  return cache;
}

export type Catalog = {
  designs: string[];
  collections: string[];
  collectionFor: (title: string) => string | undefined;
};
export function useCatalog(): Catalog {
  const [data, setData] = useState<StoreCatalog>({
    products: [],
    collections: [],
  });
  useEffect(() => {
    let alive = true;
    void load().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);
  const names = new Map(data.collections.map((c) => [c.id, c.title]));
  const byTitle = new Map(
    data.products.map((p) => [
      labelKey(p.title),
      p.collectionIds
        .map((id) => names.get(id) || "")
        .find((t) => t && !GENERIC.test(t)),
    ]),
  );
  return {
    designs: data.products.map((p) => p.title),
    collections: [
      ...data.collections.map((c) => c.title).filter((t) => !GENERIC.test(t)),
      "Personnalisée",
      "Hors collection",
    ],
    collectionFor: (title) => byTitle.get(labelKey(title)) || undefined,
  };
}

/** Shared <datalist>s for design, collection, model and city inputs. */
export function CatalogLists({ catalog }: { catalog: Catalog }) {
  return (
    <>
      <datalist id="designs">
        {catalog.designs.map((d) => (
          <option key={d} value={d} />
        ))}
        <option value="Photo personnalisée" />
      </datalist>
      <datalist id="collections">
        {[...new Set(catalog.collections)].map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="models">
        {MODELS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <datalist id="cities">
        {CITIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </>
  );
}
