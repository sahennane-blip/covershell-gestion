export type StoreProduct = {
  id: string;
  title: string;
  collectionIds: string[];
};
export type StoreCollection = { id: string; title: string };
export type StoreCatalog = {
  products: StoreProduct[];
  collections: StoreCollection[];
};
let cached: { at: number; data: StoreCatalog } | undefined;
let pending: Promise<StoreCatalog> | undefined;
async function pages(
  path: string,
  key: "products" | "collections",
  base: string,
) {
  const all: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await fetch(base + path + "?limit=250&page=" + page, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; CoverShellOperations/1.0)",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok)
      throw Error(
        "Catalogue boutique indisponible : HTTP " + r.status + " pour " + path,
      );
    const data = (await r.json()) as any;
    if (!Array.isArray(data[key])) throw Error("Réponse catalogue invalide.");
    all.push(...data[key]);
    if (data[key].length < 250) return all;
  }
  throw Error("Catalogue trop volumineux pour être chargé intégralement.");
}
export async function storeCatalog(
  base = "https://covershell.store",
): Promise<StoreCatalog> {
  if (cached && Date.now() - cached.at < 60000) return cached.data;
  if (pending) return pending;
  pending = (async () => {
    const [products, collections] = await Promise.all([
      pages("/products.json", "products", base),
      pages("/collections.json", "collections", base),
    ]);
    const listed = products
      .filter((p) => p.published_at)
      .map((p) => ({
        id: String(p.id),
        title: String(p.title),
        collectionIds: [] as string[],
      }));
    const byId = new Map(listed.map((p) => [p.id, p]));
    // Four concurrent collection reads keep Workers connection usage bounded.
    for (let start = 0; start < collections.length; start += 4)
      await Promise.all(
        collections.slice(start, start + 4).map(async (c) => {
          if (!/^[a-z0-9-]+$/.test(c.handle))
            throw Error("Collection invalide.");
          for (const p of await pages(
            "/collections/" + c.handle + "/products.json",
            "products",
            base,
          ))
            byId.get(String(p.id))?.collectionIds.push(String(c.id));
        }),
      );
    const data = {
      products: listed.sort((a, b) => a.title.localeCompare(b.title)),
      collections: collections
        .map((c) => ({ id: String(c.id), title: String(c.title) }))
        .sort((a, b) => a.title.localeCompare(b.title)),
    };
    cached = { at: Date.now(), data };
    return data;
  })();
  try {
    return await pending;
  } finally {
    pending = undefined;
  }
}
