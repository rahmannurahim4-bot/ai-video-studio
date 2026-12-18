import "server-only";
import { jwtVerify, SignJWT } from "jose";
import type { NextRequest } from "next/server";

export interface StudioUser { openId: string; name: string; email: string | null; }
export async function readSession(request: NextRequest): Promise<StudioUser | null> {
  const token = request.cookies.get("webdev_app_session")?.value;
  const secret = process.env.MANUS_JWT_SECRET;
  const appId = process.env.MANUS_PROJECT_ID;
  if (!token || !secret || !appId) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] });
    const openId = typeof payload.openId === "string" ? payload.openId : typeof payload.sub === "string" ? payload.sub : "";
    if (!openId || payload.appId !== appId) return null;
    return { openId, name: typeof payload.name === "string" ? payload.name : "Kreator", email: typeof payload.email === "string" ? payload.email : null };
  } catch { return null; }
}

export async function signSession(user: StudioUser): Promise<string> {
  const secret = process.env.MANUS_JWT_SECRET;
  const appId = process.env.MANUS_PROJECT_ID;
  if (!secret || !appId) throw new Error("oauth_not_configured");
  return new SignJWT({ appId, openId: user.openId, name: user.name, email: user.email })
    .setProtectedHeader({ alg: "HS256" }).setSubject(user.openId).setIssuedAt().setExpirationTime("7d").sign(new TextEncoder().encode(secret));
}

export function isSecureOrigin(origin: URL): boolean {
  return origin.protocol === "https:" || (origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname));
}
