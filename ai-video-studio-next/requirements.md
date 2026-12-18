# Kebutuhan Produk — AI VIDEO STUDIO

## Tujuan
Studio web responsif berbahasa Indonesia untuk mengelola alur produksi film AI dari ide sampai rencana editing. Semua draf dapat dikoreksi manual; fitur media yang membutuhkan provider harus menampilkan status konfigurasi sebenarnya.

## Navigasi dan modul
Dashboard; Story Studio; Character Studio; Environment Studio; Storyboard Studio; Prompt Generator; Image Generator; Video Generator; Audio Studio; Film Editor; Project Library; Settings.

## Kemampuan lintas modul
- Pembuatan, penyuntingan, penyimpanan, dan pengelolaan proyek.
- Autosave lokal yang dinyatakan secara eksplisit dan status simpan yang terlihat.
- Draft cerita, karakter/lokasi, daftar adegan yang dapat disusun ulang, compiler prompt, pemilihan/upload referensi lokal, profil audio, serta timeline multi-track.
- Character/face/costume/voice/environment locks dan scene continuity adalah preferensi serta referensi untuk prompt, bukan jaminan konsistensi model.
- Rasio video: 9:16, 16:9, dan 1:1. Genre, durasi, framing, sudut dan gerak kamera mengikuti brief.
- Fitur yang butuh Ollama/ComfyUI/runtime TTS/worker FFmpeg menampilkan keadaan tidak tersedia secara spesifik sampai adapter/provider diuji dan dikonfigurasi. Tidak ada tombol generate palsu atau endpoint provider yang diasumsikan.
- Kunci/API credential hanya di server. Tidak ada panggilan eksternal berbayar/berkuota tanpa persetujuan.

## Fondasi backend
- API di route server Next.js; MySQL managed dari Webdev, memakai UUID, foreign key, timestamp, migrasi yang dapat diulang, dan pemisahan data oleh user.
- Manus OAuth/session tervalidasi untuk API privat. Jangan percaya user ID/role dari browser.
- Proyek dan koleksi media harus memiliki kepemilikan pemilik; validasi input dan error status eksplisit.
- Pisahkan frontend dari service adapter; `.env.example`, contoh/demo project, README lokal, schema SQL/migration.

## Fase
1. Fondasi UI/backend/database/auth, dashboard dan project management.
2. Story, Character, Environment.
3. Storyboard dan Prompt Compiler.
4. Adapter Image/Video (belum tersambung hingga provider ada).
5. Audio Studio (status provider dan profil suara; TTS hanya setelah availability diverifikasi).
6. Film Editor dan rendering hanya jika FFmpeg worker tersedia.
7. Pengujian, optimasi, keamanan.

## Batas platform yang disetujui pengguna
Stack yang digunakan adalah Next.js/React/TypeScript dan API Node yang sesuai runtime Webdev, serta database MySQL-compatible terkelola. Ini menggantikan permintaan FastAPI + PostgreSQL/Supabase pada lingkungan yang disepakati; pindah ke Supabase/FastAPI memerlukan perubahan infrastruktur terpisah.
