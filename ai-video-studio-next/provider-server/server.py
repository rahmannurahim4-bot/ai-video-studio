#!/usr/bin/env python3
"""AI Video Studio provider server.

One small, dependency-free HTTP API that fronts the heavy/local providers so the
Vercel-hosted Next.js app can use them:

  GET  /health                 public, minimal liveness
  GET  /status                 auth, per-provider readiness
  GET  /api/tags               auth, Ollama model list (proxied)
  POST /v1/chat/completions    auth, Ollama OpenAI-compatible chat (proxied)
  GET  /v1/models              auth, TTS model list (OpenAI-compatible shape)
  POST /v1/audio/speech        auth, Piper TTS (OpenAI-compatible shape)
  POST /render                 auth, FFmpeg MP4 render (app worker contract)
  GET  /comfyui/system_stats   auth, ComfyUI status proxy (503 if not configured)

Security: every endpoint except /health requires
`Authorization: Bearer $PROVIDER_TOKEN`. If PROVIDER_TOKEN is unset the
protected endpoints refuse to serve (503) unless ALLOW_NO_AUTH=1 (local dev
only). No secret is hardcoded; everything comes from the environment.
"""

from __future__ import annotations

import base64
import hmac
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# --------------------------------------------------------------------------
# Configuration (environment only)
# --------------------------------------------------------------------------

PORT = int(os.environ.get("PORT", "7860"))
HOST = os.environ.get("HOST", "0.0.0.0")
PROVIDER_TOKEN = os.environ.get("PROVIDER_TOKEN", "").strip()
ALLOW_NO_AUTH = os.environ.get("ALLOW_NO_AUTH", "") == "1"

OLLAMA_BASE_URL = os.environ.get("OLLAMA_INTERNAL_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5:1.5b").strip()
OLLAMA_TIMEOUT = int(os.environ.get("OLLAMA_TIMEOUT_MS", "180000")) // 1000

PIPER_BIN = os.environ.get("PIPER_BIN", "piper").strip()
PIPER_MODEL = os.environ.get("PIPER_MODEL", "/app/voices/id_ID-news_tts-medium.onnx").strip()
TTS_MODEL_ID = os.environ.get("TTS_MODEL_ID", "piper-id").strip()

FFMPEG_BIN = os.environ.get("FFMPEG_BIN", "ffmpeg").strip()
FONT_FILE = os.environ.get(
    "FFMPEG_FONT_FILE", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
).strip()

COMFYUI_BASE_URL = os.environ.get("COMFYUI_BASE_URL", "").strip().rstrip("/")
COMFYUI_TOKEN = os.environ.get("COMFYUI_TOKEN", "").strip()

MAX_BODY_BYTES = 16 * 1024 * 1024          # render payloads carry data-URL assets
MAX_RENDER_SECONDS = 180
MAX_SCENES = 30
MAX_ASSET_BYTES = 1_700_000
MAX_OUTPUT_BYTES = 80 * 1024 * 1024

# One heavy job at a time per kind: free CPU tiers have ~2 vCPU.
_locks = {
    "ollama": threading.Semaphore(1),
    "tts": threading.Semaphore(1),
    "render": threading.Semaphore(1),
}

_rate: dict[str, deque] = defaultdict(deque)
_rate_lock = threading.Lock()


def rate_limited(key: str, limit: int, window: float = 60.0) -> bool:
    now = time.monotonic()
    with _rate_lock:
        bucket = _rate[key]
        while bucket and now - bucket[0] > window:
            bucket.popleft()
        if len(bucket) >= limit:
            return True
        bucket.append(now)
        return False


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

def http_json(url: str, payload: dict | None, timeout: float, headers: dict | None = None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method="POST" if data else "GET")
    req.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.read()


def ollama_models() -> list[str] | None:
    try:
        status, body = http_json(f"{OLLAMA_BASE_URL}/api/tags", None, timeout=4)
        if status != 200:
            return None
        payload = json.loads(body or b"{}")
        return [
            (m.get("name") or m.get("model") or "")
            for m in payload.get("models", [])
            if (m.get("name") or m.get("model"))
        ]
    except Exception:
        return None


def model_installed(models: list[str] | None) -> bool:
    if not models:
        return False
    norm = lambda s: s.strip().lower().removesuffix(":latest")
    return any(norm(m) == norm(OLLAMA_MODEL) for m in models)


