import "server-only";
import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { promisify } from "node:util";
import { POLLINATIONS_IMAGE_BASE_URL, POLLINATIONS_TEXT_BASE_URL, pollinationsEnabled, pollinationsTextModel } from "./pollinations";

const execFileAsync = promisify(execFile);

export type ProviderStatus = {
  id: "ollama" | "pollinations-image" | "comfyui" | "speech" | "ffmpeg";
  mode?: "server" | "free-api" | "browser" | "client";
  name: string;
  /** True only when the feature can actually be used, not merely configured. */
  configured: boolean;
  reachable?: boolean;
  endpointConfigured?: boolean;
  workflowConfigured?: boolean;
  detail?: string;
  setup: string;
};

export function cleanBaseUrl(value: string | undefined): string {
  return (value || "").trim().replace(/\/+$/, "").replace(/\/v1$/, "");
}

/** Separate provider server (provider-server/): one URL + token fronts
 * Ollama, Piper TTS, FFmpeg render, and ComfyUI status for serverless hosts. */
export function providerServerConfig() {
  return {
    baseUrl: cleanBaseUrl(process.env.PROVIDER_SERVER_URL),
    token: (process.env.PROVIDER_TOKEN || "").trim(),
  };
}

export function providerAuthHeaders(): Record<string, string> {
  const { token } = providerServerConfig();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function ollamaConfig() {
  const provider = providerServerConfig();
  return {
    baseUrl: cleanBaseUrl(process.env.OLLAMA_BASE_URL) || provider.baseUrl,
    model: (process.env.OLLAMA_MODEL || (provider.baseUrl ? "qwen2.5:1.5b" : "")).trim(),
    apiKey: (process.env.OLLAMA_API_KEY || provider.token).trim(),
    timeoutMs: Math.min(300_000, Math.max(5_000, Number(process.env.OLLAMA_TIMEOUT_MS) || 120_000)),
  };
}

export function modelMatches(installed: string, requested: string): boolean {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/:latest$/, "");
  return normalize(installed) === normalize(requested);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}


async function pollinationsTextStatus(): Promise<ProviderStatus> {
  const model = pollinationsTextModel();
  const base: ProviderStatus = {
    id: "ollama",
    name: "Pollinations gratis · teks",
    configured: false,
    reachable: false,
    endpointConfigured: true,
    mode: "free-api",
    detail: "Provider gratis tanpa key belum terjangkau.",
    setup: "Default gratis tanpa server/kartu/key memakai Pollinations Classic. Batas anonim: satu permintaan teks pada satu waktu, jeda sekitar 45 detik, maks. 100 balasan/hari per IP, best-effort tanpa jaminan uptime. Atur POLLINATIONS_ENABLED=false untuk mematikan, atau konfigurasi Ollama/provider untuk menggantikannya.",
  };
  if (!pollinationsEnabled()) {
    return { ...base, endpointConfigured: false, detail: "Pollinations dimatikan oleh POLLINATIONS_ENABLED=false.", setup: "Aktifkan kembali dengan POLLINATIONS_ENABLED=true, atau konfigurasi Ollama/provider server." };
  }
  try {
    const response = await fetchWithTimeout(`${POLLINATIONS_TEXT_BASE_URL}/models`, { method: "GET" }, 5_000);
    if (!response.ok) return { ...base, reachable: true, detail: `Pollinations menjawab HTTP ${response.status}; generasi mungkin terkena rate limit.`, setup: `${base.setup} Status katalog saat ini HTTP ${response.status}.` };
    const payload = await response.json().catch(() => null) as unknown;
    const names = Array.isArray(payload)
      ? payload.flatMap((item) => typeof item === "string" ? [item] : item && typeof item === "object" ? [String((item as { name?: unknown }).name || ""), ...((Array.isArray((item as { aliases?: unknown }).aliases) ? (item as { aliases: unknown[] }).aliases.map(String) : []))] : [])
      : [];
    const available = names.length === 0 || names.some((name) => modelMatches(name, model));
    return {
      ...base,
      reachable: true,
      configured: available,
      detail: available ? `Aktif terbatas: model ${model}, tanpa key, rate limit per IP.` : `Model ${model} tidak ada di katalog gratis saat ini.`,
      setup: available ? base.setup : `Katalog Pollinations Classic berubah dan model ${model} tidak tersedia. Periksa POLLINATIONS_TEXT_MODEL atau konfigurasi Ollama/provider.`,
    };
  } catch {
    return base;
  }
}

