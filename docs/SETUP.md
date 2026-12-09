# Panduan Setup & Operasi — Patroli + Pangkalan Data PPID v3

Panduan ini mencakup pekerjaan manusia (Google/Cloudflare), konfigurasi rahasia, deploy, cron, login, impor, dan batas yang belum terverifikasi.

## 1. Prasyarat

- Node.js 20+, pnpm 9 (`corepack enable` atau `npm i -g pnpm@9`).
- Akun Cloudflare dengan subdomain `workers.dev`.
- Akun Google khusus instansi (2FA, dua admin pemulihan) untuk Sheet dan Drive.
- Google Cloud project dengan **Google Sheets API**, **Google Drive API**, dan OAuth consent screen.

## 2. Google Sheet `PPID-DB`

1. Buat spreadsheet baru di akun khusus. Beri nama `PPID-DB`.
2. **Extensions → Apps Script**, tempel isi `scripts/init_sheet_template.gs`, jalankan `initPpidDbTemplate()`. Skrip membuat 16 tab + header (termasuk `ukuran_bytes`, `mime_type`, `link_wajib`, `pengalihan`, `pengguna`, `config`, `ai_job`).
3. Impor **data tanpa baris header** dari `data/checklist_seed.csv` ke tab `item` mulai baris 2 (kolom sudah sejajar dengan template; kolom `ai_cek`, `ai_maks_dok`, `link_wajib` boleh dikosongkan). File berisi 101 item (76 Form Monev + 25 tambahan).
4. Isi tab `pic`: `pic_id, nama, unit_id, wa_e164, email_google, aktif`. Nomor WA format `628…` tanpa `+`/`0`.
5. Isi tab `pengguna` minimal satu admin: `email, peran (admin/operator/pic/viewer), aktif (TRUE)`.
6. Periksa tab `config`: `ambang_keyakinan_ai`, `email_peringatan`, `auto_terbit`, dan parameter AI bila ingin mengubah default.
7. Jika Sheet dibuat dari template versi lama, tambahkan manual kolom baru: `item.link_wajib`, `dokumen.ukuran_bytes`, `dokumen.mime_type`, `hasil_ai.koreksi_tahun/koreksi_periode_mulai/koreksi_periode_akhir/dikoreksi_oleh/dikoreksi_pada`.

Catatan: aplikasi membaca header, bukan posisi kolom. Baris yang tidak valid dilewati dan ditampilkan sebagai peringatan di dashboard.

## 3. Google Drive

1. Tempel `scripts/buat_folder.gs` di Apps Script spreadsheet `PPID-DB`, jalankan `buatPohonFolderPpid()`.
   Skrip membuat `PPID/{unit}/{item_id}/` + `PPID-Terbatas/`, mengisi `drive_folder_id`, dan membagikan folder unit ke email PIC.
2. Bagikan `PPID/` sebagai **Siapa saja yang memiliki link: Pelihat**. Jangan taruh draf/rahasia di pohon ini.
3. `PPID-Terbatas/` tidak dibagikan lewat link; hanya pemilik, admin, dan service account.
4. Bagikan Sheet `PPID-DB` sebagai **Editor** dan `PPID/` + `PPID-Terbatas/` sebagai **Pelihat** ke email service account.
5. PIC harus menjadi **Editor** pada folder unitnya agar bisa mengunggah; `wa.me` hanya membuka chat, tidak mengunggah file.

## 4. Service Account & OAuth

1. Aktifkan Sheets API dan Drive API.
2. Buat Service Account, unduh JSON key. Simpan isinya sebagai secret `GOOGLE_SERVICE_ACCOUNT_JSON` (satu baris JSON; jangan commit).
3. Buat **OAuth Client ID** tipe Web Application.
   - Authorized redirect URI: `https://patroli-ppid-bpommtr.infokom-bbpommataram.workers.dev/auth/callback`
   - Untuk dev lokal, tambahkan juga `http://localhost:8787/auth/callback`.
   - Bila memakai domain/akun Cloudflare lain, sesuaikan dengan URL Worker Patroli Anda.
