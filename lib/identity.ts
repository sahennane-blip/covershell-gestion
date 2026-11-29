import { env } from "cloudflare:workers";

/**
 * Who is calling. Two hosting modes are supported:
 *  - Cloudflare Access (own Cloudflare account): set CF_ACCESS_TEAM_DOMAIN and
 *    CF_ACCESS_AUD. Only a valid, signed Access JWT is trusted; any other
 *    identity header sent by the browser is ignored.
 *  - Legacy ChatGPT Sites / local tests: the platform injects
 *    oai-authenticated-user-* headers.
 * middleware.ts converts a verified Access identity into the same
 * oai-authenticated-user-email header the routes already read, after
 * stripping any client-supplied copy.
 */
type Env = Record<string, string | undefined>;
const vars = () => env as unknown as Env;

export const OWNER_EMAIL = "sahennane@gmail.com";
const operatorsByEmail: Record<string, string> = {
  "sahennane@gmail.com": "Saad",
  "ayman.amezgar@gmail.com": "Ayman",
  "tazzitwael@gmail.com": "Wael",
};


let jwks: { at: number; team: string; keys: JsonWebKey[] } | undefined;
const b64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );

async function accessKeys(team: string, force = false) {
  if (!force && jwks && jwks.team === team && Date.now() - jwks.at < 3600000)
    return jwks.keys;
  const r = await fetch(
    vars().CF_ACCESS_CERTS_URL || `https://${team}/cdn-cgi/access/certs`,
  );
  if (!r.ok) throw Error("Access certs unavailable");
  const body = (await r.json()) as { keys: JsonWebKey[] };
  jwks = { at: Date.now(), team, keys: body.keys };
  return body.keys;
}

async function verifyAccessJwt(token: string, team: string, aud: string) {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  const header = JSON.parse(new TextDecoder().decode(b64(h))) as {
    kid?: string;
    alg?: string;
  };
  if (header.alg !== "RS256") return null;
  const payload = JSON.parse(new TextDecoder().decode(b64(p))) as {
    email?: string;
    sub?: string;
    aud?: string | string[];
    exp?: number;
    iss?: string;
  };
  for (const force of [false, true]) {
    const key = (await accessKeys(team, force)).find(
      (k) => (k as { kid?: string }).kid === header.kid,
    );
    if (!key) continue;
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      b64(s),
      new TextEncoder().encode(h + "." + p),
    );
    if (!valid) return null;
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(aud)) return null;
    if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
    if (payload.iss && payload.iss !== `https://${team}`) return null;
    return payload;
  }
  return null;
}

/**
 * Resolve the signed-in email for Cloudflare Access hosting.
 * Returns undefined when Access is not configured (legacy Sites mode),
 * null when Access is configured but the caller is not authenticated.
 */
export async function accessEmail(headers: Headers) {
  const team = vars().CF_ACCESS_TEAM_DOMAIN;
  const aud = vars().CF_ACCESS_AUD;
  // Deployed on our own Cloudflare account but Access not configured yet: fail closed.
  if (!team && vars().HOSTING === "cloudflare") return null;
  if (!team) return undefined;
  const token =
    headers.get("cf-access-jwt-assertion") ||
    /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(headers.get("cookie") || "")?.[1];
  if (!token || !aud) return null;
  try {
    const claims = await verifyAccessJwt(token, team, aud);
    return claims?.email?.trim().toLowerCase() || null;
  } catch (e) {
    console.error("Access verification failed", e);
    return null;
  }
}

export const operatorFor = (email?: string | null) =>
  (email && operatorsByEmail[email.toLowerCase()]) || null;
