import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { storeCatalog } from "@/lib/store-catalog";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return NextResponse.json(
      await storeCatalog(
        (env as unknown as Record<string, string>).SHOPIFY_CATALOG_BASE_URL ||
          undefined,
      ),
    );
  } catch (e) {
    console.error("Store catalog failed: " + String(e));
    return NextResponse.json(
      {
        error:
          "Impossible de charger les produits et collections de la boutique. Réessayez.",
      },
      { status: 503 },
    );
  }
}
