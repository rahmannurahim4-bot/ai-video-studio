import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json({
    status: "ok",
    application: "AI VIDEO STUDIO",
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    providers: {
      ollama: Boolean(process.env.OLLAMA_BASE_URL && process.env.OLLAMA_MODEL),
      comfyui: Boolean(process.env.COMFYUI_BASE_URL),
      ffmpegWorker: Boolean(process.env.FFMPEG_WORKER_URL),
    },
    note: "Kredensial provider hanya diperiksa di server dan tidak pernah dikirim ke browser.",
  }, { headers: { "Cache-Control": "no-store" } });
}
