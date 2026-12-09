# BRIEF untuk Coding Agent — Patroli PPID + Pangkalan Data PPID (BBPOM di Mataram)

Dokumen ini adalah **titik masuk**. Baca dulu seluruhnya, lalu baca `Rencana_Arsitektur_v3_Cloudflare_dan_Google_Sheet.md` (disebut **PLAN**) untuk rincian. Bila ada selisih, **PLAN menang**, kecuali bagian "Hal yang belum terverifikasi" di bawah.

File yang menyertai brief ini:

| File | Fungsi |
|---|---|
| `Rencana_Arsitektur_v3_Cloudflare_dan_Google_Sheet.md` (PLAN) | Arsitektur, model data, logika, roadmap final (v3.1) |
| `checklist_seed.csv` | Data awal tab `item`: 101 item (76 dari Form Monev + 25 item baru dari portal) |
| `pdf_mataram_untuk_dipindah.csv` | 19 PDF yang dipindahkan manual ke Drive (tugas manusia, bukan agent) |
| `Rancangan_Pemeriksaan_AI.md` (AI-SPEC) | Rancangan lengkap pemeriksaan AI: chunking, kuota, antrean, pembatas laju, guard, pengujian. **Menang atas PLAN untuk semua hal terkait AI.** |

---

## 1. Konteks

**Organisasi:** Balai Besar POM (BBPOM) di Mataram, unit pelaksana teknis Badan POM (regulator obat dan makanan Indonesia). **PPID** = Pejabat Pengelola Informasi dan Dokumentasi, yang wajib menyediakan informasi publik sesuai UU Keterbukaan Informasi Publik. Bahasa antarmuka dan data: **Bahasa Indonesia**.

**Kondisi sekarang:**
- Dokumen publik diunggah ke Google Drive, ditampilkan lewat **Google Site** (`https://sites.google.com/view/informasipublik-bpommtr/`, sekitar 33 sub-halaman), dan Google Site itu ditautkan dari website `https://mataram.pom.go.id/informasi-publik` (tiga tab: Berkala, Serta Merta, Setiap Saat).
- Mengedit menu dan halaman di Google Site merepotkan.
- Kelengkapan dan keterbaruan dipantau **manual** memakai Form Monev PPID (Excel, 76 jenis informasi, 5 kategori A–E, status: Lengkap / Perlu Update / Belum Ada).
- Sebagian dokumen ada di Drive, sebagian berupa PDF di server `mataram.pom.go.id/storage/informasipublik/` (akan dipindah ke Drive oleh manusia).

**Tujuan proyek:** membangun dua website di Cloudflare yang berbagi satu database (Google Sheet) dan satu Google Drive:

1. **Pangkalan Data PPID** (publik, baca saja): pengganti Google Site, menu dan isi diambil dari data.
2. **Patroli & Admin PPID** (internal, login): mengelola menu/item/PIC/dokumen, menjalankan patroli kelengkapan dan keterbaruan dokumen (dengan bantuan AI), dan menyediakan tombol **Ingatkan PIC** yang membuka `wa.me`.

Hasil yang diharapkan pengguna: laporan dokumen mana yang sudah diunggah, mana yang sudah/belum terupdate, mana yang belum ada, serta pengingat ke PIC.

---

## 2. Keputusan yang SUDAH FINAL (jangan diubah tanpa bertanya)

| Aspek | Keputusan |
|---|---|
| Hosting | **Cloudflare Workers** (Static Assets untuk file statis), domain `*.workers.dev`. Tidak memakai Vercel, Pages, GitHub Actions, atau Apps Script untuk produksi. |
| Database | **Google Sheet** (satu spreadsheet `PPID-DB`) sebagai sumber kebenaran. |
| File dokumen | **Google Drive** akun Gmail biasa (bukan Workspace), satu pohon folder. |
| Mode dokumen | Link langsung ke Drive (penampil Drive), **tanpa proxy**. |
| AI | Gemini `gemini-3.5-flash-lite` (ID dari dokumentasi Google; verifikasi lagi saat implementasi). AI hanya mengekstrak dan mengklasifikasi, **tidak memutuskan status**. |
| Deploy | Push ke GitHub → Cloudflare Workers Builds. |
| Notifikasi sistem | Email (layanan kirim email lewat HTTP, mis. Resend). |
| Pemeriksaan AI | **Manual, per menu/item**, tidak ada patroli AI otomatis. Batas: 15 RPM, 250.000 TPM, 500 RPD (disimpan di `config`). Hanya cron yang memanggil Gemini. |
| Pengingat PIC | Link `wa.me` (tanpa WhatsApp Business API). |
| Auto-terbit | File baru di folder item **langsung terbit** setelah lolos pemeriksaan dasar. |
| Unggah | PIC mengunggah langsung ke Drive (akun Google PIC diberi Editor). **Tidak ada unggah lewat aplikasi.** |
| LHKPN, Informasi yang Dikecualikan | Folder terpisah `PPID-Terbatas/`, tidak ditampilkan di situs publik. |
| Item baru | 25 item di luar Form Monev ditambahkan (`AN01–06`, `CN01–16`, `FN01–03`), `dari_form_monev = FALSE`. |
| Nama Worker (usulan, perlu konfirmasi) | `informasipublik-bpommtr` (publik), `patroli-ppid-bpommtr` (internal) |