def piper_ready() -> bool:
    return bool(shutil.which(PIPER_BIN) or Path(PIPER_BIN).is_file()) and Path(PIPER_MODEL).is_file()


def ffmpeg_ready() -> bool:
    return bool(shutil.which(FFMPEG_BIN) or Path(FFMPEG_BIN).is_file())


def provider_status() -> dict:
    models = ollama_models()
    comfy: dict = {"configured": bool(COMFYUI_BASE_URL), "reachable": False}
    if COMFYUI_BASE_URL:
        try:
            headers = {"Authorization": f"Bearer {COMFYUI_TOKEN}"} if COMFYUI_TOKEN else {}
            status, _ = http_json(f"{COMFYUI_BASE_URL}/system_stats", None, 4, headers)
            comfy["reachable"] = status == 200
            comfy["detail"] = f"ComfyUI menjawab HTTP {status}."
        except Exception:
            comfy["detail"] = "ComfyUI tidak terjangkau dari provider server."
    else:
        comfy["detail"] = (
            "COMFYUI_BASE_URL belum diisi. ComfyUI butuh mesin GPU terpisah; "
            "provider ini hanya meneruskan statusnya."
        )
    return {
        "ollama": {
            "configured": model_installed(models),
            "reachable": models is not None,
            "model": OLLAMA_MODEL,
            "installedModels": models or [],
        },
        "speech": {
            "configured": piper_ready(),
            "reachable": piper_ready(),
            "model": TTS_MODEL_ID,
            "voice": Path(PIPER_MODEL).name,
        },
        "ffmpeg": {"configured": ffmpeg_ready(), "reachable": ffmpeg_ready()},
        "comfyui": comfy,
    }


# --------------------------------------------------------------------------
# TTS (Piper)
# --------------------------------------------------------------------------

def synthesize(text: str, response_format: str) -> tuple[bytes, str]:
    if not piper_ready():
        raise RuntimeError("Piper/model suara belum terpasang di provider server.")
    with tempfile.TemporaryDirectory(prefix="provider-tts-") as tmp:
        wav = Path(tmp) / "dialog.wav"
        proc = subprocess.run(
            [PIPER_BIN, "--model", PIPER_MODEL, "--output_file", str(wav)],
            input=text.encode("utf-8"),
            capture_output=True,
            timeout=60,
        )
        if proc.returncode != 0 or not wav.is_file() or wav.stat().st_size == 0:
            raise RuntimeError("Piper gagal membuat audio.")
        if response_format == "wav":
            return wav.read_bytes(), "audio/wav"
        mp3 = Path(tmp) / "dialog.mp3"
        proc = subprocess.run(
            [FFMPEG_BIN, "-hide_banner", "-loglevel", "error", "-y",
             "-i", str(wav), "-codec:a", "libmp3lame", "-q:a", "4", str(mp3)],
            capture_output=True, timeout=60,
        )
        if proc.returncode != 0 or not mp3.is_file():
            return wav.read_bytes(), "audio/wav"
        return mp3.read_bytes(), "audio/mpeg"


# --------------------------------------------------------------------------
# FFmpeg render (same payload contract as the Next.js /api/render worker)
# --------------------------------------------------------------------------

def wrap_text(value: str, width: int) -> str:
    words = re.sub(r"\s+", " ", value or "").strip().split(" ")
    lines, line = [], ""
    for word in words:
        if not word:
            continue
        if len(f"{line} {word}".strip()) > width and line:
            lines.append(line)
            line = word
        else:
            line = f"{line} {word}".strip()
    if line:
        lines.append(line)
    return "\n".join(lines[:5])


_DATA_URL = re.compile(r"^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$")
_MIME_EXT = [
    ("png", ".png"), ("webp", ".webp"), ("gif", ".gif"), ("mp4", ".mp4"),
    ("webm", ".webm"), ("mpeg", ".mp3"), ("mp3", ".mp3"), ("wav", ".wav"),
    ("ogg", ".ogg"), ("jpeg", ".jpg"), ("jpg", ".jpg"),
]


def decode_asset(src: str) -> tuple[bytes, str] | None:
    match = _DATA_URL.match(src or "")
    if not match:
        return None
    mime = match.group(1).lower()
    ext = next((e for key, e in _MIME_EXT if key in mime), "")
    if not ext:
        return None
    try:
        buf = base64.b64decode(match.group(2), validate=True)
    except Exception:
        return None
    if not buf or len(buf) > MAX_ASSET_BYTES:
        return None
    return buf, ext


