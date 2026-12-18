import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ffmpegConfig, localFfmpegAvailable, rateLimited } from "@/lib/providers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const execFileAsync = promisify(execFile);
let rendering = false;

const Asset = z.object({
  name: z.string().max(160).default("asset"),
  kind: z.enum(["image", "video", "audio"]),
  src: z.string().max(2_300_000),
});
const Input = z.object({
  title: z.string().trim().min(1).max(160).default("AI Video Studio"),
  ratio: z.enum(["16:9", "9:16", "1:1"]).default("9:16"),
  transition: z.string().max(40).default("Cut"),
  volume: z.number().min(0).max(100).default(80),
  subtitle: z.string().max(2_000).default(""),
  scenes: z.array(z.object({
    title: z.string().max(160).default("Adegan"),
    duration: z.number().min(1).max(30).default(5),
    dialogue: z.string().max(500).default(""),
    action: z.string().max(500).default(""),
  })).min(1).max(30),
  assets: z.array(Asset).max(20).default([]),
});

type RenderInput = z.infer<typeof Input>;

function dimensions(ratio: RenderInput["ratio"]) {
  if (ratio === "16:9") return { width: 1280, height: 720 };
  if (ratio === "1:1") return { width: 960, height: 960 };
  return { width: 720, height: 1280 };
}

function wrapText(value: string, width = 28): string {
  const words = value.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (`${line} ${word}`.trim().length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = `${line} ${word}`.trim();
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 5).join("\n");
}

function decodeDataUrl(src: string): { buffer: Buffer; extension: string } | null {
  const match = src.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const extension = mime.includes("png") ? ".png"
    : mime.includes("webp") ? ".webp"
    : mime.includes("gif") ? ".gif"
    : mime.includes("mp4") ? ".mp4"
    : mime.includes("webm") ? ".webm"
    : mime.includes("mpeg") || mime.includes("mp3") ? ".mp3"
    : mime.includes("wav") ? ".wav"
    : mime.includes("ogg") ? ".ogg"
    : mime.includes("jpeg") || mime.includes("jpg") ? ".jpg"
    : "";
  if (!extension) return null;
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 1_700_000) return null;
  return { buffer, extension };
}

async function runFfmpeg(args: string[], timeout = 180_000) {
  const { bin } = ffmpegConfig();
  await execFileAsync(bin, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    timeout,
    maxBuffer: 2 * 1024 * 1024,
  });
}

