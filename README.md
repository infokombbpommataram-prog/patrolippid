# Patroli + Pangkalan Data PPID — BBPOM di Mataram (v3.1)

Monorepo implementasi arsitektur v3: Cloudflare Workers + Cloudflare KV + Google Sheet `PPID-DB` + Google Drive.

## Struktur

| Path | Isi |
|---|---|
| `apps/pangkalan` | Worker publik `informasipublik-bpommtr`: hanya membaca snapshot KV, pencarian klien, pengalihan 301, sitemap/robots, `/health`. |
| `apps/patroli` | Worker internal `patroli-ppid-bpommtr`: login Google, Admin CRUD, sinkron Drive berkursor, mesin status, antrean AI, black-box, heartbeat, ekspor. |
| `packages/shared` | Tipe domain, allowlist snapshot, validasi WA E.164, sesi HMAC, utilitas escape/format. |
| `packages/engine` | Logika murni: status item, sinkron Drive, antrean patroli, snapshot publik, perencana/chunking AI, pembatas laju, guard hasil AI. |
| `packages/data` | Klien Google Sheets/Drive (JWT RS256 WebCrypto), `SheetsPpidRepository`, `InMemoryPpidRepository`. |
| `data/checklist_seed.csv` | 101 item (76 Form Monev + 25 item tambahan). |
| `scripts/` | Template Sheet, pembuat folder Drive, impor manifest Sites. |

## Perintah

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build          # wrangler deploy --dry-run untuk kedua Worker
pnpm run deploy:all # deploy nyata (setelah wrangler login + KV id + secret)
```

CI (`.github/workflows/ci.yml`) menjalankan typecheck, test, dan dry-run build pada tiap push/PR ke `main`. Deploy manual lewat workflow **Deploy** atau `pnpm run deploy:all` dari laptop; rincian ada di `docs/SETUP.md` §6.

Impor sekali jalan manifest Google Site lama (tanpa crawl, tanpa Google API):

```bash
node scripts/impor_sites.mjs --manifest data/sites_manifest.csv --out data/dokumen_impor.csv
```

Format manifest dan batasan ada di komentar `scripts/impor_sites.mjs`; contoh di `data/sites_manifest.example.csv`.

## Halaman Admin

Dashboard status, item + detail dokumen/hasil AI, PIC, kategori, aturan periode, pengguna, pengalihan slug, antrean review, log audit/patroli, ekspor Form Monev (HTML cetak + CSV). Aksi tulis: buat/ubah item, PIC, kategori, aturan, pengguna, pengalihan, Terbitkan/Tarik dokumen, antrekan AI per kategori/item, koreksi/terima hasil AI, Ingatkan PIC via `wa.me`.

## Status Verifikasi

Yang **sudah** dijalankan: `pnpm typecheck`, `pnpm test` (unit test `shared`, `data`, `engine`), `pnpm build` (dry-run Wrangler, bukan deploy), dan uji lokal skrip impor dengan manifest contoh.

Yang **belum** diuji terhadap layanan nyata: Google Sheets/Drive API, OAuth Google, Gemini, Resend, Cloudflare KV/cron/deploy. ID model Gemini, kuota, batas CPU/subrequest, dan konfigurasi OAuth `workers.dev` wajib diverifikasi sebelum produksi. Lihat `docs/DECISIONS.md` dan `docs/SETUP.md`.