---

## 3. Arsitektur ringkas

```
Drive PPID/{unit}/{item_id}/…  ──(Drive API, service account)──┐
Sheet PPID-DB ◄──(Sheets API, service account)──► Worker "patroli"
                                                    ├ fetch: Admin & Patroli (login Google, allowlist di Sheet)
                                                    ├ scheduled: sinkron Drive → aturan → AI → status → tulis Sheet
                                                    ├ scheduled: bangun SNAPSHOT publik → Cloudflare KV
                                                    └ scheduled: black-box crawl + heartbeat
Cloudflare KV (snapshot) ◄── baca saja ── Worker "pangkalan" (publik, tidak pernah memanggil Sheets)
Uptime monitor luar → /health kedua Worker
```

Prinsip yang tidak boleh dilanggar:

1. **Situs publik tidak memanggil Google Sheets/Drive API pada saat request.** Ia hanya membaca snapshot di KV.
2. **Snapshot hanya memuat kolom yang diizinkan (allowlist).** Nomor WhatsApp, email, status internal, dan hasil AI **tidak boleh** masuk snapshot.
3. **Satu penulis per kolom** di Sheet (tabel di PLAN §5.2) untuk mencegah tabrakan penulisan.
4. **Semua akses data lewat satu lapisan** (`packages/data`), agar Sheet bisa diganti D1 di kemudian hari tanpa menulis ulang aplikasi.

---

## 4. Struktur repo yang diharapkan

```
/
├─ apps/
│   ├─ pangkalan/      Worker publik (render halaman dari snapshot KV, pencarian, /health)
│   └─ patroli/        Worker internal (API + UI admin + cron + /health)
├─ packages/
│   ├─ data/           Klien Sheets/Drive, tipe, validasi (zod), repositori per tab
│   ├─ engine/         Mesin status (fungsi murni) + tes
│   ├─ shared/         Util: slug, URL, format tanggal/periode, WA link, tipe
│   └─ ui/             Komponen UI bersama (opsional)
├─ data/               checklist_seed.csv (salinan), skrip impor
├─ docs/               PLAN + BRIEF ini
├─ .github/workflows/  CI (lint, typecheck, test)
└─ README.md           Cara setup dan deploy
```

Saran stack (boleh diganti bila ada alasan kuat, catat alasannya di README): **TypeScript**, pnpm workspaces, **Hono** di kedua Worker (render sisi server untuk publik; Hono API + UI web untuk internal), `zod` untuk validasi, `vitest` untuk tes, `wrangler` untuk deploy. Antarmuka berbahasa Indonesia, ramah seluler, aksesibel.

---

## 5. Rahasia dan konfigurasi

Semua rahasia lewat `wrangler secret` / variabel lingkungan Cloudflare. **Jangan commit** ke repo. Sediakan `.env.example` dan `docs/SETUP.md`.

| Nama | Isi |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Kunci service account (Sheets + Drive, read; Sheet = editor) |
| `SHEET_ID` | ID spreadsheet `PPID-DB` |
| `GEMINI_API_KEY` | Kunci Gemini |
| `EMAIL_API_KEY`, `EMAIL_FROM` | Layanan kirim email |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Login Google untuk Admin |
| `SESSION_SECRET` | Penanda tangan cookie sesi |
| `PUBLIC_BASE_URL`, `PATROLI_BASE_URL` | Alamat kedua Worker (untuk heartbeat dan black-box) |
| KV namespace `SNAPSHOT`, KV `STATE` | Snapshot publik dan kursor/antrean patroli |

Parameter yang bisa diubah tanpa deploy ada di tab `config` dan `aturan` di Sheet (PLAN §5).