async function pollinationsImageStatus(): Promise<ProviderStatus> {
  const base: ProviderStatus = {
    id: "pollinations-image",
    name: "Pollinations gratis · gambar",
    configured: false,
    reachable: false,
    endpointConfigured: true,
    mode: "free-api",
    detail: "Provider gambar gratis tanpa key belum terjangkau.",
    setup: "Gambar referensi memakai Pollinations Classic tanpa key/server/kartu. Batas anonim: satu gambar pada satu waktu, jeda sekitar 45 detik, area maks. 768×768, JPEG dengan logo kecil Pollinations, hasil dapat di-cache publik oleh URL, best-effort. Ini bukan ComfyUI/video.",
  };
  if (!pollinationsEnabled()) return { ...base, endpointConfigured: false, detail: "Pollinations dimatikan oleh POLLINATIONS_ENABLED=false." };
  try {
    const response = await fetchWithTimeout(`${POLLINATIONS_IMAGE_BASE_URL}/models`, { method: "GET" }, 5_000);
    return {
      ...base,
      reachable: response.ok,
      configured: response.ok,
      detail: response.ok ? "Aktif terbatas: gambar referensi tanpa key, rate limit per IP." : `Pollinations gambar menjawab HTTP ${response.status}.`,
    };
  } catch {
    return base;
  }
}

async function ollamaStatus(): Promise<ProviderStatus> {
  const { baseUrl, model, apiKey } = ollamaConfig();
  const base: ProviderStatus = {
    id: "ollama",
    name: "Ollama · teks",
    configured: false,
    reachable: false,
    endpointConfigured: Boolean(baseUrl && model),
    setup: "Jalankan Ollama di server/VPS yang sama, pull model kecil (mis. qwen2.5:1.5b), lalu atur OLLAMA_BASE_URL dan OLLAMA_MODEL di environment server. Jangan expose port Ollama langsung ke publik.",
  };
  if (!baseUrl || !model) return pollinationsTextStatus();
  try {
    const response = await fetchWithTimeout(`${baseUrl}/api/tags`, {
      method: "GET",
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
    }, 4_000);
    if (!response.ok) return { ...base, reachable: true, detail: `Endpoint menjawab HTTP ${response.status}.`, setup: `Ollama terjangkau tetapi /api/tags menjawab HTTP ${response.status}. Periksa reverse proxy dan versi Ollama.` };
    const payload = (await response.json().catch(() => null)) as { models?: { name?: string; model?: string }[] } | null;
    const models = (payload?.models || []).map((item) => item.name || item.model || "").filter(Boolean);
    const installed = models.some((name) => modelMatches(name, model));
    return {
      ...base,
      reachable: true,
      configured: installed,
      detail: installed ? `Model ${model} terpasang.` : `Model ${model} belum terpasang.`,
      setup: installed
        ? `Ollama aktif dengan model ${model}. Generasi cerita berjalan server-side tanpa API key eksternal.`
        : `Ollama aktif, tetapi model ${model} belum ada. Jalankan: ollama pull ${model}`,
    };
  } catch {
    return { ...base, detail: "Endpoint Ollama tidak dapat dijangkau dari server aplikasi.", setup: "OLLAMA_BASE_URL sudah diisi tetapi tidak terjangkau dari server aplikasi. Di Docker Compose gunakan http://ollama:11434; di Vercel, localhost tidak bisa menjangkau Ollama di komputer/VM Anda." };
  }
}

