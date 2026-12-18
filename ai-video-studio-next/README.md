# AI VIDEO STUDIO

Studio web responsif berbahasa Indonesia untuk mengembangkan cerita, karakter, lokasi, storyboard, prompt, aset referensi, audio, dan rencana editing film. Antarmuka dapat digunakan untuk menyusun draf secara lokal meskipun provider generasi belum tersambung.

## Menjalankan secara lokal

Prasyarat: Node.js 20+ dan pnpm 11+. Salin `.env.example` menjadi `.env.local`, lalu isi variabel yang tersedia. Di terminal jalankan:

```bash
pnpm install
pnpm dev
```

Aplikasi berjalan pada `http://localhost:3000`. Tanpa database dan OAuth, workspace tetap berfungsi dalam mode draft browser. Untuk akses akun, isi `DATABASE_URL` dan variabel Manus OAuth/JWT. Jalankan migrasi MySQL:

```bash
pnpm db:migrate
```

Schema migrasi berada di `database/schema.sql`; migrasi bersifat aditif dan idempoten. Gunakan database MySQL 8-compatible. Jangan jalankan migrasi langsung ke database produksi tanpa backup/persetujuan.

## Integrasi provider

Status di Settings diperiksa langsung dari server: endpoint dihubungi, model Ollama dicocokkan dengan `/api/tags`, binary/model Piper dan FFmpeg diperiksa, dan ComfyUI dihubungi lewat `/system_stats`. Status “Tersedia” berarti fitur benar-benar dapat dipakai, bukan sekadar environment terisi.

- **Ollama (teks):** aktif bila `OLLAMA_BASE_URL` terjangkau dari server aplikasi dan `OLLAMA_MODEL` sudah terpasang. Model kecil yang realistis untuk CPU/RAM terbatas adalah `qwen2.5:1.5b` atau `llama3.2:1b`; kualitas dan kecepatan tetap terbatas. Di Vercel/serverless, `localhost` tidak dapat menjangkau Ollama di laptop/VM pribadi. Jangan expose port Ollama langsung ke publik.
- **ComfyUI (gambar/video):** endpoint dapat diperiksa, tetapi generasi sengaja tetap nonaktif sampai workflow JSON, model, custom node, antrean, dan pengambilan output tervalidasi. ComfyUI realistisnya membutuhkan GPU/VRAM; hosting web gratis biasa tidak cukup untuk video generation yang andal.
- **Speech/TTS:** pratinjau browser selalu tersedia. TTS server aktif melalui Piper lokal (`PIPER_BIN` + `PIPER_MODEL` file `.onnx`) atau endpoint kompatibel OpenAI (`TTS_BASE_URL`, `TTS_MODEL`, `TTS_VOICE`, `TTS_API_KEY` bila perlu). Hasil TTS server disimpan sebagai aset audio proyek.
- **FFmpeg:** render MP4 lokal aktif bila binary `ffmpeg` tersedia di server/image. Render menyusun scene dari aset video/gambar atau kartu teks, membakar judul/dialog, memakai audio pertama bila ada, dan menerapkan batas 30 scene/180 detik/ukuran aset. Alternatifnya worker terpisah lewat `FFMPEG_WORKER_URL` dengan endpoint `GET /health` dan `POST /render`, dilindungi `FFMPEG_WORKER_TOKEN`.

Rahasia konfigurasi harus berada di environment server, tidak pada bundle/browser. Provider status hanya mengirim boolean kesiapan, detail aman, dan petunjuk, bukan kredensial atau URL privat.

## Deploy online gratis: pilihan realistis

