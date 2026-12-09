# Rencana Arsitektur v3 — Patroli + Pangkalan Data PPID BBPOM di Mataram

Versi 3.1 (final) · 9 Desember 2026 · Menggantikan v2 sesuai keputusan: **semua di Cloudflare, database Google Sheet, Drive Gmail biasa**. Seluruh pertanyaan terbuka sudah dijawab (bagian 13).

---

## 1. Keputusan final dan konsekuensinya

| # | Keputusan | Konsekuensi untuk rancangan |
|---|---|---|
| 1 | Database = **Google Sheet** | Sheet jadi sumber kebenaran. Situs publik **tidak** membaca Sheet langsung, tetapi membaca *snapshot* hasil sinkronisasi (bagian 3). |
| 2 | Hosting = **Cloudflare** | Dua aplikasi Cloudflare (Workers dengan Static Assets, atau Pages), job terjadwal via Cron Triggers. Tidak ada Apps Script, GitHub Actions, atau Vercel. |
| 3 | Domain = **`workers.dev`** | Nama Worker dan subdomain akun tidak bisa diganti tanpa mengubah semua tautan di portal. Pilih nama final sebelum tautan dipasang (bagian 7.1). Ada alur pengalihan untuk perubahan slug. |
| 4 | Drive = **Gmail biasa** | Berbagi "siapa saja dengan link" bisa dipakai. Service account tidak bisa menjadi pemilik file, jadi **unggah lewat aplikasi (Mode B) ditiadakan**. PIC mengunggah langsung ke Drive. |
| 5 | Mode dokumen = **link langsung Drive** | Dokumen ditampilkan lewat penampil Drive. |
| 6 | PIC didaftar di menu khusus, item memilih nama dari dropdown, nomor WhatsApp ikut otomatis | Tab/menu `pic` dan relasi lewat `pic_id` (bagian 5). |
| 7 | Link dalam pesan = **folder Drive item** | Setiap item punya `drive_folder_id`. |
| 8 | 19 PDF dipindah ke Drive; tidak ada dokumen di server website | Semua dokumen satu tempat (Drive). Daftar 19 file disiapkan di `pdf_mataram_untuk_dipindah.csv`. |
| 9 | Tenggat laporan **bisa diatur** | Tab `aturan` dan `config` di Sheet, bisa diubah tanpa deploy. |
| 10 | Portal `informasi-publik` diganti tautan ke Pangkalan Data, **langsung ke halaman tiap informasi** | URL per kategori dan per item harus stabil (bagian 7). |
| 11 | Item portal di luar Form Monev **ditambahkan sebagai item baru** | 25 item baru (`AN01–AN06`, `CN01–CN16`, `FN01–FN03`), `dari_form_monev = FALSE`, tipe cek `statis` (bagian 9.4). |
| 12 | **Auto-terbit langsung** | File baru di folder item langsung tampil di situs setelah lolos pemeriksaan dasar (bagian 6.4). |
| 13 | Semua PIC **sudah punya akun Google** | Akses Editor bisa dibagikan sejak Fase 0. |
| 14 | Peringatan sistem lewat **email** | Pengiriman email dari Worker memakai layanan kirim email (bagian 3.1). |
| 15 | **LHKPN** dan **Informasi yang Dikecualikan** tetap di folder terpisah | Di luar pohon `PPID/`, tidak ditampilkan isinya di situs publik (bagian 4.4). |
| 16 | Domain **`workers.dev`** | Aplikasi memakai Workers (bukan Pages). Format alamat dan nama diatur di bagian 7.1. |

---

## 2. Peringatan jujur: Google Sheet sebagai database

Sheet bisa dipakai untuk skala ini (±76 item dan beberapa ratus dokumen), tetapi punya batas yang harus dirancang sejak awal:

| Batas Sheet | Dampak | Cara rancangan menanganinya |
|---|---|---|
| Kuota API kecil (sekitar 60 permintaan per menit per pengguna; verifikasi angka terbaru) | Kunjungan publik bisa menghabiskan kuota dan membuat situs error | Situs publik hanya membaca **snapshot** di Cloudflare KV, tidak pernah memanggil Sheets saat ada pengunjung |
| Tidak ada transaksi dan penguncian baris | Dua penulis menulis ke baris yang sama bisa saling menimpa | **Satu penulis per kolom** (bagian 5.2) dan pembacaan ulang sebelum menulis |
| Tidak ada kontrol akses per baris atau kolom | Nomor WhatsApp PIC ada di file yang sama | Sheet hanya dibagikan ke akun admin dan service account. Snapshot publik memakai **daftar kolom yang diizinkan**, nomor tidak pernah masuk ke sana |
| Tidak ada skema yang ditegakkan | Salah ketik status atau tanggal merusak logika | Validasi data (dropdown) di Sheet, ditambah validasi di kode saat membaca |
| Satu akun pemilik | Gmail biasa yang hilang akses berarti data hilang | Akun khusus dengan 2FA, pemulihan oleh dua admin, salinan cadangan harian (bagian 12) |

