# Arsitektur AI VIDEO STUDIO

## Platform dan arsitektur inti

Aplikasi web menggunakan Next.js, React, TypeScript, Tailwind CSS, dan API Route Handlers di server Node.js. Proyek Webdev menyediakan runtime server dan database MySQL-compatible; koneksi diambil dari `DATABASE_URL` hanya di server. Skema aplikasi bersifat relasional dengan UUID, foreign key, timestamp, dan scope kepemilikan user. UI tetap dapat menyimpan draf kerja sementara di browser; penyimpanan server memerlukan sesi pengguna yang tervalidasi.

Supabase/PostgreSQL dan FastAPI tidak dipilih karena tidak tersedia sebagai runtime/database terkelola proyek ini. Integrasi lokal Ollama, ComfyUI, TTS, dan rendering video dirancang sebagai provider adapter. Rahasia provider hanya dibaca di server melalui environment variable. Adapter yang belum disiapkan harus dilaporkan sebagai belum dikonfigurasi; tidak ada API provider rekaan atau klaim bahwa pembuatan media berhasil.

## Desain

- **Arah gaya (pemenang):** editorial ruang kendali pascaproduksi film—panel grafit, label teknis, aksen warna amber-proyektor, dan aksen coral halus. Kemungkinan gaya sampel: cinematic control room 0.06; editorial film archive 0.04; minimal AI lab 0.03.
- **Prinsip:** hierarki visual jelas; alur produksi dapat dipindai; tindakan utama dekat dengan konten yang diedit; status konfigurasi dan penyimpanan selalu jujur.
- **Palet:** latar arang pekat untuk fokus dan mengurangi silau; permukaan sedikit lebih hangat untuk hierarki; amber menandai produksi dan tindakan aktif; hijau hanya untuk keadaan siap/sukses, merah untuk kegagalan.
- **Tata letak:** rel navigasi vertikal di desktop, header proyek tipis, kanvas kerja berlapis dan panel inspector kontekstual; layar kecil mengubah navigasi menjadi panel yang mudah dijangkau tanpa memaksakan desktop miniatur.
- **Motif:** garis frame/sprocket film, nomor scene monospaced, dan meter durasi timeline.
- **Interaksi:** autosave draf, feedback status dekat kontrol, modal singkat untuk aksi destruktif, kontrol nyaman disentuh, serta tombol generasi nonaktif dengan alasan yang dapat ditindaklanjuti saat provider belum siap.
- **Animasi:** transisi opacity/posisi kecil 140–200 ms; reduced-motion dihormati; tidak ada loop dekoratif.
- **Tipografi:** Inter untuk UI, DM Sans untuk judul, JetBrains Mono untuk metadata teknis; heading ringkas dan ukuran hierarkis.
- **Esensi merek:** ruang produksi semiotomatis bagi kreator independen, menjaga kendali kreatif sekaligus menjelaskan keterbatasan alat; tegas, sinematik, jujur.
- **Suara merek:** praktis dan ringkas. Contoh: “Mulai dari satu ide. Susun filmnya per adegan.” / “Provider belum tersambung—draf dan prompt tetap bisa disiapkan.”
- **Wordmark:** wordmark dua baris AI / VIDEO STUDIO dengan lambang aperture berbentuk frame; bukan teks polos sebagai satu-satunya identitas.
- **Warna merek:** amber hangat `#F5B642`.

## Batas implementasi

LLM/Gambar/Audio milik platform dapat menagih allowance atau saldo pemilik. Tidak dilakukan panggilan generasi live dalam implementasi ini tanpa persetujuan eksplisit atas biaya dan batas panggilan. Render MP4 memerlukan worker FFmpeg yang berjalan; UI tidak boleh menampilkan klaim ekspor berhasil sebelum worker/provider tersebut tersedia.