1. **Docker di VM gratis/VPS kecil (paling lengkap):** jalankan `docker compose up -d --build`, lalu sekali saja `docker compose exec ollama ollama pull qwen2.5:1.5b`. Aplikasi tersedia di port 3000; pasang reverse proxy HTTPS (mis. Caddy) untuk domain publik. Ini mengaktifkan Ollama + FFmpeg. Piper dapat ditambahkan ke image/volume, ComfyUI tetap perlu GPU terpisah.
2. **Vercel/Netlify free:** cocok untuk UI dan draft lokal. Ollama lokal, Piper, ComfyUI, dan FFmpeg lokal tidak ikut berjalan; provider harus berupa endpoint server terpisah yang dapat dijangkau dan diamankan.
3. **Render/Koyeb/Hugging Face Spaces Docker free:** dapat menjalankan image aplikasi + FFmpeg, tetapi CPU/RAM, sleep, timeout, dan storage gratis terbatas. Ollama model kecil mungkin lambat/tidak stabil; ComfyUI video tidak realistis tanpa GPU.

Database/OAuth Manus bersifat opsional untuk draft lokal. Untuk penyimpanan akun lintas perangkat, isi `DATABASE_URL` MySQL dan variabel Manus OAuth/JWT di environment server, lalu jalankan migrasi sesuai petunjuk di atas.


## Default gratis tanpa server/kartu/key

Tanpa Ollama/provider server, aplikasi memakai **Pollinations Classic**:

- Story generation: `POST https://text.pollinations.ai/openai`, model `openai-fast`.
- Gambar referensi: `https://image.pollinations.ai/prompt/{prompt}`, area maks. 768×768, JPEG berlogo kecil.
- Batas anonim per IP: sekitar satu permintaan teks/gambar per 45 detik; teks maks. 100 balasan/hari; best-effort tanpa jaminan uptime. Prompt dikirim ke layanan eksternal hanya saat tombol generate ditekan.
- Matikan dengan `POLLINATIONS_ENABLED=false`. Mengisi Ollama/provider menggantikan Pollinations untuk teks.
- TTS default adalah `speechSynthesis` browser untuk pratinjau; tidak menghasilkan file audio. Piper/endpoint server tetap opsional untuk file TTS.
- Render default client-side memakai Canvas + MediaRecorder (MP4 bila browser mendukung, selain itu WebM), berjalan realtime dan belum mencampur audio proyek otomatis. Ini bukan FFmpeg; FFmpeg server/worker tetap opsional.
- ComfyUI tetap nonaktif tanpa GPU + workflow tervalidasi; Pollinations hanya gambar referensi, bukan video.

## Fitur yang berfungsi sekarang

Draf proyek disimpan otomatis di localStorage browser; tersedia contoh proyek fantasi, pengelolaan dan duplikasi proyek, ekspor/impor JSON, edit sinopsis/naskah, CRUD karakter dan lingkungan, consistency locks, storyboard dengan urutan drag-and-drop, prompt compiler enam tipe dalam bahasa Inggris, upload referensi lokal, browser audio preview, TTS server bila Piper/endpoint aktif, multi-track timeline, render MP4 FFmpeg bila binary/worker aktif, transisi/caption, dan API proyek MySQL berbasis sesi Manus untuk penyimpanan akun.

Untuk menghapus draft lokal, hapus data situs browser. Gunakan ekspor JSON sebagai backup; aset embedded dibatasi maksimal 1,5 MB per file untuk menjaga kuota browser. File draft lokal tidak otomatis tersinkron ant perangkat.

## Konfigurasi lingkungan

Lihat `.env.example`. Nilai OAuth, token, URL database, dan endpoint private wajib disimpan di sisi server. PostgreSQL/Supabase dan FastAPI tidak termasuk deployment yang disetujui untuk proyek ini; lingkungan ini memakai MySQL managed dan API Next.js.

## Provider server terpisah (untuk Vercel)

Folder `provider-server/` berisi satu container Docker (Ollama model kecil +
Piper TTS Indonesia + FFmpeg render + status ComfyUI) dengan auth
`PROVIDER_TOKEN`, siap deploy gratis di Hugging Face Spaces/Render/Koyeb.
Di aplikasi cukup atur `PROVIDER_SERVER_URL` dan `PROVIDER_TOKEN` yang sama;
env provider spesifik tetap menang bila diisi. Panduan lengkap:
`provider-server/README.md`.