---

## 6. Model data (ringkas; rincian di PLAN §5)

Tab Sheet: `kategori`, `unit`, `pic`, `item`, `aturan`, `dokumen`, `hasil_ai`, `status_item`, `patrol_run`, `patrol_temuan`, `reminder_log`, `audit_log`, `pengguna`, `pengalihan`, `config`.

Catatan implementasi penting:
- **Baca kolom berdasarkan nama header, bukan indeks**, supaya urutan kolom boleh berubah.
- Validasi setiap baris saat dibaca (zod); baris tidak valid dicatat sebagai temuan, jangan membuat seluruh proses gagal.
- Tab `item` memuat `pic_nama` (dropdown) dan `pic_id`/`wa_e164` (rumus). **Jangan percaya rumus**: selalu sambungkan ulang lewat `pic_id` dari tab `pic` saat membaca.
- Penulisan massal lewat `batchUpdate` / append dalam satu panggilan. Baca ulang baris sebelum menulis sel yang dimiliki dua penulis (tab `dokumen`).
- Kuota Sheets kecil (sekitar 60 permintaan per menit per pengguna; verifikasi). Gunakan `batchGet`, cache sesi, dan hindari baca per baris.

---

## 7. Logika inti yang harus dibangun dan DIUJI

### 7.1 Mesin status (`packages/engine`, fungsi murni, tanpa I/O)

Input: item, aturan, dokumen (beserta `hasil_ai`), tanggal acuan. Output: salah satu dari `LENGKAP`, `PERLU_UPDATE`, `BELUM_ADA`, `BERMASALAH`, `PERLU_REVIEW` beserta alasan, periode terdeteksi, dan periode wajib. Pohon keputusan ada di PLAN §6.3. Tipe cek: `periode`, `statis`, `event`, `link`, `jumlah`.

Tes minimal (tanggal acuan dapat diinjeksikan):
- Aturan `tahunan_T-1` (tenggat 31 Maret, tahun wajib T-1): acuan **9 Des 2026** → wajib **2025**; dokumen 2025 → `LENGKAP`, dokumen 2024 → `PERLU_UPDATE`, tidak ada dokumen → `BELUM_ADA`.
- Acuan **1 Feb 2026** (sebelum tenggat) → wajib **2024**; dokumen 2024 → `LENGKAP`.
- Aturan `tahun_berjalan` (grace 30 hari): acuan 15 Jan 2026, dokumen 2025 → masih `LENGKAP` (dalam grace); acuan 15 Feb 2026 → `PERLU_UPDATE`.
- Dokumen terbit tetapi `akses_publik_ok = false` → `BERMASALAH`.
- Dokumen terbit di Sheet tetapi tidak tampil di situs publik (hasil black-box) → `BERMASALAH`.
- Keyakinan AI di bawah ambang atau periode tak terbaca → `PERLU_REVIEW`.
- Tipe `event`: dokumen terakhir lebih lama dari N hari → `PERLU_UPDATE`.
- Item `tampil_publik = FALSE` / `folder_terbatas = TRUE`: tetap dinilai, tidak pernah masuk snapshot.

### 7.2 Sinkron Drive dan auto-terbit

- Untuk tiap item aktif, daftar isi `drive_folder_id` (Drive API v3 `files.list`, `fields` secukupnya).
- File baru → baris `dokumen`. Pemeriksaan dasar: bisa dibuka tanpa login, ukuran > 0, MIME didukung. Lolos → `terbit` (selama `auto_terbit` global dan per item TRUE). Gagal → `draf` + temuan.
- Deteksi perubahan: `modifiedTime` + `md5Checksum`/`headRevisionId` → `versi_hash`. Hanya dokumen baru atau berubah yang diproses AI.
- Judul tampil dari nama file yang dirapikan (dapat diubah admin).

### 7.3 Ekstraksi AI (Fase 3)

**Ikuti `Rancangan_Pemeriksaan_AI.md` (AI-SPEC) sepenuhnya.** Ringkasannya:

