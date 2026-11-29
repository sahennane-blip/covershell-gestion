import { NextRequest, NextResponse } from "next/server";
import { accessEmail } from "@/lib/identity";

// Public machine endpoints that authenticate themselves (HMAC).
const PUBLIC = ["/api/shopify/webhook"];

export async function middleware(req: NextRequest) {
  const email = await accessEmail(req.headers);
  // Legacy ChatGPT Sites hosting: identity headers come from the platform.
  if (email === undefined) return NextResponse.next();
  const headers = new Headers(req.headers);
  for (const name of [...headers.keys()])
    if (name.startsWith("oai-authenticated-user-")) headers.delete(name);
  if (email) {
    headers.set("oai-authenticated-user-email", email);
    headers.set("oai-authenticated-user-id", "access:" + email);
  } else if (!PUBLIC.includes(req.nextUrl.pathname)) {
    return new NextResponse("Connexion requise.", { status: 401 });
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/|favicon|covershell-logo).*)"],
};