async function renderLocally(input: RenderInput): Promise<Buffer> {
  const totalDuration = input.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  if (totalDuration > 180) throw new Error("Total durasi render maksimal 180 detik.");
  const payloadChars = input.assets.reduce((sum, asset) => sum + asset.src.length, 0);
  if (payloadChars > 14_000_000) throw new Error("Total aset terlalu besar untuk render server. Kurangi aset atau kompres file.");

  const dir = await mkdtemp(join(tmpdir(), "aivstudio-render-"));
  try {
    const writtenAssets: { kind: string; path: string }[] = [];
    for (const [index, asset] of input.assets.entries()) {
      const decoded = decodeDataUrl(asset.src);
      if (!decoded) continue;
      const safeExt = extname(asset.name).toLowerCase();
      const extension = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm", ".mp3", ".wav", ".ogg"].includes(safeExt)
        ? safeExt
        : decoded.extension;
      const path = join(dir, `asset-${index}${extension}`);
      await writeFile(path, decoded.buffer);
      writtenAssets.push({ kind: asset.kind, path });
    }

    const videos = writtenAssets.filter((asset) => asset.kind === "video");
    const images = writtenAssets.filter((asset) => asset.kind === "image");
    const audios = writtenAssets.filter((asset) => asset.kind === "audio");
    const { width, height } = dimensions(input.ratio);
    const { fontFile } = ffmpegConfig();
    const segmentPaths: string[] = [];

    for (const [index, scene] of input.scenes.entries()) {
      const segment = join(dir, `segment-${String(index).padStart(2, "0")}.mp4`);
      const titleFile = join(dir, `title-${index}.txt`);
      const bodyFile = join(dir, `body-${index}.txt`);
      await writeFile(titleFile, wrapText(scene.title, input.ratio === "9:16" ? 24 : 38), "utf8");
      await writeFile(bodyFile, wrapText(scene.dialogue || scene.action || input.subtitle, input.ratio === "9:16" ? 30 : 52), "utf8");

      const fade = /fade|dissolve|dip/i.test(input.transition)
        ? `,fade=t=in:st=0:d=0.35,fade=t=out:st=${Math.max(0, scene.duration - 0.35)}:d=0.35`
        : "";
      const draw = [
        `drawtext=fontfile='${fontFile}':textfile='${titleFile}':fontcolor=white:fontsize=${input.ratio === "9:16" ? 42 : 38}:line_spacing=8:x=(w-text_w)/2:y=h*0.08:box=1:boxcolor=black@0.45:boxborderw=18`,
        `drawtext=fontfile='${fontFile}':textfile='${bodyFile}':fontcolor=white:fontsize=${input.ratio === "9:16" ? 34 : 30}:line_spacing=8:x=(w-text_w)/2:y=h-text_h-h*0.08:box=1:boxcolor=black@0.55:boxborderw=16`,
      ].join(",");
      const videoFilter = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=30,setsar=1,${draw}${fade},format=yuv420p`;

      const video = videos.length ? videos[index % videos.length] : undefined;
      const image = !video && images.length ? images[index % images.length] : undefined;
      const args = video
        ? ["-stream_loop", "-1", "-i", video.path, "-t", String(scene.duration), "-vf", videoFilter, "-an"]
        : image
          ? ["-loop", "1", "-i", image.path, "-t", String(scene.duration), "-vf", `${videoFilter},zoompan=z='min(zoom+0.0008,1.08)':d=${Math.round(scene.duration * 30)}:s=${width}x${height}:fps=30`, "-an"]
          : ["-f", "lavfi", "-i", `color=c=0x17181c:s=${width}x${height}:r=30:d=${scene.duration}`, "-vf", videoFilter, "-an"];

      await runFfmpeg([...args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", segment]);
      segmentPaths.push(segment);
    }

    const concatFile = join(dir, "concat.txt");
    await writeFile(concatFile, segmentPaths.map((path) => `file '${path.replace(/'/g, "'\\''")}'`).join("\n"), "utf8");
    const silent = join(dir, "silent.mp4");
    await runFfmpeg(["-f", "concat", "-safe", "0", "-i", concatFile, "-c", "copy", silent]);

    const output = join(dir, "output.mp4");
    if (audios.length) {
      const volume = Math.max(0, Math.min(1, input.volume / 100));
      await runFfmpeg([
        "-i", silent,
        "-stream_loop", "-1", "-i", audios[0].path,
        "-map", "0:v:0", "-map", "1:a:0",
        "-t", String(totalDuration),
        "-af", `volume=${volume},atrim=0:${totalDuration},asetpts=N/SR/TB`,
        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output,
      ]);
    } else {
      await runFfmpeg([
        "-i", silent,
        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-map", "0:v:0", "-map", "1:a:0", "-t", String(totalDuration),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", output,
      ]);
    }

    const rendered = await readFile(output);
    if (!rendered.length || rendered.length > 80 * 1024 * 1024) throw new Error("Hasil render kosong atau melebihi 80 MB.");
    return rendered;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function renderViaWorker(input: RenderInput): Promise<Buffer> {
  const { workerUrl, workerToken } = ffmpegConfig();
  const response = await fetch(`${workerUrl}/render`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(280_000),
    headers: {
      "Content-Type": "application/json",
      ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`Worker FFmpeg menolak render (HTTP ${response.status}).`);
  const rendered = Buffer.from(await response.arrayBuffer());
  if (!rendered.length || rendered.length > 80 * 1024 * 1024) throw new Error("Hasil worker kosong atau melebihi 80 MB.");
  return rendered;
}

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Content-Type harus application/json." }, { status: 415 });
  }
  if (rateLimited("ffmpeg-render", 3)) {
    return NextResponse.json({ error: "Batas render sementara tercapai. Coba lagi semenit lagi." }, { status: 429, headers: { "Retry-After": "60" } });
  }
  if (rendering) {
    return NextResponse.json({ error: "Render lain sedang berjalan. Tunggu sampai selesai." }, { status: 409 });
  }
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Data timeline tidak valid atau terlalu besar." }, { status: 400 });

  const config = ffmpegConfig();
  if (!config.enabled) return NextResponse.json({ error: "Render FFmpeg dinonaktifkan di server." }, { status: 503 });

  rendering = true;
  try {
    const rendered = (await localFfmpegAvailable())
      ? await renderLocally(parsed.data)
      : config.workerUrl
        ? await renderViaWorker(parsed.data)
        : null;
    if (!rendered) {
      return NextResponse.json({
        error: "FFmpeg belum tersedia di server aplikasi. Gunakan image Docker/VPS yang berisi FFmpeg, atau atur FFMPEG_WORKER_URL ke worker terpisah.",
      }, { status: 503 });
    }
    const filename = `${parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ai-video-studio"}.mp4`;
    return new NextResponse(new Uint8Array(rendered), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Render MP4 gagal." }, { status: 502 });
  } finally {
    rendering = false;
  }
}
