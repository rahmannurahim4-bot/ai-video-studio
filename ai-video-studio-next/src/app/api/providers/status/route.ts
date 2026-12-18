import { NextResponse } from "next/server";
import { getProviderStatuses } from "@/lib/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const providers = await getProviderStatuses();
  return NextResponse.json(
    { providers, checkedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