def run_ffmpeg(args: list[str], timeout: int = 240) -> None:
    proc = subprocess.run(
        [FFMPEG_BIN, "-hide_banner", "-loglevel", "error", "-y", *args],
        capture_output=True, timeout=timeout,
    )
    if proc.returncode != 0:
        raise RuntimeError("FFmpeg gagal merender video.")


def render_video(payload: dict) -> bytes:
    if not ffmpeg_ready():
        raise RuntimeError("FFmpeg belum terpasang di provider server.")
    scenes = payload.get("scenes") or []
    if not isinstance(scenes, list) or not (1 <= len(scenes) <= MAX_SCENES):
        raise ValueError("Jumlah scene harus 1-30.")
    ratio = payload.get("ratio", "9:16")
    width, height = {"16:9": (1280, 720), "1:1": (960, 960)}.get(ratio, (720, 1280))
    transition = str(payload.get("transition", "Cut"))[:40]
    subtitle = str(payload.get("subtitle", ""))[:2000]
    try:
        volume = max(0.0, min(1.0, float(payload.get("volume", 80)) / 100))
    except (TypeError, ValueError):
        volume = 0.8

    durations = []
    for scene in scenes:
        try:
            durations.append(max(1.0, min(30.0, float(scene.get("duration", 5)))))
        except (TypeError, ValueError):
            durations.append(5.0)
    total = sum(durations)
    if total > MAX_RENDER_SECONDS:
        raise ValueError("Total durasi render maksimal 180 detik.")

    assets = payload.get("assets") or []
    if not isinstance(assets, list) or len(assets) > 20:
        raise ValueError("Aset maksimal 20 file.")

    with tempfile.TemporaryDirectory(prefix="provider-render-") as tmp:
        root = Path(tmp)
        written: list[tuple[str, Path]] = []
        for i, asset in enumerate(assets):
            if not isinstance(asset, dict):
                continue
            decoded = decode_asset(str(asset.get("src", "")))
            if not decoded:
                continue
            buf, ext = decoded
            path = root / f"asset-{i}{ext}"
            path.write_bytes(buf)
            written.append((str(asset.get("kind", "")), path))
        videos = [p for k, p in written if k == "video"]
        images = [p for k, p in written if k == "image"]
        audios = [p for k, p in written if k == "audio"]

        segments: list[Path] = []
        for i, (scene, duration) in enumerate(zip(scenes, durations)):
            title_file = root / f"title-{i}.txt"
            body_file = root / f"body-{i}.txt"
            title_file.write_text(
                wrap_text(str(scene.get("title", "Adegan"))[:160], 24 if ratio == "9:16" else 38),
                encoding="utf-8",
            )
            body = str(scene.get("dialogue", ""))[:500] or str(scene.get("action", ""))[:500] or subtitle
            body_file.write_text(wrap_text(body, 30 if ratio == "9:16" else 52), encoding="utf-8")
            fade = ""
            if re.search(r"fade|dissolve|dip", transition, re.I):
                fade = f",fade=t=in:st=0:d=0.35,fade=t=out:st={max(0.0, duration - 0.35)}:d=0.35"
            draw = ",".join([
                f"drawtext=fontfile='{FONT_FILE}':textfile='{title_file}':fontcolor=white:"
                f"fontsize={42 if ratio == '9:16' else 38}:line_spacing=8:x=(w-text_w)/2:y=h*0.08:"
                "box=1:boxcolor=black@0.45:boxborderw=18",
                f"drawtext=fontfile='{FONT_FILE}':textfile='{body_file}':fontcolor=white:"
                f"fontsize={34 if ratio == '9:16' else 30}:line_spacing=8:x=(w-text_w)/2:"
                "y=h-text_h-h*0.08:box=1:boxcolor=black@0.55:boxborderw=16",
            ])
            vf = (f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                  f"crop={width}:{height},fps=30,setsar=1,{draw}{fade},format=yuv420p")
            segment = root / f"segment-{i:02d}.mp4"
            if videos:
                args = ["-stream_loop", "-1", "-i", str(videos[i % len(videos)]),
                        "-t", str(duration), "-vf", vf, "-an"]
            elif images:
                zoom = (f",zoompan=z='min(zoom+0.0008,1.08)':d={round(duration * 30)}"
                        f":s={width}x{height}:fps=30")
                args = ["-loop", "1", "-i", str(images[i % len(images)]),
                        "-t", str(duration), "-vf", vf + zoom, "-an"]
            else:
                args = ["-f", "lavfi", "-i",
                        f"color=c=0x17181c:s={width}x{height}:r=30:d={duration}",
                        "-vf", vf, "-an"]
            run_ffmpeg([*args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", str(segment)])
            segments.append(segment)

        concat = root / "concat.txt"
        concat.write_text(
            "\n".join(f"file '{str(p).replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'" for p in segments),
            encoding="utf-8",
        )
        silent = root / "silent.mp4"
        run_ffmpeg(["-f", "concat", "-safe", "0", "-i", str(concat), "-c", "copy", str(silent)])
        output = root / "output.mp4"
        if audios:
            run_ffmpeg([
                "-i", str(silent), "-stream_loop", "-1", "-i", str(audios[0]),
                "-map", "0:v:0", "-map", "1:a:0", "-t", str(total),
                "-af", f"volume={volume},atrim=0:{total},asetpts=N/SR/TB",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                "-movflags", "+faststart", str(output),
            ])
        else:
            run_ffmpeg([
                "-i", str(silent), "-f", "lavfi", "-i",
                "anullsrc=channel_layout=stereo:sample_rate=48000",
                "-map", "0:v:0", "-map", "1:a:0", "-t", str(total),
                "-c:v", "copy", "-c:a", "aac", "-b:a", "96k",
                "-movflags", "+faststart", str(output),
            ])
        data = output.read_bytes()
        if not data or len(data) > MAX_OUTPUT_BYTES:
            raise RuntimeError("Hasil render kosong atau melebihi 80 MB.")
        return data


# --------------------------------------------------------------------------
# HTTP handler
# --------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = "AIProviderServer/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep logs free of query strings/tokens
        print(f"{self.command} {self.path.split('?')[0]}", flush=True)

    # -- response helpers --------------------------------------------------
    def send_bytes(self, status: int, body: bytes, content_type: str, extra: dict | None = None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status: int, payload: dict, extra: dict | None = None):
        self.send_bytes(status, json.dumps(payload).encode(), "application/json", extra)

    def error_json(self, status: int, message: str):
        self.send_json(status, {"error": message})

    # -- auth / body --------------------------------------------------------
    def authorized(self) -> bool:
        if ALLOW_NO_AUTH:
            return True
        if not PROVIDER_TOKEN:
            return False
        header = self.headers.get("Authorization", "")
        scheme, _, value = header.partition(" ")
        return scheme.lower() == "bearer" and hmac.compare_digest(value.strip(), PROVIDER_TOKEN)

    def require_auth(self) -> bool:
        if self.authorized():
            return True
        if not PROVIDER_TOKEN and not ALLOW_NO_AUTH:
            self.error_json(503, "PROVIDER_TOKEN belum diatur di provider server.")
        else:
            self.error_json(401, "Token provider tidak valid.")
        return False

    def read_json(self) -> dict | None:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY_BYTES:
            self.error_json(413, "Body kosong atau terlalu besar.")
            return None
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw)
        except Exception:
            self.error_json(400, "JSON tidak valid.")
            return None
        if not isinstance(payload, dict):
            self.error_json(400, "JSON harus berupa objek.")
            return None
        return payload

    # -- routes -------------------------------------------------------------
    def do_GET(self):
        path = self.path.split("?")[0].rstrip("/") or "/"
        if path in ("/", "/health"):
            return self.send_json(200, {"ok": True, "service": "ai-video-studio-provider"})
        if not self.require_auth():
            return
        if path == "/status":
            return self.send_json(200, {"providers": provider_status()})
        if path == "/api/tags":
            models = ollama_models()
            if models is None:
                return self.error_json(502, "Ollama tidak terjangkau dari provider server.")
            return self.send_json(200, {"models": [{"name": m, "model": m} for m in models]})
        if path == "/v1/models":
            if not piper_ready():
                return self.error_json(503, "Piper/model suara belum terpasang.")
            return self.send_json(200, {
                "object": "list",
                "data": [{"id": TTS_MODEL_ID, "object": "model", "owned_by": "piper"}],
            })
        if path == "/comfyui/system_stats":
            if not COMFYUI_BASE_URL:
                return self.send_json(503, {
                    "configured": False,
                    "error": "COMFYUI_BASE_URL belum diisi; ComfyUI butuh mesin GPU terpisah.",
                })
            try:
                headers = {"Authorization": f"Bearer {COMFYUI_TOKEN}"} if COMFYUI_TOKEN else {}
                status, body = http_json(f"{COMFYUI_BASE_URL}/system_stats", None, 4, headers)
                return self.send_bytes(status, body, "application/json")
            except Exception:
                return self.error_json(502, "ComfyUI tidak terjangkau dari provider server.")
        return self.error_json(404, "Endpoint tidak ditemukan.")

    def do_POST(self):
        path = self.path.split("?")[0].rstrip("/") or "/"
        if not self.require_auth():
            return
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            return self.error_json(415, "Content-Type harus application/json.")

        if path == "/v1/chat/completions":
            if rate_limited("ollama", 8):
                return self.error_json(429, "Batas permintaan teks tercapai. Coba lagi semenit lagi.")
            payload = self.read_json()
            if payload is None:
                return
            messages = payload.get("messages")
            if not isinstance(messages, list) or not messages:
                return self.error_json(400, "messages wajib diisi.")
            # Force the configured small model; ignore client model choice.
            forward = {
                "model": OLLAMA_MODEL,
                "messages": messages[:20],
                "temperature": min(1.5, max(0.0, float(payload.get("temperature", 0.8) or 0.8))),
                "max_tokens": min(2000, max(64, int(payload.get("max_tokens", 1200) or 1200))),
                "stream": False,
            }
            if not _locks["ollama"].acquire(timeout=5):
                return self.error_json(409, "Ollama sedang memproses permintaan lain.")
            try:
                status, body = http_json(
                    f"{OLLAMA_BASE_URL}/v1/chat/completions", forward, timeout=OLLAMA_TIMEOUT
                )
                return self.send_bytes(status, body, "application/json")
            except urllib.error.HTTPError as exc:
                return self.error_json(502, f"Ollama menolak permintaan (HTTP {exc.code}).")
            except Exception:
                return self.error_json(502, "Ollama tidak terjangkau atau timeout.")
            finally:
                _locks["ollama"].release()

        if path == "/v1/audio/speech":
            if rate_limited("tts", 20):
                return self.error_json(429, "Batas TTS tercapai. Coba lagi semenit lagi.")
            payload = self.read_json()
            if payload is None:
                return
            text = str(payload.get("input", "")).strip()
            if not text or len(text) > 1000:
                return self.error_json(400, "Teks TTS harus 1-1000 karakter.")
            fmt = str(payload.get("response_format", "mp3")).lower()
            if fmt not in ("mp3", "wav"):
                fmt = "mp3"
            if not _locks["tts"].acquire(timeout=5):
                return self.error_json(409, "TTS sedang memproses permintaan lain.")
            try:
                audio, content_type = synthesize(text, fmt)
                ext = "wav" if content_type == "audio/wav" else "mp3"
                return self.send_bytes(200, audio, content_type, {
                    "Content-Disposition": f'attachment; filename="dialog.{ext}"',
                })
            except subprocess.TimeoutExpired:
                return self.error_json(504, "TTS timeout.")
            except Exception as exc:
                return self.error_json(502, str(exc))
            finally:
                _locks["tts"].release()

        if path == "/render":
            if rate_limited("render", 3):
                return self.error_json(429, "Batas render tercapai. Coba lagi semenit lagi.")
            payload = self.read_json()
            if payload is None:
                return
            if not _locks["render"].acquire(blocking=False):
                return self.error_json(409, "Render lain sedang berjalan.")
            try:
                video = render_video(payload)
                return self.send_bytes(200, video, "video/mp4", {
                    "Content-Disposition": 'attachment; filename="ai-video-studio.mp4"',
                })
            except ValueError as exc:
                return self.error_json(400, str(exc))
            except subprocess.TimeoutExpired:
                return self.error_json(504, "Render timeout.")
            except Exception as exc:
                return self.error_json(502, str(exc))
            finally:
                _locks["render"].release()

        return self.error_json(404, "Endpoint tidak ditemukan.")


def main():
    if not PROVIDER_TOKEN and not ALLOW_NO_AUTH:
        print("PERINGATAN: PROVIDER_TOKEN kosong; endpoint terproteksi akan menolak (503).", flush=True)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Provider server listening on {HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