4. Simpan `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, dan `SESSION_SECRET` acak ≥32 karakter.

Login hanya mengizinkan email yang ada di tab `pengguna` dengan `aktif = TRUE`. Email lain mendapat 403. Peran `viewer` hanya membaca; `pic` hanya melihat item yang `pic_id`-nya terhubung ke email Google di tab `pic` (isi `email_google` PIC dengan benar). Menu PIC dan Log hanya untuk `admin`/`operator`.

## 5. Cloudflare KV & Konfigurasi Worker

KV untuk akun ini **sudah dibuat dan diisi** di kedua `wrangler.toml`:

| Binding | ID | Dipakai |
|---|---|---|
| `SNAPSHOT` | `b3ed0b539095416eb3f5aa3e0e7040de` | kedua Worker |
| `STATE` | `1f7b016e7b3042d99c7aca503a4a03ff` | kedua Worker |

Bila memakai akun Cloudflare lain, buat ulang lalu ganti id:

```bash
npx wrangler kv namespace create SNAPSHOT
npx wrangler kv namespace create STATE
```

URL Worker untuk akun ini (subdomain `infokom-bbpommataram`):

- Publik: `https://informasipublik-bpommtr.infokom-bbpommataram.workers.dev`
- Patroli: `https://patroli-ppid-bpommtr.infokom-bbpommataram.workers.dev`

Var penting:

- `PATROLI_BASE_URL` — URL Worker internal, dipakai redirect OAuth dan heartbeat publik.
- `PUBLIC_BASE_URL` — URL Worker publik, dipakai black-box dan heartbeat patroli.
- `PATROL_BATCH_SIZE` — jumlah unit per tick patroli (default 2, maksimal 10).
- `GEMINI_MODEL` — default `gemini-3.5-flash-lite`; **verifikasi ID model aktif** sebelum produksi.

Secret Worker Patroli (jalankan dari folder `apps/patroli`):

```bash
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
npx wrangler secret put SHEET_ID
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put EMAIL_API_KEY       # Resend, opsional
npx wrangler secret put EMAIL_FROM
npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID
npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET
npx wrangler secret put SESSION_SECRET
```

`EMAIL_API_KEY`/`EMAIL_FROM` opsional; tanpa itu ringkasan dan peringatan hanya tercatat di log/status. `DEV_AUTH_EMAIL` hanya untuk pengembangan lokal, jangan diisi di produksi.

Worker Pangkalan hanya membutuhkan binding KV (`SNAPSHOT`, opsional `STATE`) dan var `PATROLI_BASE_URL`; tidak ada secret Google.

## 6. Deploy

Deploy dari laptop (butuh `npx wrangler login` sekali):

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build                     # dry-run kedua Worker
pnpm deploy:pangkalan          # deploy Worker publik
pnpm deploy:patroli            # deploy Worker internal
# atau keduanya (dengan preflight): pnpm run deploy:all
```

Deploy lewat GitHub Actions: jalankan workflow **Deploy** (Actions → Deploy → Run workflow). Siapkan sekali di repository:

1. Settings → Secrets and variables → Actions → New repository secret:
   - `CLOUDFLARE_API_TOKEN` — token dengan izin *Workers Scripts:Edit* + *Workers KV Storage:Edit*.
   - `CLOUDFLARE_ACCOUNT_ID` — ID akun Cloudflare (`cee742fc4dc2975661df81944d0fa373` untuk akun ini).
2. Settings → Environments → `production` (opsional: tambahkan required reviewer).
3. Isi `id` KV namespace nyata di kedua `wrangler.toml` **sebelum** deploy; placeholder akan menggagalkan deploy.
4. Secret Worker (Google, Gemini, sesi) cukup dipasang sekali dari laptop dengan `wrangler secret put`; nilainya tetap tersimpan di Cloudflare dan dipakai ulang saat deploy berikutnya. Workflow tidak menyentuh secret.

CI berjalan otomatis di setiap push/PR ke `main` (`.github/workflows/ci.yml`): install, typecheck, test, dry-run build — tanpa kredensial. Deploy hanya manual agar tidak ada rilis tak sengaja.

Setelah deploy pertama:

1. Buka `https://<patroli>/auth/login`, login dengan email admin.
2. Tekan **Terbitkan Snapshot** di dashboard agar situs publik punya data.
3. Jalankan satu batch patroli, lalu biarkan cron melanjutkan.
4. Buka situs publik dan `/health` kedua Worker.

