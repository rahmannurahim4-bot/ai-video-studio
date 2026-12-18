import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const user = await readSession(request);
  return NextResponse.json({ authenticated: Boolean(user), user: user ? { name: user.name, email: user.email } : null }, { headers: { "Cache-Control": "no-store" } });
}
export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set("webdev_app_session", "", { httpOnly: true, secure: true, sameSite: "none", path: "/", maxAge: 0 });
  return response;
}
