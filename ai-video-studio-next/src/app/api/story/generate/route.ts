import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { modelMatches, ollamaConfig, rateLimited } from "@/lib/providers";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const Input = z.object({ idea: z.string().trim().min(8).max(3000), genre: z.string().max(40).default("Petualangan"), duration: z.string().max(40).default("30 detik") });
export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Content-Type harus application/json." }, { status: 415 });
  if (rateLimited("story-generate", 8)) return NextResponse.json({ error: "Batas sementara delapan permintaan per menit tercapai." }, { status: 429, headers: { "Retry-After": "60" } });
  const { baseUrl: base, model, timeoutMs, apiKey } = ollamaConfig();
  if (!base || !model) return NextResponse.json({ error: "Ollama belum dikonfigurasi. Atur OLLAMA_BASE_URL dan OLLAMA_MODEL di environment server; draf manual tetap bisa digunakan." }, { status: 503 });
  let raw: unknown; try { raw = await request.json(); } catch { return NextResponse.json({ error: "JSON tidak valid." }, { status: 400 }); }
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Ide cerita tidak valid atau terlalu pendek." }, { status: 400 });
  try {
    const tags = await fetch(`${base}/api/tags`, { cache: "no-store", signal: AbortSignal.timeout(4_000), headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined });
    if (!tags.ok) return NextResponse.json({ error: `Ollama terjangkau tetapi pemeriksaan model gagal (HTTP ${tags.status}).` }, { status: 502 });
    const payload = await tags.json().catch(() => null) as { models?: { name?: string; model?: string }[] } | null;
    const installed = (payload?.models || []).some((item) => modelMatches(item.name || item.model || "", model));
    if (!installed) return NextResponse.json({ error: `Model Ollama ${model} belum terpasang. Jalankan: ollama pull ${model}` }, { status: 503 });
  } catch {
    return NextResponse.json({ error: "Ollama tidak dapat dijangkau dari server aplikasi. Periksa OLLAMA_BASE_URL; localhost hanya bekerja bila Ollama berada di mesin/container jaringan yang sama." }, { status: 502 });
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST", signal: controller.signal, cache: "no-store",
      headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model, temperature: 0.8, max_tokens: 1200, messages: [
        { role: "system", content: "You are a screenwriter. Write in Indonesian. Return a compelling title, concise synopsis, and a screenplay divided into clear scenes with dialogue. Respect the requested genre and duration. Do not add explanations outside the screenplay." },
        { role: "user", content: `Genre: ${parsed.data.genre}\nTarget duration: ${parsed.data.duration}\nStory idea: ${parsed.data.idea}` },
      ] }),
    });
    if (!response.ok) return NextResponse.json({ error: `Ollama menolak permintaan (HTTP ${response.status}). Periksa model dan koneksi server.` }, { status: 502 });
    const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
    const text = payload.choices?.[0]?.message?.content?.trim();
    if (!text) return NextResponse.json({ error: "Ollama tidak menghasilkan naskah yang dapat digunakan." }, { status: 502 });
    return NextResponse.json({ draft: text });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && error.name === "AbortError" ? "Ollama timeout. Coba model yang lebih kecil atau naikkan OLLAMA_TIMEOUT_MS." : "Ollama tidak dapat dijangkau dari server." }, { status: 502 });
  } finally { clearTimeout(timeout); }
}