## 7. Cron

`apps/patroli/wrangler.toml` memakai empat trigger:

| Cron | Tugas |
|---|---|
| `* * * * *` | Memproses antrean AI yang **dibuat manual** oleh operator (maks. 12 RPM / 200k TPM / 400 RPD). |
| `*/5 * * * *` | Satu batch patroli non-AI: sinkron folder Drive, cek link, black-box. |
| `*/15 * * * *` | Terbitkan snapshot KV bila isi berubah. |
| `0 * * * *` | Heartbeat ke situs publik; kirim email setelah 3 kegagalan. |

`apps/pangkalan` memakai `*/30 * * * *` untuk mengecek `/health` Patroli. Cron **tidak** membuat job AI otomatis dan **tidak** mengirim dokumen ke Gemini tanpa job manual. Jika RPD habis, job berstatus `ditunda_kuota`; setelah kuota reset operator menekan **Lanjutkan antrean AI**.

Paket gratis Cloudflare membatasi CPU/subrequest dan jumlah cron. Sinkronisasi Drive per batch diperkirakan cukup; AI/PDF kemungkinan memerlukan Workers Paid. Verifikasi batas terbaru sebelum produksi.

## 8. Pengembangan Lokal

1. Salin `.env.example` ke `.dev.vars` di masing-masing app; isi nilai uji.
2. Jalankan `pnpm --filter @ppid/pangkalan dev` dan `pnpm --filter @ppid/patroli dev`.
3. Untuk login tanpa OAuth, isi `DEV_AUTH_EMAIL` dengan email yang ada di tab `pengguna`, lalu buka `/auth/dev`.
4. Snapshot lokal disimpan di KV emulator Wrangler; jalankan **Terbitkan Snapshot** setelah mengubah data.

## 9. Impor dari Google Site Lama

`scripts/impor_sites.mjs` memetakan manifest hasil verifikasi manusia ke CSV tab `dokumen`. Skrip tidak merayapi Sites dan tidak memanggil Google API.

```bash
node scripts/impor_sites.mjs --manifest data/sites_manifest.csv --out data/dokumen_impor.csv
```

Kolom manifest: `halaman_sites, slug_item, judul_dokumen, drive_file_id, tahun, url_sumber`. `slug_item` boleh slug atau `item_id`. Semua baris masuk sebagai `draf` dengan `akses_publik_ok = FALSE`; admin meninjau, mencocokkan, lalu menerbitkan. Verifikasi 33 halaman Sites dan folder Drive tertanam tetap tugas manusia (BRIEF §9).

## 10. Verifikasi Sebelum Produksi

- [ ] Sheet dapat dibaca/ditulis service account; tidak ada baris ditolak di dashboard.
- [ ] OAuth redirect `workers.dev` berhasil; email di luar `pengguna` ditolak 403.
- [ ] Snapshot publik hanya memuat item `tampil_publik`, bukan `folder_terbatas`, dan tanpa WA/email/status/AI.
- [ ] File Drive tanpa akses publik menjadi `draf`/temuan, bukan `terbit`.
- [ ] Cron berjalan; kursor patroli tidak macet; heartbeat mengirim peringatan setelah 3 gagal.
- [ ] Kuota AI tidak terlampaui pada uji jam palsu/unit test; ID model dan harga sesuai dokumentasi terbaru.
- [ ] Email Resend terverifikasi domain; Worker Paid dievaluasi bila AI/PDF melewati batas gratis.