async function comfyStatus(): Promise<ProviderStatus> {
  const provider = providerServerConfig();
  const baseUrl = cleanBaseUrl(process.env.COMFYUI_BASE_URL) || (provider.baseUrl ? `${provider.baseUrl}/comfyui` : "");
  const workflowConfigured = Boolean(process.env.COMFYUI_WORKFLOW_PATH?.trim());
  const base: ProviderStatus = {
    id: "comfyui",
    name: "ComfyUI · gambar/video",
    configured: false,
    reachable: false,
    endpointConfigured: Boolean(baseUrl),
    workflowConfigured,
    setup: "ComfyUI butuh GPU/VRAM dan workflow JSON yang cocok dengan model/node terpasang. Endpoint saja belum cukup; adapter workflow belum diaktifkan agar tidak ada generate palsu.",
  };
  if (!baseUrl) return base;
  try {
    const response = await fetchWithTimeout(`${baseUrl}/system_stats`, {
      method: "GET",
      headers: providerAuthHeaders(),
    }, 4_000);
    return {
      ...base,
      reachable: response.ok,
      detail: response.ok ? "Endpoint ComfyUI menjawab /system_stats." : `Endpoint menjawab HTTP ${response.status}.`,
      setup: response.ok
        ? "ComfyUI terjangkau, tetapi generasi tetap nonaktif sampai workflow image/video tervalidasi dan adapter antrean/output dipasang. Sediakan COMFYUI_WORKFLOW_PATH serta model/node yang sesuai."
        : `ComfyUI terkonfigurasi tetapi /system_stats menjawab HTTP ${response.status}. Periksa endpoint dan autentikasi proxy.`,
    };
  } catch {
    return { ...base, detail: "Endpoint ComfyUI tidak terjangkau.", setup: "COMFYUI_BASE_URL sudah diisi tetapi tidak terjangkau dari server aplikasi. ComfyUI realistisnya berjalan di mesin GPU terpisah, bukan hosting web gratis biasa." };
  }
}

export function speechConfig() {
  const provider = providerServerConfig();
  return {
    piperBin: (process.env.PIPER_BIN || "").trim(),
    piperModel: (process.env.PIPER_MODEL || "").trim(),
    baseUrl: cleanBaseUrl(process.env.TTS_BASE_URL) || provider.baseUrl,
    model: (process.env.TTS_MODEL || (provider.baseUrl ? "piper-id" : "")).trim(),
    voice: (process.env.TTS_VOICE || "alloy").trim(),
    apiKey: (process.env.TTS_API_KEY || provider.token).trim(),
  };
}

async function fileUsable(path: string, mode: number): Promise<boolean> {
  if (!path) return false;
  try {
    await access(path, mode);
    return true;
  } catch {
    return false;
  }
}

async function speechStatus(): Promise<ProviderStatus> {
  const config = speechConfig();
  const base: ProviderStatus = {
    id: "speech",
    name: "Text-to-speech",
    configured: false,
    reachable: false,
    endpointConfigured: Boolean((config.piperBin && config.piperModel) || (config.baseUrl && config.model)),
    setup: "Aktifkan Piper lokal dengan PIPER_BIN dan PIPER_MODEL (file .onnx), atau endpoint TTS kompatibel OpenAI lewat TTS_BASE_URL, TTS_MODEL, dan TTS_API_KEY bila perlu. Pratinjau browser tetap tersedia tanpa server TTS.",
  };
  const [binOk, modelOk] = await Promise.all([
    fileUsable(config.piperBin, constants.X_OK),
    fileUsable(config.piperModel, constants.R_OK),
  ]);
  if (binOk && modelOk) {
    return { ...base, configured: true, reachable: true, mode: "server", detail: "Piper lokal dan model suara ditemukan.", setup: "TTS Piper lokal aktif. Audio dibuat server-side dan dapat disimpan sebagai aset proyek." };
  }
  if (config.piperBin || config.piperModel) {
    return { ...base, detail: "Path Piper/model belum valid.", setup: "PIPER_BIN harus file executable dan PIPER_MODEL harus file model .onnx yang dapat dibaca server. Periksa path di environment server." };
  }
  if (!config.baseUrl || !config.model) {
    return {
      ...base,
      mode: "browser",
      detail: "Browser TTS aktif untuk pratinjau; tidak menghasilkan file audio server.",
      setup: "Tidak ditemukan endpoint TTS gratis tanpa key yang terdokumentasi dan realistis untuk Bahasa Indonesia, jadi aplikasi memakai speechSynthesis browser (suara bergantung perangkat/browser). Untuk file audio yang dapat disimpan, aktifkan Piper lokal atau endpoint TTS server.",
    };
  }
  try {
    const response = await fetchWithTimeout(`${config.baseUrl}/v1/models`, {
      method: "GET",
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
    }, 4_000);
    const reachable = response.status < 500;
    return {
      ...base,
      reachable,
      configured: response.ok,
      mode: "server",
      detail: response.ok ? `Endpoint TTS menjawab dan model ${config.model} dikonfigurasi.` : `Endpoint TTS menjawab HTTP ${response.status}.`,
      setup: response.ok
        ? "TTS server aktif melalui endpoint kompatibel OpenAI. API key hanya dibaca di server."
        : "Endpoint TTS terkonfigurasi tetapi pemeriksaan /v1/models gagal. Periksa TTS_BASE_URL, TTS_MODEL, dan TTS_API_KEY.",
    };
  } catch {
    return { ...base, detail: "Endpoint TTS tidak terjangkau.", setup: "TTS_BASE_URL sudah diisi tetapi tidak terjangkau dari server aplikasi." };
  }
}