Semua akses data dibungkus satu lapisan (`packages/data`) sehingga bila kelak Sheet terasa sempit, pindah ke Cloudflare D1 tidak perlu menulis ulang aplikasi.

---

## 3. Arsitektur

```
 Google Drive (Gmail, satu pohon)            Google Sheet "PPID-DB" (sumber kebenaran)
   PPID/{unit}/{item_id}/…                     tab: kategori, item, pic, aturan, dokumen,
   publik-baca via link                              status_item, hasil_ai, patrol_*,
   PIC = Editor di folder unitnya                    reminder_log, audit_log, config, pengguna
        │ baca (service account)                         ▲ baca/tulis (service account)
        │                                                │
        ▼                                                │
 ┌───────────────────────────────────────────────────────┴─────────────────────┐
 │  Worker "patroli"  (Cloudflare)                                              │
 │   • fetch: aplikasi Admin & Patroli (login Google, daftar email diizinkan)   │
 │   • scheduled (Cron): sinkron Drive → aturan → AI → status → tulis Sheet     │
 │   • scheduled: BUAT SNAPSHOT PUBLIK → tulis ke KV                            │
 │   • scheduled: black-box crawl Pangkalan Data + heartbeat                    │
 └──────────────┬──────────────────────────────────────────────────▲────────────┘
                │ snapshot (tanpa nomor WA)                         │ /health, crawl anonim
                ▼                                                   │
 ┌──────────────────────────────┐                                   │
 │ Cloudflare KV (snapshot)      │◄── baca saja ──┐                 │
 └──────────────────────────────┘                  │                 │
                                      ┌────────────┴─────────────┐   │
                                      │ Worker "pangkalan" (publik)├──┘
                                      │ halaman + pencarian        │
                                      │ cron kecil: cek /health    │
                                      └────────────────────────────┘
         Pengawas luar (uptime gratis) → mengecek kedua /health
```

Prinsip: **tulis ke Sheet oleh aplikasi internal, baca publik dari snapshot.** Perubahan data baru tampil di situs publik setelah snapshot dibuat ulang (otomatis tiap beberapa menit atau saat admin menekan **Terbitkan perubahan**).

### 3.1 Teknologi

| Lapisan | Pilihan |
|---|---|
| Repo dan deploy | GitHub monorepo → Cloudflare Workers Builds / Pages (deploy otomatis saat push ke `main`, pratinjau per cabang) |
| Aplikasi publik | Astro atau framework server-render ringan di Workers, membaca KV |
| Aplikasi internal | Worker API (mis. Hono) + antarmuka web (React/Vite) |
| Akses Google | Service account (JWT RS256 ditandatangani dengan WebCrypto di Worker) untuk Sheets API dan Drive API |
| Penyimpanan snapshot | Cloudflare KV |
| AI | `gemini-3.5-flash-lite` lewat HTTP dari Worker |
| Peringatan sistem | **Email**, dikirim dari Worker lewat layanan kirim email lewat HTTP (mis. Resend; verifikasi kuota gratis dan syarat verifikasi domain pengirim). Penerima diatur di tab `config`. Peringatan yang dikirim: kegagalan heartbeat, patroli gagal, snapshot gagal, dan ringkasan harian item yang berubah. |
| Login internal | Login Google dengan daftar email diizinkan (tab `pengguna`), cookie sesi bertanda tangan. Cloudflare Access bisa menjadi opsi bila cocok untuk domain `workers.dev` (verifikasi) |

### 3.2 Batas Cloudflare yang perlu diverifikasi

Angka berikut berdasarkan pengetahuan saya dan **harus dicek ke dokumentasi Cloudflare saat ini** sebelum membangun:

- Paket gratis membatasi waktu CPU dan jumlah subrequest per eksekusi (setahu saya sekitar 10 ms CPU dan 50 subrequest). Patroli memanggil Drive, Sheets, Gemini, dan banyak halaman, sehingga **harus dipecah per batch**: cron berjalan tiap beberapa menit, mengerjakan beberapa unit kerja dengan *kursor* yang disimpan, lalu melanjutkan di putaran berikutnya.
- Langkah AI (mengunduh PDF dan mengirimnya ke Gemini) kemungkinan melampaui batas CPU paket gratis. **Workers Paid (sekitar US$5 per bulan)** kemungkinan diperlukan mulai Fase 3. Patroli tanpa AI (Fase 2) diperkirakan cukup di paket gratis dengan pemecahan batch.
- KV gratis membatasi jumlah penulisan per hari. Snapshot hanya sedikit kunci, jadi aman. Hindari menulis kursor setiap menit.
- Jumlah cron trigger di paket gratis terbatas (setahu saya 5). Rancangan memakai sekitar 3.

---

## 4. Drive (Gmail biasa)

### 4.1 Struktur folder: per unit, lalu per item

