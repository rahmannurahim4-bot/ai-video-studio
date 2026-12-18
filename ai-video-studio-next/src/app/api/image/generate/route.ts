import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimited } from "@/lib/providers";
import { POLLINATIONS_IMAGE_BASE_URL, pollinationsEnabled, pollinationsImageSize } from "@/lib/pollinations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Input = z.object({
  prompt: z.string().trim().min(3).max(1500),
  ratio: z.enum(["16:9", "9:16", "1:1"]).default("9:16"),
  seed: z.number().int().min(0).max(2_147_483_647).optional(),
});

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Content-Type harus application/json." }, { status: 415 });
  if (!pollinationsEnabled()) return NextResponse.json({ error: "Pollinations dimatikan oleh POLLINATIONS_ENABLED=false." }, { status: 503 });
  if (rateLimited("pollinations-image", 1, 45_000)) {
    return NextResponse.json({ error: "Pollinations gratis membatasi gambar sekitar satu per 45 detik per IP. Tunggu lalu coba lagi." }, { status: 429, headers: { "Retry-After": "45" } });
  }
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Prompt gambar tidak valid atau terlalu panjang." }, { status: 400 });

  const { width, height } = pollinationsImageSize(parsed.data.ratio);
  const seed = parsed.data.seed ?? Math.floor(Math.random() * 2_147_483_647);
  const url = `${POLLINATIONS_IMAGE_BASE_URL}/prompt/${encodeURIComponent(parsed.data.prompt)}?width=${width}&height=${height}&seed=${seed}&safe=true&model=sana`;
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(120_000) });
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after") || "45";
      const limited = response.status === 402 || response.status === 429;
      return NextResponse.json(
        { error: limited ? `Pollinations gambar terkena rate limit (HTTP ${response.status}). Tunggu sekitar ${retryAfter} detik.` : `Pollinations gambar menolak permintaan (HTTP ${response.status}).` },
        { status: limited ? 429 : 502, headers: limited ? { "Retry-After": retryAfter } : undefined },
      );
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) return NextResponse.json({ error: "Pollinations tidak mengembalikan gambar." }, { status: 502 });
    const image = Buffer.from(await response.arrayBuffer());
    if (!image.length || image.length > 10 * 1024 * 1024) return NextResponse.json({ error: "Gambar Pollinations kosong atau terlalu besar." }, { status: 502 });
    return new NextResponse(new Uint8Array(image), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Provider": "Pollinations Classic",
        "X-Seed": String(seed),
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && error.name === "TimeoutError" ? "Pollinations gambar timeout. Coba lagi nanti." : "Pollinations gambar tidak dapat dijangkau." }, { status: 502 });
  }
}