- Pemeriksaan **dipicu operator per menu atau per item**, tidak otomatis. Dialog menampilkan estimasi permintaan, token, waktu, dan sisa kuota harian sebelum mulai.
- Satu dokumen = satu permintaan pada kasus normal (baca halaman sampul, bukan seluruh dokumen). Eskalasi maksimal satu kali. Dokumen bertipe `jumlah` dibaca dengan jendela ±20 halaman, maksimal 5 jendela, digabung oleh kode. Maksimal 5 permintaan per dokumen.
- Hemat RPD: hanya dokumen baru atau berubah (cache per `versi_hash` + `prompt_version` + model), hanya 3 dokumen terbaru per item, tipe `link` dilewati. RPM dan RPD yang mengikat, bukan TPM, jadi potongan boleh besar (sasaran ±8–12 ribu token).
- Antrean berkursor dan pembatas laju jendela geser; batas aman 80% (12 RPM, 200.000 TPM, 400 RPD). Hanya `scheduled` (cron tiap menit) yang memanggil Gemini. Tangani 429 dengan `Retry-After`.
- Guard hasil oleh kode (kutipan harus ada di teks, tahun wajar, tahun nama file vs AI). Isi dokumen diperlakukan sebagai data, bukan instruksi.

Keluaran JSON terstruktur (response schema), contoh:

```json
{
  "jenis_dokumen": "Laporan Kinerja Instansi",
  "item_id_dugaan": "A12",
  "tahun": 2025,
  "periode_mulai": "2025-01-01",
  "periode_akhir": "2025-12-31",
  "tanggal_dokumen": "2026-02-20",
  "unit": "BBPOM di Mataram",
  "sesuai_kategori": true,
  "status_dokumen": "final",
  "keyakinan": 0.92,
  "bukti_kutipan": "Laporan Kinerja Tahun 2025 ...",
  "catatan": ""
}
```

Aturan: **kutipan bukti wajib** (tanpa itu, anggap keyakinan rendah dan jadikan `PERLU_REVIEW`). Hasil disimpan per (`dokumen_id`, `versi_hash`) di tab `hasil_ai`. AI tidak menentukan status. Sampel acak 5–10% diaudit manual tiap bulan.

### 7.4 Snapshot publik

- Bangun dari Sheet; hanya dokumen `terbit` dan item `tampil_publik` dan `aktif`; hanya kolom allowlist (judul, tahun, kategori, slug, `drive_file_id`, tanggal pembaruan).
- Berversi: tulis `snapshot:v{n}` lalu ubah penunjuk `snapshot:current`. Jika gagal, situs tetap melayani versi sebelumnya.
- Dibangun ulang tiap ±15 menit bila ada perubahan, dan saat admin menekan **Terbitkan perubahan**.

### 7.5 Situs publik

URL stabil (PLAN §7.1): `/`, `/informasi/{kategori}`, `/informasi/{kategori}/{slug-item}`, `/dokumen/{id}` (pengalihan ke penampil Drive), `/tentang`, `/health`. Tabel `pengalihan` (slug lama → baru, HTTP 301). Pencarian di sisi klien dari indeks kecil di snapshot. Menu dari tab `kategori`. Lencana "Terakhir diverifikasi otomatis".

### 7.6 Tombol Ingatkan PIC