```
PPID/                              ← "siapa saja dengan link: pelihat"
 ├─ TU/
 │   ├─ A01/    ← folder item (id = drive_folder_id di Sheet)
 │   ├─ A06/
 │   └─ …
 ├─ Infokom/
 ├─ Penindakan/
 ├─ Sertifikasi/
 └─ Inspeksi/
```

Dipilih per unit karena izin unggah juga per unit: PIC TU cukup diberi **Editor** pada folder `TU`, tidak perlu 76 izin terpisah.

### 4.2 Izin akses

| Pihak | Izin |
|---|---|
| Publik (siapa saja dengan link) | Pelihat di seluruh pohon `PPID/` |
| PIC | **Editor** pada folder unitnya (butuh akun Google PIC, disimpan di kolom `email_google` tab `pic`) |
| Service account (Worker) | Pelihat di pohon `PPID/` dan Editor di Sheet `PPID-DB` |
| Pemilik (akun khusus instansi, 2FA) | Pemilik semua |

Catatan penting:
- "Siapa saja dengan link: pelihat" **tidak** memberi hak unggah. PIC harus ditambahkan sebagai Editor, dan itu dilakukan oleh pemilik (service account tidak bisa membagikan file yang bukan miliknya).
- Seluruh pohon terbuka bagi yang punya link. **Jangan menaruh draf, dokumen rahasia, atau informasi yang dikecualikan di pohon ini.** Status `terbit` di Sheet hanya mengatur apa yang ditautkan situs, bukan akses Drive.

### 4.4 Folder terbatas (LHKPN dan Informasi yang Dikecualikan)

```
PPID-Terbatas/              ← TIDAK dibagikan lewat link; hanya pemilik, admin, dan service account
 ├─ LHKPN/
 └─ Dikecualikan/
```

- Kedua folder berada **di luar** pohon `PPID/`, sehingga tidak ikut terbuka bagi publik.
- Di tab `item`, item terkait diberi `tampil_publik = FALSE` dan `folder_terbatas = TRUE`. Patroli tetap memeriksa keberadaan dan keterbaruan isi (service account sebagai pelihat), tetapi snapshot publik tidak memuat tautan folder atau dokumennya.
- Catatan: saat ini portal `mataram.pom.go.id` menautkan keduanya ke Drive. Setelah migrasi, tautan publik itu hilang. Bila ternyata keduanya memang perlu tetap bisa diakses publik, ubah `tampil_publik` dan bagikan foldernya secara terpisah (keputusan ada di tangan Anda, lihat bagian 13).

### 4.5 Skrip bantu sekali pakai (dijalankan pemilik, tidak untuk produksi)

Karena service account tidak bisa memiliki folder, pembuatan folder dan pembagian izin dilakukan sekali oleh pemilik dengan skrip Apps Script pendek:
1. Membuat pohon `PPID/{unit}/{item_id}` dari tab `item` dan menuliskan ID folder ke kolom `drive_folder_id`.
2. Membagikan folder unit ke email PIC sebagai Editor (dari tab `pic`).
3. Setelah itu, Apps Script tidak dipakai lagi.

---

## 5. Struktur Google Sheet

### 5.1 Tab dan kolom

| Tab | Kolom utama |
|---|---|
| `kategori` | `id, parent_id, slug, nama, urutan, tampil` (menu situs publik) |
| `unit` | `id, nama` |
| `pic` | `pic_id, nama, unit_id, wa_e164, email_google, aktif` |
| `item` | `item_id, kategori_id, slug, jenis_informasi, unit_id, **pic_nama (dropdown)**, **pic_id (rumus)**, **wa_e164 (rumus, hanya tampilan)**, dokumen_wajib, tipe_cek, frekuensi, aturan_id, drive_folder_id, urutan, tampil_publik, auto_terbit, ai_cek, ai_maks_dok, dari_form_monev, aktif` |
| `aturan` | `aturan_id, jenis_periode, tenggat_bulan, tenggat_hari, grace_hari, tahun_wajib_offset, keterangan` (tenggat yang bisa diubah) |
| `dokumen` | `dokumen_id, item_id, drive_file_id, judul, tahun, periode_mulai, periode_akhir, status_publikasi (draf/terbit/ditarik), drive_modified_at, versi_hash, akses_publik_ok, terakhir_dicek, terdeteksi_pada, diterbitkan_oleh, diterbitkan_pada` |
| `hasil_ai` | `dokumen_id, versi_hash, jenis_dokumen, item_id_dugaan, tahun, periode_mulai, periode_akhir, tanggal_dokumen, sesuai_kategori, keyakinan, bukti_kutipan, model, diproses_pada`, ditambah kolom prompt/token/koreksi manual (lihat `Rancangan_Pemeriksaan_AI.md` bagian 8) |
| `ai_job` | `job_id, dibuat_oleh, dibuat_pada, cakupan_jenis, cakupan_id, mode, status, est_permintaan, est_token, total, selesai, ragu, gagal, dilewati` |
| `status_item` | `tanggal, item_id, status, alasan, dokumen_id, periode_terdeteksi, periode_wajib` |
| `patrol_run`, `patrol_temuan` | catatan eksekusi dan temuan |
| `reminder_log` | `waktu, item_id, pic_id, dibuat_oleh, pesan` |
| `audit_log` | `waktu, pengguna, aksi, tab, kunci, sebelum, sesudah` |
| `pengguna` | `email, peran (admin/operator/pic/viewer), aktif` |
| `config` | tanggal acuan, ambang keyakinan AI, penerima peringatan, interval snapshot, saklar auto-terbit global |