export function ffmpegConfig() {
  const provider = providerServerConfig();
  const workerUrl = cleanBaseUrl(process.env.FFMPEG_WORKER_URL) || provider.baseUrl;
  return {
    bin: (process.env.FFMPEG_BIN || "ffmpeg").trim(),
    // A configured worker/provider can render even when local render is off
    // (e.g. Vercel sets FFMPEG_RENDER_ENABLED=false but uses the provider).
    enabled: process.env.FFMPEG_RENDER_ENABLED !== "false" || Boolean(workerUrl),
    workerUrl,
    workerToken: (process.env.FFMPEG_WORKER_TOKEN || provider.token).trim(),
    fontFile: (process.env.FFMPEG_FONT_FILE || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf").trim(),
  };
}

export async function localFfmpegAvailable(): Promise<boolean> {
  const { bin, enabled } = ffmpegConfig();
  if (!enabled || !bin) return false;
  try {
    await execFileAsync(bin, ["-version"], { timeout: 4_000, maxBuffer: 64 * 1024 });
    return true;
  } catch {
    return false;
  }
}

async function ffmpegStatus(): Promise<ProviderStatus> {
  const config = ffmpegConfig();
  const base: ProviderStatus = {
    id: "ffmpeg",
    name: "FFmpeg render worker",
    configured: false,
    reachable: false,
    endpointConfigured: Boolean(config.workerUrl),
    setup: "Render MP4 lokal aktif bila binary FFmpeg tersedia di server (Docker/VPS). Di hosting serverless gratis, gunakan FFMPEG_WORKER_URL ke worker terpisah.",
  };
  if (!config.enabled) return { ...base, mode: "client", detail: "Render browser aktif; FFmpeg server dinonaktifkan.", setup: "Render client-side memakai Canvas + MediaRecorder di browser (MP4 bila browser mendukung, selain itu WebM), tanpa server/kartu. Ini bukan FFmpeg: kualitas/format bergantung browser, render berjalan realtime, dan audio proyek belum dicampur otomatis. Aktifkan FFmpeg server/worker untuk MP4 server-side." };
  if (await localFfmpegAvailable()) {
    return { ...base, configured: true, reachable: true, mode: "server", detail: "Binary FFmpeg lokal ditemukan.", setup: "Render MP4 lokal aktif untuk slideshow scene/aset, subtitle teks, dan audio proyek. Batas durasi/ukuran diterapkan server." };
  }
  if (!config.workerUrl) return { ...base, mode: "client", detail: "Render browser aktif; FFmpeg server tidak ditemukan.", setup: "Render client-side memakai Canvas + MediaRecorder di browser (MP4 bila browser mendukung, selain itu WebM), tanpa server/kartu. Ini bukan FFmpeg: kualitas/format bergantung browser, render berjalan realtime, dan audio proyek belum dicampur otomatis. Pasang FFmpeg/worker untuk MP4 server-side." };
  try {
    const response = await fetchWithTimeout(`${config.workerUrl}/health`, {
      method: "GET",
      headers: config.workerToken ? { Authorization: `Bearer ${config.workerToken}` } : undefined,
    }, 4_000);
    return {
      ...base,
      reachable: response.ok,
      configured: response.ok,
      mode: "server",
      detail: response.ok ? "Worker FFmpeg menjawab /health." : `Worker menjawab HTTP ${response.status}.`,
      setup: response.ok ? "Render MP4 melalui worker FFmpeg eksternal aktif." : "FFMPEG_WORKER_URL terkonfigurasi tetapi /health gagal. Periksa worker dan token server.",
    };
  } catch {
    return { ...base, detail: "Worker FFmpeg tidak terjangkau.", setup: "FFMPEG_WORKER_URL sudah diisi tetapi tidak terjangkau dari server aplikasi." };
  }
}

export async function getProviderStatuses(): Promise<ProviderStatus[]> {
  return Promise.all([ollamaStatus(), pollinationsImageStatus(), comfyStatus(), speechStatus(), ffmpegStatus()]);
}

/** Tiny in-memory limiter for a single-instance deployment. */
const buckets = new Map<string, { start: number; count: number }>();
export function rateLimited(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.start > windowMs) {
    buckets.set(key, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}
