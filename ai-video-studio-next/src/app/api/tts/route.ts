import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimited, speechConfig } from "@/lib/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Input = z.object({
  text: z.string().trim().min(1).max(1_000),
  voice: z.string().trim().max(80).optional(),
});

function audioResponse(body: Buffer, contentType: string, filename: string) {
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

async function piperAudio(text: string): Promise<Buffer> {
  const { piperBin, piperModel } = speechConfig();
  const dir = await mkdtemp(join(tmpdir(), "aivstudio-tts-"));
  const output = join(dir, "dialog.wav");
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(piperBin, ["--model", piperModel, "--output_file", output], {
        stdio: ["pipe", "ignore", "pipe"],
      });
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Piper timeout setelah 30 detik."));
      }, 30_000);
      child.stderr.on("data", (chunk) => { stderr += String(chunk).slice(0, 2_000); });
      child.on("error", (error) => { clearTimeout(timer); reject(error); });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `Piper gagal dengan kode ${code}.`));
      });
      child.stdin.end(text);
    });
    const audio = await readFile(output);
    if (!audio.length || audio.length > 15 * 1024 * 1024) throw new Error("Output Piper kosong atau terlalu besar.");
    return audio;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Content-Type harus application/json." }, { status: 415 });
  }
  if (rateLimited("tts", 20)) {
    return NextResponse.json({ error: "Batas TTS sementara tercapai. Coba lagi semenit lagi." }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Teks dialog tidak valid atau melebihi 1.000 karakter." }, { status: 400 });

  const config = speechConfig();
  try {
    if (config.piperBin && config.piperModel) {
      return audioResponse(await piperAudio(parsed.data.text), "audio/wav", "dialog.wav");
    }
    if (config.baseUrl && config.model) {
      const response = await fetch(`${config.baseUrl}/v1/audio/speech`, {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(60_000),
        headers: {
          "Content-Type": "application/json",
          ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: config.model,
          input: parsed.data.text,
          voice: parsed.data.voice || config.voice,
          response_format: "mp3",
        }),
      });
      if (!response.ok) {
        return NextResponse.json({ error: `Endpoint TTS menolak permintaan (HTTP ${response.status}).` }, { status: 502 });
      }
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length || audio.length > 15 * 1024 * 1024) {
        return NextResponse.json({ error: "Output TTS kosong atau terlalu besar." }, { status: 502 });
      }
      return audioResponse(audio, response.headers.get("content-type") || "audio/mpeg", "dialog.mp3");
    }
    return NextResponse.json({
      error: "TTS server belum aktif. Pasang Piper dan atur PIPER_BIN/PIPER_MODEL, atau atur TTS_BASE_URL/TTS_MODEL di environment server. Pratinjau browser tetap tersedia.",
    }, { status: 503 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "TTS gagal dibuat." }, { status: 502 });
  }
}