Kolom `pic_nama` di tab `item` memakai **validasi dropdown** dari tab `pic`, dan `wa_e164` ditarik otomatis dengan rumus pencarian. Aplikasi **tidak mempercayai rumus**: ia selalu menyambungkan ulang lewat `pic_id` saat membaca. Di menu PIC (aplikasi), operator menambah atau mengubah PIC, dan semua item yang memilih nama itu otomatis mengikuti.

### 5.2 Satu penulis per kolom (mencegah tabrakan)

| Tab | Ditulis oleh |
|---|---|
| `kategori`, `item`, `pic`, `aturan`, `config`, `pengguna` | Admin (lewat aplikasi atau langsung di Sheet) |
| `dokumen` | Patroli menulis kolom hasil deteksi (`drive_*`, `versi_hash`, `akses_publik_ok`, `terakhir_dicek`, `terdeteksi_pada`). Admin/Operator menulis `status_publikasi`, `judul`, `tahun`, `periode_*`, dan penerbitan. Tulis per sel, baca ulang baris sebelum menulis. |
| `hasil_ai`, `status_item`, `patrol_*` | Patroli saja |
| `reminder_log`, `audit_log` | Aplikasi (hanya menambah baris) |

Penulisan massal memakai `batchUpdate` dan penambahan baris dalam satu panggilan.

### 5.3 Aturan tenggat yang bisa diatur

Tab `aturan` menggantikan aturan yang tadinya tertanam di kode. Contoh:

| aturan_id | jenis_periode | tenggat | tahun wajib | grace |
|---|---|---|---|---|
| `tahunan_T-1` | tahunan | 31 Maret | T-1 setelah tenggat, T-2 sebelumnya | 0 hari |
| `tahun_berjalan` | tahunan | – | T | 30 hari |
| `triwulan` | triwulan | tgl 15 bulan sesudah triwulan | triwulan terakhir yang lewat | 7 hari |
| `bulanan` | bulanan | tgl 10 bulan berikutnya | bulan terakhir yang lewat | 7 hari |
| `statis_12bln` | statis | – | tidak lebih tua dari 12 bulan | 0 hari |

Admin mengubah tenggat langsung di Sheet atau di halaman Pengaturan, dan patroli berikutnya langsung memakainya.

---

## 6. Patroli

### 6.1 Siklus

- **Tiap 5 menit (cron, berkursor):** mengerjakan unit kerja berikutnya dari antrean **non-AI**: sinkron satu folder Drive atau cek satu kelompok link. Antrean harian dibentuk sekali dini hari (mis. 02.00 WITA) dan diselesaikan bertahap.
- **Pemeriksaan AI tidak ikut patroli harian.** AI hanya berjalan bila operator memicunya **per menu atau per item**, dengan antrean dan pembatas laju sendiri (cron tiap menit, batas 15 RPM / 250 ribu TPM / 500 RPD). Rincian di `Rancangan_Pemeriksaan_AI.md`.
- **Setelah antrean selesai:** hitung status semua item, tulis `status_item`, kirim ringkasan, buat snapshot.
- **Tiap 15 menit:** buat ulang snapshot publik bila ada perubahan di Sheet (cukup bandingkan penanda versi). Tombol **Terbitkan perubahan** memicu segera.
- **Tiap jam:** black-box crawl ringan dan heartbeat.

### 6.2 Sumber pemeriksaan

1. **Sheet + Drive:** setiap item punya dokumen? kapan berubah? file masih bisa dibuka?
2. **Isi dokumen (AI), hanya atas pemicu operator per menu:** periode, tahun, kesesuaian kategori. Dokumen baru atau berubah ditandai "Belum diperiksa AI" tanpa diperiksa otomatis (`Rancangan_Pemeriksaan_AI.md`).
3. **Situs publik (black-box):** apakah dokumen berstatus `terbit` benar-benar tampil dan link Drive-nya terbuka tanpa login?
4. **Tautan luar:** pom.go.id, cekbpom, jdih, simpan.pom.go.id, LPSE, SIRUP, media sosial. Cek HTTP 200.
5. **Portal `mataram.pom.go.id/informasi-publik`:** tautan ke Pangkalan Data masih ada dan benar.

### 6.3 Status per item (aturan baku, bukan AI)

