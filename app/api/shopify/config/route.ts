import { NextRequest } from "next/server";
import { env } from "cloudflare:workers";
import { gatewaySettings } from "@/lib/shopify-import";
export const dynamic = "force-dynamic";
const owner = (req: NextRequest) => {
  const id = (env as unknown as Record<string, string>)
    .COVERSHELL_OWNER_USER_ID;
  const userId = req.headers.get("oai-authenticated-user-id");
  const email = req.headers
    .get("oai-authenticated-user-email")
    ?.trim()
    .toLowerCase();
  return (!!id && !!userId && userId === id) || email === "sahennane@gmail.com";
};
export async function GET(req: NextRequest) {
  if (!owner(req)) return new Response(null, { status: 403 });
  const { url, token } = gatewaySettings();
  if (!url || !token) return Response.json({ ready: false });
  try {
    const r = await fetch(url + "/api/config", {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!r.ok) return Response.json({ ready: false });
    const x = (await r.json()) as { configured: boolean };
    return Response.json({
      ready: true,
      configured: x.configured,
      webhookUrl: url + "/api/webhooks/shopify",
    });
  } catch {
    return Response.json({ ready: false });
  }
}
export async function POST(req: NextRequest) {
  if (!owner(req)) return new Response(null, { status: 403 });
  const { url, token } = gatewaySettings();
  if (!url || !token)
    return Response.json({ error: "Passerelle indisponible" }, { status: 503 });
  const { secret } = (await req.json()) as { secret?: string };
  if (typeof secret !== "string" || secret.trim().length < 16)
    return Response.json({ error: "Clé invalide" }, { status: 400 });
  const r = await fetch(url + "/api/config", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ secret }),
  });
  return Response.json({ configured: r.ok }, { status: r.ok ? 200 : 503 });
}