```ts
function linkIngatkan(item, pic, status) {
  const folder = `https://drive.google.com/drive/folders/${item.drive_folder_id}`;
  const teks = `Mohon update dokumen "${item.jenis_informasi}" (status: ${status}). Silakan unggah di: ${folder}. Terima kasih.`;
  return `https://wa.me/${pic.wa_e164}?text=${encodeURIComponent(teks)}`;
}
```
Validasi `wa_e164` (`62…`, tanpa `+` dan tanpa `0` depan). Klik dicatat di `reminder_log` lalu membuka `wa.me` di tab baru. Peringatan bila diklik ulang dalam 24 jam. Filter "belum pernah diingatkan" dan "sudah diingatkan tapi masih belum lengkap". Tes unit untuk pembuatan link dan format nomor.

### 7.7 Patroli terjadwal (batas Cloudflare)

Paket gratis Cloudflare membatasi CPU dan jumlah subrequest per eksekusi (verifikasi angka terkini). Rancang patroli sebagai **antrean berkursor**: cron tiap ±5 menit mengerjakan beberapa unit kerja (satu folder, satu kelompok link, satu dokumen AI), menyimpan kursor di KV `STATE`, dan menyelesaikan siklus harian secara bertahap. Setelah antrean selesai: hitung status semua item, tulis `status_item`, kirim ringkasan email, bangun snapshot. Pemeriksaan AI **bukan bagian** dari siklus harian ini: ia memakai antrean dan pembatas laju sendiri (AI-SPEC §6). Langkah AI kemungkinan butuh Workers Paid; ukur dulu, jangan mengasumsikan.

### 7.8 Saling pantau

- `/health` di kedua Worker: akses snapshot, versi snapshot, waktu patroli terakhir.
- Patroli mengecek Pangkalan Data tiap jam; Pangkalan Data mengecek Patroli dengan cron kecil. Gagal 3 kali berturut-turut → email.
- **Black-box**: patroli membuka situs publik sebagai pengunjung anonim dan mencocokkan dengan Sheet (dokumen `terbit` benar-benar tampil dan link Drive-nya bisa dibuka tanpa login). Ini pemeriksaan bernilai terbesar karena Sheet, Drive, dan Cloudflare satu rantai.

### 7.9 Admin & Patroli

Login Google dengan allowlist email di tab `pengguna`; peran `admin`, `operator`, `pic` (hanya item miliknya), `viewer`. Halaman: dashboard, tabel item, detail item (riwayat status, dokumen, kutipan AI, koreksi manual, Terbitkan/Tarik), pengelolaan kategori/item/**PIC**/aturan/pengguna/pengalihan, antrean review, log. Semua perubahan lewat aplikasi masuk `audit_log`. Ekspor Form Monev (Excel/PDF) memakai format form lama.

---

## 8. Roadmap dan kriteria selesai

Kerjakan **berurutan**. Selesaikan dan demonstrasikan tiap fase sebelum lanjut.

| Fase | Pekerjaan agent | Kriteria selesai |
|---|---|---|
| **0. Fondasi** | Inisialisasi monorepo, CI, `wrangler` config kedua Worker, `packages/data` (klien Sheets/Drive dengan service account), pembuat template Sheet `PPID-DB` dari PLAN §5.1 + impor `checklist_seed.csv`, `docs/SETUP.md` | Template Sheet dapat dibuat dan diisi; `data` dapat membaca/menulis tab dengan header; tes lulus |
| **1. Pangkalan Data + Admin** | Snapshot ke KV, situs publik, login, Admin CRUD (kategori, item, PIC, dokumen, Terbitkan/Tarik), impor sekali jalan dari Google Site, pengalihan slug | Semua dokumen di Sites tersedia di Pangkalan Data; admin dapat menambah menu tanpa developer; publik tidak memanggil Sheets saat request |
| **2. Patroli dasar (tanpa AI)** | Sinkron folder Drive, pemeriksaan dasar, cek link, black-box, heartbeat, mesin status (`BELUM_ADA`/`BERMASALAH`), dashboard, tombol Ingatkan PIC, email peringatan | Temuan cocok dengan pengecekan manual untuk 10 item sampel; tes mesin status lulus |
| **3. AI + aturan periode** | Seluruh AI-SPEC: perencana chunk, antrean + pembatas laju, pemicu per menu di Admin, guard hasil, koreksi manual, aturan tenggat dari tab `aturan`, `PERLU_UPDATE`/`PERLU_REVIEW` | Tes AI-SPEC §10 lulus (pembatas laju tidak pernah melebihi 12 RPM/400 RPD pada jam palsu); akurasi status ≥ 90% terhadap penilaian manual untuk 20 item sampel |
| **4. Peralihan** | Daftar tautan baru untuk portal `informasi-publik`, uji pemantau luar, ekspor Form Monev, dokumentasi operasi | Kegagalan satu situs terdeteksi dan diberi tahu dalam ≤ 1 jam |

---

## 9. Hal yang belum terverifikasi (WAJIB dicek, jangan diasumsikan)

1. **Struktur Google Site dan portal.** Daftar 33 slug dan peta tautan portal dibaca lewat ringkasan WebFetch (bukan HTML mentah). Hanya 1 dari 33 sub-halaman yang dibuka langsung. Daftar Setiap Saat halaman 1 menyebut 26 item tetapi hanya 21 yang terinci. Crawler impor harus memverifikasi ulang, termasuk folder Drive yang tertanam.
2. **Batas Cloudflare** (CPU, subrequest, jumlah cron, penulisan KV, kuota Queues, apakah Workers Paid diperlukan): cek dokumentasi resmi sebelum merancang batch.
3. **Kuota Google Sheets API dan Drive API** terbaru.
4. **ID model Gemini**, harga, dan **batas kuota** (15 RPM / 250.000 TPM / 500 RPD dari pengguna; hari reset kuota, cara hitung token PDF per halaman, apakah TPM menghitung keluaran, parameter tingkat berpikir dan skema respons untuk model ini): `gemini-3.5-flash-lite` (rilis 21 Juli 2026 menurut sumber web). Cek dokumentasi Google. Daftar lengkap di AI-SPEC §11.
5. **Layanan email** dari Worker (mis. Resend): kuota gratis dan kebutuhan verifikasi domain pengirim.
6. **Login Google** untuk domain `workers.dev` (redirect URI OAuth) dan apakah Cloudflare Access cocok sebagai alternatif.
7. **Perilaku Drive Gmail biasa**: pembagian "siapa saja dengan link", pengecekan akses anonim, dan batas unduh/penampil.

Bila ada hasil verifikasi yang bertentangan dengan PLAN, **hentikan bagian yang terdampak, catat di `docs/DECISIONS.md`, dan tanyakan ke manusia.**

---

## 10. Yang dikerjakan manusia (agent tidak bisa)

- Membuat akun Cloudflare dan memilih subdomain `workers.dev` serta nama Worker final.
- Membuat akun pemilik Drive/Sheet (akun khusus, 2FA, pemulihan oleh dua admin), service account Google Cloud, dan kunci OAuth.
- Membuat pohon folder Drive `PPID/{unit}/{item_id}/` dan `PPID-Terbatas/`, mengatur berbagi "siapa saja dengan link: pelihat" pada `PPID/`, membagikan Editor ke akun Google PIC, dan Pelihat/Editor ke service account.
- Memindahkan 19 PDF dari server website ke Drive (`pdf_mataram_untuk_dipindah.csv`).
- Mengisi PIC (nama, unit, nomor WhatsApp, email Google), meninjau `tipe_cek`/`frekuensi`/aturan tenggat 76 item, dan menetapkan penerima email peringatan.
- Mengganti tautan di `mataram.pom.go.id/informasi-publik` (CMS BPOM) setelah Pangkalan Data siap.

Skrip bantu pembuat folder (Apps Script, sekali pakai oleh pemilik) boleh disiapkan agent sebagai berkas `scripts/buat_folder.gs`, tetapi **tidak boleh** dianggap teruji sebelum dijalankan pemilik pada beberapa folder uji.

---

## 11. Aturan kerja untuk agent

**Lakukan:**
- Kerjakan per fase; commit kecil dengan pesan jelas; buka PR per fase.
- Tulis tes untuk `engine` dan `shared` sebelum menyambungkan UI.
- Tangani kegagalan API Google (kuota, 429/5xx) dengan *retry* terbatas dan backoff; catat ke `patrol_run`.
- Catat setiap keputusan teknis penting di `docs/DECISIONS.md`.
- Jaga agar situs publik tetap melayani snapshot lama saat apa pun gagal.

**Jangan:**
- Jangan menaruh rahasia di repo, log, atau frontend.
- Jangan memasukkan nomor WhatsApp, email PIC, atau kolom internal ke snapshot atau respons publik.
- Jangan membuat situs publik memanggil Sheets/Drive saat request.
- Jangan mengirim dokumen ke Gemini kecuali yang berstatus publik dan berada di pohon `PPID/` (tidak pernah dari `PPID-Terbatas/`).
- Jangan menulis kolom yang dimiliki penulis lain (PLAN §5.2).
- Jangan menambah layanan atau dependensi besar di luar stack yang diputuskan tanpa bertanya.
- Jangan membuat pemeriksaan AI berjalan otomatis (saat unggah, terjadwal harian, atau atas seluruh situs). Pemicunya hanya tombol operator per menu/item.
- Jangan memanggil Gemini dari tempat selain penjadwal (`scheduled`), agar pembatas laju tidak terlampaui.
- Jangan mengklaim sesuatu teruji bila belum dijalankan terhadap layanan sebenarnya.

**Tanya manusia bila:** hasil verifikasi bertentangan dengan PLAN; ada kebutuhan biaya (mis. Workers Paid); data nyata (struktur Sites, isi Sheet) berbeda dari asumsi; ada keputusan yang menyentuh publik (URL, domain, tampilan dokumen).

---

## 12. Langkah pertama yang disarankan

1. Baca PLAN lengkap dan `checklist_seed.csv`.
2. Buat repo dan kerangka monorepo (bagian 4) dengan CI.
3. Tulis `packages/engine` beserta tes (bagian 7.1). Ini tidak butuh akses Google dan dapat dijalankan sendiri.
4. Tulis `packages/data` dengan antarmuka repositori dan implementasi Sheets; sediakan implementasi *in-memory* untuk tes.
5. Siapkan skrip pembuat template Sheet dari PLAN §5.1 dan impor seed, lalu minta manusia melengkapi langkah di bagian 10 agar Fase 1 bisa berjalan terhadap data nyata.
