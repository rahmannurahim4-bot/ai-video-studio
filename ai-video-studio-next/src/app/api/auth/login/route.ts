import { NextRequest, NextResponse } from "next/server";
import { isSecureOrigin } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const portal = process.env.MANUS_OAUTH_PORTAL_URL;
  const appId = process.env.MANUS_PROJECT_ID;
  if (!portal || !appId) return NextResponse.json({ error: "Login Manus belum dikonfigurasi pada server." }, { status: 503 });
  const referer = request.headers.get("referer");
  if (!referer) return NextResponse.json({ error: "Mulai login dari halaman aplikasi agar origin callback dapat diverifikasi." }, { status: 400 });
  let origin: URL;
  try { origin = new URL(referer); } catch { return NextResponse.json({ error: "Referer tidak valid." }, { status: 400 }); }
  if (!isSecureOrigin(origin)) return NextResponse.json({ error: "Origin login harus HTTPS (atau localhost untuk pengembangan)." }, { status: 400 });
  const redirectUri = new URL("/api/auth/callback", origin).toString();
  const stateValue = Buffer.from(JSON.stringify({ redirectUri, nonce: crypto.randomUUID() })).toString("base64url");
  const authorize = new URL("/app-auth", portal);
  authorize.searchParams.set("appId", appId);
  authorize.searchParams.set("redirectUri", redirectUri);
  authorize.searchParams.set("state", stateValue);
  authorize.searchParams.set("responseType", "code");
  const response = NextResponse.redirect(authorize);
  response.cookies.set("aiv_oauth_state", stateValue, { httpOnly: true, secure: origin.protocol === "https:", sameSite: origin.protocol === "https:" ? "none" : "lax", path: "/api/auth", maxAge: 600 });
  return response;
}