| Status | Kondisi |
|---|---|
| **LENGKAP** | Dokumen terbit dengan periode ≥ periode wajib menurut `aturan` |
| **PERLU UPDATE** | Ada dokumen, tetapi periodenya lebih lama dari yang wajib (lewat `grace_hari`) |
| **BELUM ADA** | Tidak ada dokumen terbit untuk periode wajib |
| **BERMASALAH** | Link rusak, akses Drive tertutup, file kosong, isi tidak sesuai kategori, atau terbit di Sheet tetapi tidak tampil di situs publik |
| **PERLU REVIEW** | Keyakinan AI rendah atau periode tidak terbaca |

Tipe pengecekan: `periode`, `statis`, `event`, `link`, `jumlah` (sama seperti v1).

### 6.4 Deteksi dokumen baru

Patroli membaca isi folder tiap item. **Auto-terbit berlaku untuk semua item** (saklar global `auto_terbit = TRUE` di tab `config`; kolom `auto_terbit` per item bisa diubah menjadi FALSE untuk item yang ingin ditahan):

1. File baru dicatat di `dokumen` dan langsung berstatus `terbit` bila lolos pemeriksaan dasar: bisa dibuka tanpa login, tidak kosong, dan formatnya didukung (PDF, dokumen, spreadsheet, gambar). Penerbitan itu tampil di situs setelah snapshot berikutnya.
2. Bila gagal pemeriksaan dasar: status `draf` plus temuan `BERMASALAH`.
3. Mulai Fase 3 (AI aktif): bila operator memicu pemeriksaan AI dan AI menilai isi tidak sesuai kategori atau keyakinannya rendah, dokumen **tetap terbit**, tetapi item ditandai `PERLU REVIEW` dan email peringatan dikirim. Operator dapat menekan **Tarik** untuk menyembunyikannya dari situs. Pemeriksaan AI tidak berjalan otomatis saat file diunggah.
4. Judul tampil diambil dari nama file (dirapikan). Operator dapat mengubahnya di Admin.

Karena seluruh folder sudah bisa dibuka lewat link (bagian 4.2), auto-terbit hanya menentukan apa yang **ditautkan** situs, bukan siapa yang bisa membuka file. Karena itu, file yang belum boleh tampil jangan diunggah ke pohon `PPID/`.

### 6.5 Saling pantau

| Pemeriksaan | Isi |
|---|---|
| Black-box | Patroli membuka Pangkalan Data sebagai pengunjung anonim dan mencocokkannya dengan Sheet. Bagian ini nilai terbesarnya, karena database dan Drive-nya sama. |
| Heartbeat | Kedua Worker punya `/health` (akses snapshot, versi snapshot, waktu patroli terakhir). Patroli mengecek Pangkalan Data tiap jam, dan Pangkalan Data mengecek Patroli dengan cron kecil. Gagal 3 kali berturut-turut mengirim peringatan. |
| Pengawas luar | Layanan uptime gratis mengecek kedua `/health`, karena jika kedua Worker bermasalah, tidak ada yang bisa memberi tahu. |
| Lencana | Pangkalan Data menampilkan "Terakhir diverifikasi otomatis" dari snapshot. |

Karena Sheet, Drive, dan Cloudflare satu rantai, saling pantau ini memeriksa **ketersediaan dan keterbitan**, bukan keaslian data.

---

## 7. Pangkalan Data (pengganti Google Site)

### 7.1 Halaman dan URL stabil

Alamat dasar memakai `workers.dev`, berbentuk `https://{nama-worker}.{subdomain-akun}.workers.dev`. Subdomain akun berlaku untuk seluruh akun Cloudflare dan dipilih sekali, jadi tentukan bersama nama Worker sebelum tautan dipasang di portal. Usulan nama (mengikuti nama Google Site yang sekarang):

| Aplikasi | Usulan nama Worker |
|---|---|
| Pangkalan Data (publik) | `informasipublik-bpommtr` |
| Patroli & Admin (internal) | `patroli-ppid-bpommtr` |

Bila kelak ingin memakai domain sendiri atau `go.id`, tautan di portal cukup diganti sekali. Tabel pengalihan slug tetap berlaku untuk perubahan di dalam situs.

URL harus stabil karena akan ditempel di portal `mataram.pom.go.id`:

```
/                                    beranda + pencarian
/informasi/{kategori}                mis. /informasi/berkala
/informasi/{kategori}/{slug-item}    mis. /informasi/berkala/laporan-kinerja
/dokumen/{dokumen_id}                pengalihan ke penampil Drive
/tentang                             penjelasan data dan lencana verifikasi
/health                              untuk pemantauan
```

- `slug` item dan kategori disimpan di Sheet dan **tidak diubah sembarangan**.
- Bila slug harus diganti, tambahkan baris di tab `pengalihan` (slug lama → slug baru). Worker publik menjawab dengan pengalihan 301, sehingga tautan di portal tidak putus.
- Kategori situs mengikuti tab di portal (Berkala, Serta Merta, Setiap Saat) dan ditambah Pengadaan serta PPID dari Form Monev.

