import { NextRequest, NextResponse } from "next/server";
import { signSession, type StudioUser } from "@/lib/auth";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const boundState = request.cookies.get("aiv_oauth_state")?.value;
  if (!state || !code || !boundState || state !== boundState) return NextResponse.json({ error: "Login kedaluwarsa atau state tidak cocok. Silakan mulai ulang." }, { status: 400 });
  let stateData: { redirectUri: string; nonce: string };
  try { stateData = JSON.parse(Buffer.from(state, "base64url").toString("utf8")) as typeof stateData; } catch { return NextResponse.json({ error: "State login tidak valid." }, { status: 400 }); }
  let redirect: URL;
  try { redirect = new URL(stateData.redirectUri); } catch { return NextResponse.json({ error: "Callback tidak valid." }, { status: 400 }); }
  if (!stateData.nonce || redirect.pathname !== "/api/auth/callback" || !(redirect.protocol === "https:" || (redirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(redirect.hostname)))) return NextResponse.json({ error: "Callback tidak diizinkan." }, { status: 400 });
  const api = process.env.MANUS_OAUTH_API_URL;
  const appId = process.env.MANUS_PROJECT_ID;
  if (!api || !appId) return NextResponse.json({ error: "OAuth Manus belum tersedia pada server." }, { status: 503 });
  try {
    const exchange = await fetch(`${api.replace(/\/$/, "")}/webdev.v1.WebDevAuthPublicService/ExchangeToken`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: appId, grantType: "authorization_code", code, redirectUri: redirect.toString() }), cache: "no-store" });
    if (!exchange.ok) return NextResponse.json({ error: "Pertukaran token login gagal. Silakan coba lagi." }, { status: 502 });
    const tokenData = await exchange.json() as { accessToken?: string };
    if (!tokenData.accessToken) return NextResponse.json({ error: "Provider login tidak mengembalikan token akses." }, { status: 502 });
    const info = await fetch(`${api.replace(/\/$/, "")}/webdev.v1.WebDevAuthPublicService/GetUserInfo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accessToken: tokenData.accessToken }), cache: "no-store" });
    if (!info.ok) return NextResponse.json({ error: "Identitas akun tidak dapat diverifikasi." }, { status: 502 });
    const profile = await info.json() as { openId?: string; name?: string; email?: string };
    if (!profile.openId) return NextResponse.json({ error: "Identitas akun tidak valid." }, { status: 502 });
    const user: StudioUser = { openId: profile.openId, name: profile.name || "Kreator", email: profile.email || null };
    const jwt = await signSession(user);
    const response = NextResponse.redirect(new URL("/", redirect));
    response.cookies.set("webdev_app_session", jwt, { httpOnly: true, secure: redirect.protocol === "https:", sameSite: redirect.protocol === "https:" ? "none" : "lax", path: "/", maxAge: 7 * 24 * 60 * 60 });
    response.cookies.set("aiv_oauth_state", "", { httpOnly: true, secure: redirect.protocol === "https:", sameSite: redirect.protocol === "https:" ? "none" : "lax", path: "/api/auth", maxAge: 0 });
    return response;
  } catch {
    return NextResponse.json({ error: "Layanan login tidak dapat dijangkau. Coba lagi beberapa saat." }, { status: 502 });
  }
}
