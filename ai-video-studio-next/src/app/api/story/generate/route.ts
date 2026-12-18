import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { modelMatches, ollamaConfig, rateLimited } from "@/lib/providers";
import { POLLINATIONS_TEXT_BASE_URL, pollinationsEnabled, pollinationsTextModel } from "@/lib/pollinations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Input = z.object({
  idea: z.string().trim().min(8).max(3000),
  genre: z.string().max(40).default("Petualangan"),
  duration: z.string().max(40).default("30 detik"),
});

type StoryInput = z.infer<typeof Input>;

function messages(input: StoryInput) {
  return [
    { role: "system", content: "You are a screenwriter. Write in Indonesian. Return a compelling title, concise synopsis, and a screenplay divided into clear scenes with dialogue. Respect the requested genre and duration. Do not add explanations outside the screenplay." },
    { role: "user", content: `Genre: ${input.genre}\nTarget duration: ${input.duration}\nStory idea: ${input.idea}` },
  ];
}

async function readDraft(response: Response): Promise<string> {
  const payload = await response.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null;
  return payload?.choices?.[0]?.message?.content?.trim() || "";
}

async function generateWithPollinations(input: StoryInput) {
  if (!pollinationsEnabled()) {
    return NextResponse.json({ error: "Ollama/provider belum dikonfigurasi dan Pollinations dimatikan oleh POLLINATIONS_ENABLED=false." }, { status: 503 });
  }
  const model = pollinationsTextModel();
  try {
    const response = await fetch(`${POLLINATIONS_TEXT_BASE_URL}/openai`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(90_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, temperature: 0.8, max_tokens: 1200, messages: messages(input) }),
    });
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after") || "45";
      const limited = response.status === 402 || response.status === 429;
      return NextResponse.json(
        { error: limited ? `Pollinations gratis terkena rate limit (HTTP ${response.status}). Tunggu sekitar ${retryAfter} detik lalu coba lagi.` : `Pollinations menolak permintaan (HTTP ${response.status}).` },
        { status: limited ? 429 : 502, headers: limited ? { "Retry-After": retryAfter } : undefined },
      );
    }
    const draft = await readDraft(response);
    if (!draft) return NextResponse.json({ error: "Pollinations tidak menghasilkan naskah yang dapat digunakan." }, { status: 502 });
    return NextResponse.json({ draft, provider: "Pollinations gratis", model, limits: "Tanpa key; satu permintaan pada satu waktu, jeda sekitar 45 detik, maks. 100 balasan/hari per IP." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && error.name === "TimeoutError" ? "Pollinations timeout. Coba lagi nanti." : "Pollinations tidak dapat dijangkau dari server aplikasi." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Content-Type harus application/json." }, { status: 415 });
  if (rateLimited("story-generate", 8)) return NextResponse.json({ error: "Batas sementara delapan permintaan per menit tercapai." }, { status: 429, headers: { "Retry-After": "60" } });
  let raw: unknown;
  try { raw = await request.json(); } catch { return NextResponse.json({ error: "JSON tidak valid." }, { status: 400 }); }
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Ide cerita tidak valid atau terlalu pendek." }, { status: 400 });

  const { baseUrl: base, model, timeoutMs, apiKey } = ollamaConfig();
  if (!base || !model) return generateWithPollinations(parsed.data);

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
      method: "POST",
      signal: controller.signal,
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model, temperature: 0.8, max_tokens: 1200, messages: messages(parsed.data) }),
    });
    if (!response.ok) return NextResponse.json({ error: `Ollama menolak permintaan (HTTP ${response.status}). Periksa model dan koneksi server.` }, { status: 502 });
    const draft = await readDraft(response);
    if (!draft) return NextResponse.json({ error: "Ollama tidak menghasilkan naskah yang dapat digunakan." }, { status: 502 });
    return NextResponse.json({ draft, provider: "Ollama", model });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && error.name === "AbortError" ? "Ollama timeout. Coba model yang lebih kecil atau naikkan OLLAMA_TIMEOUT_MS." : "Ollama tidak dapat dijangkau dari server." }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
