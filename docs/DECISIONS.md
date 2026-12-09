# Catatan Keputusan Teknis (DECISIONS.md)

1. **Arsitektur v3 (Cloudflare Workers + KV + Google Sheet + Drive Gmail biasa):**
   - Situs publik (`apps/pangkalan`) membaca **hanya dari Cloudflare KV snapshot** untuk menghindari batas kuota Google Sheets API serta menjaga agar nomor WhatsApp PIC dan email tidak pernah bocor ke publik.
   - Autentikasi Service Account Google diimplementasikan menggunakan **WebCrypto RS256** (`packages/data/src/googleAuth.ts`) agar berjalan native di Cloudflare Workers tanpa dependensi Node.js berat.
2. **Abstraksi Repositori (`packages/data`):**
   - Seluruh akses data dibungkus antarmuka `PpidRepository` (`SheetsPpidRepository` & `InMemoryPpidRepository`) agar migrasi ke Cloudflare D1 di masa depan tidak memerlukan penulisan ulang logika bisnis.
3. **Mesin Status Murni (`packages/engine`):**
   - Evaluasi status (`LENGKAP`, `PERLU_UPDATE`, `BELUM_ADA`, `BERMASALAH`, `PERLU_REVIEW`) murni ditentukan oleh kode/aturan dari tab `aturan`, bukan oleh AI.
4. **UI Admin server-rendered:** memakai Hono + HTML/CSS sederhana, bukan React, agar tetap dalam stack yang disetujui dan ringan di Worker. Tampilan responsif dan memakai `escapeHtml` untuk semua data Sheet.
5. **Sesi login:** cookie HMAC-SHA256 bertanda tangan (`ppid_sesi`), `HttpOnly`, `Secure`, `SameSite=Lax`, masa berlaku 8 jam. Allowlist dari tab `pengguna`; email nonaktif/tidak terdaftar → 403. Peran `pic` dibatasi ke item dengan `pic_id` yang `email_google`-nya cocok; menu PIC/Log khusus admin/operator. Belum ada CSRF token eksplisit; `SameSite=Lax` mengurangi risiko POST lintas situs. Jika kebutuhan keamanan meningkat, tambahkan token CSRF per form.
6. **Batas AI:** kode memakai **12 RPM / 200.000 TPM / 400 RPD** (faktor keamanan 0,8 dari batas paket 15/250.000/500), mengikuti AI-SPEC dan instruksi pengguna. PLAN menyebut angka paket mentah; angka safety yang dipakai di `DEFAULT_AI_CONFIG`.
7. **Pemicu AI:** job AI hanya dibuat manual oleh operator (per kategori/menu atau per item). Cron `* * * * *` hanya memproses antrean; tidak ada pembuatan job otomatis dan tidak ada pemanggilan Gemini dari route HTTP. Jika RPD habis, job menjadi `ditunda_kuota` dan tidak lanjut sendiri sampai operator menekan **Lanjutkan antrean AI**.
8. **Antrean & pembatas laju di KV:** antrean rinci, ledger token, dan status job disimpan di KV `STATE`; ringkasan job ditulis ke Sheet `ai_job` sekali per tick/perubahan status. KV tidak atomik, sehingga tick yang tumpang-tindih secara teori dapat terjadi; faktor keamanan 80% menyerap kelebihan kecil. Durable Object dapat dipertimbangkan bila masalah balapan muncul.
9. **Manual correction menang:** baris `hasil_ai` baru dengan `koreksi_tahun`/`dikoreksi_oleh` menimpa hasil AI saat evaluasi. Menerima hasil AI juga dicatat sebagai koreksi (tahun AI dipertahankan). Audit tercatat di `audit_log`.
10. **Keterbatasan ekstraksi dokumen:** jalur AI saat ini hanya mengunduh berkas PDF (`alt=media`) dan mengirimkannya sebagai `inline_data` utuh. Google Docs/Sheets/Slides belum diekspor ke teks/PDF, dan pemilihan rentang halaman (`planDocumentChunks`) belum benar-benar memotong PDF per halaman karena belum ada pustaka pemotong PDF. Saat ini maksimal 3 dokumen terbaru per item dipilih dan diproses manual. Ini **belum teruji** dan harus diperbaiki bila dokumen besar, scan, atau Google Docs banyak dipakai.
11. **Impor Sites:** `scripts/impor_sites.mjs` memetakan manifest hasil verifikasi manusia ke baris `dokumen` CSV. Skrip tidak merayapi Google Sites, tidak memanggil Google API, dan tidak mengklaim paritas otomatis. Crawler/verifikasi 33 halaman dan folder Drive tertanam tetap tugas manusia.
12. **Snapshot berversi:** snapshot baru ditulis ke kunci `snapshot:vN`; `snapshot:current` hanya dipindahkan setelah penulisan berhasil. Situs publik tetap melayani versi lama bila pembuatan snapshot gagal.
13. **Build & verifikasi:** `pnpm build` hanya menjalankan `wrangler deploy --dry-run` untuk kedua Worker. Tidak ada deploy nyata, tidak ada kredensial nyata, dan tidak ada klaim bahwa Google Sheets/Drive/OAuth/Gemini/Resend/Cloudflare cron telah diuji.
14. **Hal yang perlu diverifikasi sebelum produksi (BRIEF §9):**
    - Batas CPU/subrequest paket gratis Cloudflare saat sinkronisasi AI (kemungkinan perlu Workers Paid US$5/bulan).
    - ID model Gemini terbaru (`gemini-3.5-flash-lite` atau versi aktif), harga, kuota, hari reset, cara hitung token PDF, dan dukungan `responseSchema`.
    - Kuota Google Sheets/Drive API terbaru dan perilaku berbagi "siapa saja dengan link" pada Drive Gmail biasa.
    - Login Google untuk domain `workers.dev` (redirect URI OAuth) dan verifikasi domain pengirim Resend.
    - Batas jumlah cron trigger dan penulisan KV per hari pada paket yang dipakai.