### 7.2 Isi halaman item

Judul, penjelasan dokumen yang wajib, daftar dokumen per tahun (terbaru di atas), tanggal pembaruan, tombol buka di Drive. Informasi yang bersumber dari situs lain (mis. siaran pers di pom.go.id) tampil sebagai item bertipe tautan luar.

### 7.3 Pencarian

Data kecil, jadi pencarian dijalankan di sisi klien dari indeks kecil yang ikut di snapshot (judul dan jenis informasi). Tidak perlu database pencarian.

### 7.4 Ketentuan snapshot

- Hanya kolom yang diizinkan (`allowlist`) yang masuk snapshot: judul, tahun, kategori, slug, `drive_file_id`, tanggal pembaruan. **Tidak** ada nomor WhatsApp, email PIC, status internal, atau hasil AI.
- Snapshot berversi. Bila pembuatan snapshot baru gagal, situs tetap melayani versi sebelumnya.

---

## 8. Aplikasi Admin & Patroli

- **Login:** Google dengan daftar email di `pengguna`. Peran: `admin` (Ketua Tim PPID), `operator` (Infokom), `pic` (hanya item miliknya), `viewer`.
- **Dashboard:** persentase LENGKAP per kategori dan per unit, daftar merah, tren mingguan.
- **Tabel item:** status, alasan, periode terdeteksi vs wajib, PIC, **Ingatkan PIC**, **Patroli sekarang**.
- **Detail item:** riwayat status, dokumen kandidat, kutipan bukti AI, koreksi manual, tombol Terbitkan/Tarik.
- **Pengelolaan:** kategori/menu (seret untuk mengurutkan), item, **PIC (menu khusus)**, aturan tenggat, pengguna, pengalihan slug.
- **Antrean review:** dokumen yang diragukan AI.
- **Ekspor Form Monev** (Excel/PDF) dengan Periode dan Tanggal Pemeriksaan terisi.
- **Log:** patroli, pengingat, audit.

### 8.1 Tombol Ingatkan PIC

