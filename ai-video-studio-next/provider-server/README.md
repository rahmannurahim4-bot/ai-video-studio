---
title: AI Video Studio Provider
emoji: 🎬
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# AI Video Studio — Provider Server

Server terpisah yang menjalankan provider berat/lokal agar aplikasi Next.js
(di Vercel) bisa memakainya lewat HTTPS + token:

| Provider | Endpoint | Isi |
|---|---|---|
| Health | `GET /health` | Publik, hanya liveness |
| Status | `GET /status` | Kesiapan semua provider |
| Ollama teks | `GET /api/tags`, `POST /v1/chat/completions` | Proxy ke Ollama internal, model dipaksa `OLLAMA_MODEL` (default `qwen2.5:1.5b`) |
| Piper TTS | `GET /v1/models`, `POST /v1/audio/speech` | Suara Indonesia `id_ID-news_tts-medium`, output mp3/wav |
| FFmpeg render | `POST /render` | Kontrak worker yang sama dengan `/api/render` aplikasi, output MP4 |
| ComfyUI | `GET /comfyui/system_stats` | Proxy status saja; 503 jujur bila `COMFYUI_BASE_URL` kosong |

Semua endpoint selain `/health` wajib header
`Authorization: Bearer <PROVIDER_TOKEN>`. Tanpa `PROVIDER_TOKEN`, endpoint
terproteksi menolak (503). Tidak ada secret hardcoded.

Batas keamanan bawaan: body maks 16 MB, teks TTS maks 1.000 karakter,
render maks 30 scene/180 detik/aset 1,7 MB per file, rate limit per menit,
dan hanya 1 job berat berjalan bersamaan per jenis (Ollama/TTS/render).

## Deploy gratis (rekomendasi: Hugging Face Spaces)

Free CPU Spaces memberi sekitar 2 vCPU / 16 GB RAM — cukup untuk model
1,5B + Piper + FFmpeg. Space tidur setelah lama tidak dipakai; request
pertama setelah tidur akan lambat (container bangun + model dimuat).

1. Buat Space baru di Hugging Face, SDK **Docker**, visibilitas sesuai kebutuhan.
2. Salin isi folder `provider-server/` ini ke root repo Space
   (`Dockerfile`, `server.py`, `start.sh`, `README.md` ini).
3. Di Space → Settings → Variables and secrets, tambah secret:
   `PROVIDER_TOKEN` = token acak panjang (mis. hasil `openssl rand -hex 32`).
   Opsional: `OLLAMA_MODEL`, `COMFYUI_BASE_URL`, `COMFYUI_TOKEN`.
4. Tunggu build selesai, lalu cek `https://<user>-<space>.hf.space/health`.
5. Di Vercel (project aplikasi) tambah environment variables:
   - `PROVIDER_SERVER_URL=https://<user>-<space>.hf.space`
   - `PROVIDER_TOKEN=` token yang sama
   - `OLLAMA_MODEL=qwen2.5:1.5b` (samakan dengan provider)
   Redeploy aplikasi. Status provider di aplikasi akan menunjukkan
   Ollama/TTS/FFmpeg aktif; ComfyUI tetap nonaktif sampai ada mesin GPU.

Catatan: disk Spaces ephemeral. Model Ollama (~1 GB) di-pull ulang di
background setiap container restart; selama pull berjalan, status Ollama
menunjukkan model belum terpasang. Piper voice sudah dibakar ke image.

## Alternatif: Render / Koyeb

- **Render** (free web service, Docker): root directory `provider-server`,
  Render menyuntikkan `PORT`. RAM free tier kecil (~512 MB) — model 1,5B
  kemungkinan OOM/lambat; pakai `OLLAMA_MODEL=qwen2.5:0.5b` atau matikan
  pull (`OLLAMA_PULL_ON_START=0`) dan gunakan hanya TTS+FFmpeg.
  Service tidur setelah idle; request pertama lambat.
- **Koyeb** (free instance): deploy dari Dockerfile folder ini, port dari
  `PORT`, secret `PROVIDER_TOKEN`. RAM free terbatas; pertimbangan sama
  seperti Render.
- **VPS kecil / Docker Compose**: paling stabil. Contoh:

```bash
docker build -t ai-video-provider .
docker run -d --restart unless-stopped -p 7860:7860 \
  -e PROVIDER_TOKEN='token-acak-panjang' \
  -v ollama-models:/home/user/.ollama \
  ai-video-provider
```

Letakkan di belakang reverse proxy HTTPS (Caddy/Nginx) sebelum dipakai
dari Vercel. Jangan expose port Ollama (11434) ke publik — provider ini
sengaja hanya mengikat Ollama di `127.0.0.1`.

## Batasan jujur

- **RAM/CPU**: `qwen2.5:1.5b` butuh kira-kira 1,5–2,5 GB RAM saat generate
  dan lambat di CPU (naskah bisa 1–3 menit). Model lebih besar tidak
  realistis di tier gratis.
- **ComfyUI**: tidak ikut di container ini. Generasi gambar/video ComfyUI
  butuh GPU/VRAM + workflow + model yang cocok; provider hanya meneruskan
  `/system_stats` dari `COMFYUI_BASE_URL` bila Anda punya mesin GPU sendiri.
  Tidak ada tombol generate palsu.
- **TTS**: satu suara Indonesia (gaya pembaca berita), bukan voice cloning.
- **Render**: slideshow/aset + teks + audio, bukan generator video AI.
- **Tidur/idle**: tier gratis tidur; timeout aplikasi untuk cerita/render
  sudah panjang, tetapi request pertama setelah tidur bisa gagal sekali —
  ulangi.

## Tes lokal

```bash
PROVIDER_TOKEN=dev-token PORT=7860 python3 server.py
curl localhost:7860/health
curl -H 'Authorization: Bearer dev-token' localhost:7860/status
```

Tanpa Ollama/Piper terpasang lokal, `/status` jujur menunjukkan nonaktif;
`/render` tetap bekerja bila `ffmpeg` ada di PATH.