```ts
function linkIngatkan(item, pic, status) {
  const folder = `https://drive.google.com/drive/folders/${item.drive_folder_id}`;
  const teks =
    `Mohon update dokumen "${item.jenis_informasi}" (status: ${status}). ` +
    `Silakan unggah di: ${folder}. Terima kasih.`;
  return `https://wa.me/${pic.wa_e164}?text=${encodeURIComponent(teks)}`;
}
```

1. Operator menekan tombol → server mencatat `reminder_log` → tab baru membuka `wa.me`.
2. Operator menekan kirim di WhatsApp-nya sendiri.
3. Item menampilkan "Terakhir diingatkan: tanggal". Klik ulang dalam 24 jam memunculkan peringatan.
4. Filter dashboard: "belum pernah diingatkan" dan "sudah diingatkan tetapi masih belum lengkap".

Batasan: `wa.me` hanya membuka chat dengan teks terisi. Tidak ada konfirmasi terkirim atau terbaca. Nomor harus berformat `62812…` (tanpa `+` dan tanpa `0` di depan), divalidasi saat PIC diinput. Agar pesan berguna, PIC **harus sudah menjadi Editor** pada folder unitnya (bagian 4.2).

---

## 9. Migrasi

### 9.1 Dari Google Site

1. Crawler sekali jalan membaca 33 halaman Sites dan halaman portal, mengisi tab `dokumen` (fileId, label, halaman asal).
2. Dipetakan ke `item` memakai `checklist_seed.csv` (kolom `slug_sites` dan `pemetaan`). Admin meninjau item berstatus `usulan` dan `belum ada`.
3. Paritas: semua dokumen yang tampil di Sites sudah ada di Pangkalan Data.

### 9.2 19 PDF dari server website ke Drive

Daftar lengkap (URL sumber, usulan item, unit tujuan) ada di `pdf_mataram_untuk_dipindah.csv`. Langkah:
1. Unduh tiap PDF (dari panel CMS atau lewat peramban).
2. Unggah ke folder `PPID/{unit}/{item_id}/` yang sesuai.
3. Tandai kolom `sudah_dipindah`. Patroli akan mendaftarkannya otomatis sebagai dokumen.

Dua catatan dari daftar itu:
- Sebagian PDF tidak punya padanan di Form Monev. Item barunya sudah ditetapkan di bagian 9.4, dan kolom `item_id_usulan` di CSV sudah memakai ID itu.
- Beberapa nama file menunjukkan tahun lama (mis. "Rekap PNBP 2024", "Renstra 2020 - 2024"). Isinya perlu dicek terhadap aturan tenggat.

### 9.4 Item baru di luar Form Monev (25 item)

Ditambahkan ke tab `item` dengan `dari_form_monev = FALSE`. Awalan ID: `AN` = tambahan kategori Berkala, `CN` = tambahan kategori Setiap Saat, `FN` = Lainnya. Nilai awal `tipe_cek = statis` dengan aturan `statis_tanpa_batas` (hanya memeriksa keberadaan dan akses), kecuali yang disebut. Semuanya usulan dan bisa diubah di Sheet. Unit awal "TU" kecuali disebut; tentukan PIC yang benar di Fase 0.

| ID | Item | Sumber sekarang | Catatan |
|---|---|---|---|
| AN01 | Program dan Kegiatan | Sites `program-dan-kegiatan` | |
| AN02 | Regulasi Obat dan Makanan | Tautan luar `jdih.pom.go.id` | tipe `link` |
| AN03 | Tata Cara Pengaduan Penyalahgunaan Wewenang | PDF | |
| AN04 | Ketenagakerjaan | PDF | |
| AN05 | Pengaduan Masyarakat | Sites `pengaduan-masyarakat` | unit Infokom (usulan) |
| AN06 | Pengawasan Internal | Sites `pengawasan-internal` | |
| CN01 | Rekapitulasi Realisasi PNBP | PDF (berjudul 2024) | `periode`, tahunan |
| CN02 | Nota Kesepahaman dan Perjanjian Kerja Sama | Sites `daftar-mou` | |
| CN03 | Dokumen Pendukung Kebijakan | Sites `dokumen-pendukung-kebijakan` | |
| CN04 | Peraturan Keputusan dan Kebijakan | PDF | |
| CN05 | Informasi Organisasi, Administrasi Kepegawaian dan Keuangan | PDF | |
| CN06 | Surat Menyurat Pimpinan | PDF | |
| CN07 | Data Perbendaharaan dan Inventaris Kantor (Audited) | Sites `laporan-bmn-audited` | `periode`, tahunan |
| CN08 | Hasil Penelitian | PDF | |
| CN09 | Peraturan Perundang-undangan yang Telah Disahkan dan Kajian Analisis Hukum | PDF | |
| CN10 | Informasi dan Kebijakan yang Disampaikan Terbuka untuk Umum | PDF | |
| CN11 | Informasi yang Wajib Disediakan Secara Berkala | PDF | |
| CN12 | Laporan Evaluasi Paruh Waktu Renstra | PDF (berjudul 2020–2024) | |
| CN13 | SK Indikator Kinerja Utama | Sites `sk-iku` | `periode`, tahun berjalan |
| CN14 | Kebijakan Sistem Manajemen Terintegrasi | Drive langsung | |
| CN15 | Surat Perjanjian Pihak Ketiga | Sites `perjanjian-pihak-ketiga` | |
| CN16 | Kegiatan Pelayanan Informasi Publik | PDF | unit Infokom (usulan) |
| FN01 | Reformasi Birokrasi | Sites `reformasi-birokrasi` | kategori baru "Lainnya" |
| FN02 | Daily Update | Sites `daily-update` | tipe `event` |
| FN03 | Galeri Inovasi | Sites `galeri-inovasi` | halaman Sites yang tidak ditautkan portal; konfirmasi perlu tidaknya |

### 9.3 Portal `informasi-publik`

Isi tab Berkala, Serta Merta, dan Setiap Saat diganti dengan tautan langsung ke Pangkalan Data per kategori dan per informasi (mis. `…/informasi/berkala/laporan-kinerja`). Tiga tautan menu atas ke Google Site juga diganti. Google Site dipertahankan baca-saja sekitar sebulan sebagai cadangan, lalu dinonaktifkan. Hasilnya hanya ada satu tempat yang diedit.

---

## 10. Keamanan

- Kunci service account dan kunci Gemini hanya di *secrets* Cloudflare, tidak di repo atau frontend.
- Sheet hanya dibagikan ke akun admin dan service account.
- Snapshot publik memakai daftar kolom yang diizinkan.
- Akun pemilik Drive/Sheet: akun khusus dengan 2FA dan pemulihan oleh dua admin.
- Semua perubahan lewat aplikasi tercatat di `audit_log`. Riwayat versi Sheet menjadi lapisan tambahan.
- Hanya dokumen yang memang publik yang dikirim ke API Gemini.
- Cadangan harian: salinan Sheet ke folder Drive terpisah (lewat `files.copy`), simpan 30 hari terakhir.

---

## 11. Roadmap

| Fase | Isi | Hasil | Perkiraan |
|---|---|---|---|
| **0. Persiapan** | Akun khusus, Sheet `PPID-DB` dari seed, service account, pohon folder Drive (skrip bantu), isi PIC dan aturan tenggat, tentukan nama Worker dan subdomain akun | Fondasi data dan akses | 1–2 hari kerja |
| **1. Pangkalan Data + Admin** | Lapisan data Sheet, snapshot ke KV, situs publik, Admin (kategori, item, PIC, dokumen, terbitkan), login, impor dari Sites, pindahkan 19 PDF | Pengganti Google Site dengan menu mudah diedit | 1–2 minggu |
| **2. Patroli dasar (tanpa AI)** | Sinkron folder Drive, cek link, black-box, heartbeat, status BELUM ADA/BERMASALAH, dashboard, tombol WhatsApp | Laporan kelengkapan dan pengingat PIC | 1 minggu |
| **3. AI + aturan periode** | Pemeriksaan AI per menu sesuai `Rancangan_Pemeriksaan_AI.md` (chunking, antrean, pembatas laju, guard hasil), `aturan` tenggat, PERLU UPDATE/PERLU REVIEW, antrean review (kemungkinan Workers Paid) | Status periode dari hasil AI atas pemicu per menu | 1–2 minggu |
| **4. Peralihan** | Ganti tautan di portal, pengawas uptime, ekspor Form Monev, pelatihan PIC, matikan Google Site | Operasional | 1 minggu |

Kriteria selesai:
- Fase 1: semua dokumen di Sites tersedia di Pangkalan Data, dan admin bisa menambah menu tanpa developer.
- Fase 2: temuan cocok dengan pengecekan manual untuk 10 item sampel.
- Fase 3: akurasi status ≥ 90% terhadap penilaian manual untuk 20 item sampel.
- Fase 4: kegagalan satu situs terdeteksi dan diberitahukan dalam ≤ 1 jam.

---

## 12. Risiko

| Risiko | Mitigasi |
|---|---|
| Kuota Sheets terlampaui | Publik tidak menyentuh Sheets; penulisan massal; antrean berkursor |
| Tabrakan penulisan di Sheet | Satu penulis per kolom, baca ulang sebelum menulis |
| Batas CPU/subrequest paket gratis Cloudflare | Pemecahan batch; siapkan Workers Paid untuk langkah AI |
| Gmail pemilik hilang akses | Akun khusus, 2FA, dua admin, cadangan harian |
| Folder terbuka untuk yang punya link | Aturan: tidak menaruh dokumen rahasia di pohon `PPID/`; LHKPN dan Dikecualikan di folder terpisah |
| Auto-terbit menayangkan dokumen yang salah unggah | Pemeriksaan dasar, tombol **Tarik**, tanda PERLU REVIEW dari AI (Fase 3), riwayat versi Drive |
| PIC tidak punya akses Editor | Daftar `email_google` di tab `pic` dan skrip bagi izin; patroli melaporkan folder tanpa unggahan |
| `wa.me` tidak menjamin terkirim | Log klik, filter, tinjau mingguan |
| Nama Worker/subdomain `workers.dev` salah pilih | Tentukan nama final di Fase 0; tabel pengalihan slug; custom domain bisa menyusul |
| AI salah baca tahun | Kutipan bukti wajib, ambang keyakinan, sampel audit bulanan |
| Mengandalkan satu pembangun | Dokumentasi di repo, dua admin, lapisan data yang bisa dipindah ke D1 |

---

## 13. Keputusan final dan hal yang masih perlu dikonfirmasi

### 13.1 Sudah diputuskan

| Pertanyaan | Keputusan |
|---|---|
| Item di luar Form Monev | Ditambahkan sebagai item baru (bagian 9.4) |
| Auto-terbit | Langsung terbit, dengan pemeriksaan dasar (bagian 6.4) |
| Akun PIC | Semua sudah punya akun Google |
| Peringatan sistem | Email |
| LHKPN dan Informasi yang Dikecualikan | Tetap di folder terpisah (bagian 4.4) |
| Hosting dan domain | Workers, `workers.dev` |

### 13.2 Masih perlu dikonfirmasi (tidak menghambat Fase 0)

1. **Nama Worker dan subdomain akun** `workers.dev`: usulan `informasipublik-bpommtr` dan `patroli-ppid-bpommtr` (bagian 7.1). Subdomain akun dipilih sekali untuk seluruh akun.
2. **LHKPN dan Informasi yang Dikecualikan:** saya menafsirkan "tetap di folder" sebagai folder terpisah yang tidak ditampilkan di situs publik. Portal sekarang menautkan keduanya ke Drive, jadi tautan publiknya akan hilang. Konfirmasi bahwa itu memang diinginkan.
3. **FN03 Galeri Inovasi** dan **FN02 Daily Update:** apakah tetap ditampilkan di Pangkalan Data.
4. **Penerima email peringatan** dan alamat pengirim (untuk layanan kirim email).
5. **Isian awal `tipe_cek`, `frekuensi`, dan `aturan`** untuk 76 item Form Monev (saya bisa mengusulkan nilai awal, Anda meninjau).

---

## 14. Lampiran

- `checklist_seed.csv`: data awal tab `item` (76 item Form Monev beserta pemetaan ke portal).
- `pdf_mataram_untuk_dipindah.csv`: 19 PDF yang dipindah ke Drive, dengan usulan item dan unit tujuan.
- `Rancangan_Pemeriksaan_AI.md`: rancangan pemeriksaan AI per menu (chunking, kuota, antrean, guard).
