export type StatusItemCode =
  | 'LENGKAP'
  | 'PERLU_UPDATE'
  | 'BELUM_ADA'
  | 'BERMASALAH'
  | 'PERLU_REVIEW';

export type TipeCek = 'periode' | 'statis' | 'event' | 'link' | 'jumlah';
export type Frekuensi = 'tahunan' | 'semester' | 'triwulan' | 'bulanan' | 'setiap_saat';
export type StatusPublikasi = 'draf' | 'terbit' | 'ditarik';
export type PeranPengguna = 'admin' | 'operator' | 'pic' | 'viewer';

export interface Kategori {
  id: string;
  parent_id?: string;
  slug: string;
  nama: string;
  urutan: number;
  tampil: boolean;
}

export interface Unit {
  id: string;
  nama: string;
}

export interface Pic {
  pic_id: string;
  nama: string;
  unit_id: string;
  wa_e164: string;
  email_google: string;
  aktif: boolean;
}

export interface Item {
  item_id: string;
  kategori_id: string;
  slug: string;
  jenis_informasi: string;
  unit_id: string;
  pic_nama?: string;
  pic_id?: string;
  wa_e164?: string;
  dokumen_wajib?: string;
  tipe_cek: TipeCek;
  frekuensi: Frekuensi;
  aturan_id: string;
  drive_folder_id: string;
  urutan: number;
  tampil_publik: boolean;
  folder_terbatas: boolean;
  auto_terbit: boolean;
  dari_form_monev: boolean;
  aktif: boolean;
  link_wajib?: string;
}

export interface Aturan {
  aturan_id: string;
  jenis_periode: 'tahunan' | 'triwulan' | 'bulanan' | 'statis' | 'event' | 'link';
  tenggat_bulan?: number;
  tenggat_hari?: number;
  grace_hari: number;
  tahun_wajib_offset?: number;
  batas_hari?: number;
  keterangan?: string;
}

export interface Dokumen {
  dokumen_id: string;
  item_id: string;
  drive_file_id: string;
  judul: string;
  tahun?: number | null;
  periode_mulai?: string;
  periode_akhir?: string;
  status_publikasi: StatusPublikasi;
  drive_modified_at?: string;
  versi_hash?: string;
  akses_publik_ok: boolean;
  terakhir_dicek?: string;
  terdeteksi_pada?: string;
  diterbitkan_oleh?: string;
  diterbitkan_pada?: string;
  ukuran_bytes?: number;
  mime_type?: string;
}

export interface HasilAi {
  dokumen_id: string;
  versi_hash: string;
  jenis_dokumen: string;
  item_id_dugaan?: string;
  tahun?: number | null;
  periode_mulai?: string;
  periode_akhir?: string;
  tanggal_dokumen?: string;
  sesuai_kategori: boolean;
  keyakinan: number;
  bukti_kutipan: string;
  jumlah_terdeteksi?: number;
  model: string;
  diproses_pada: string;
  /** Koreksi manual menang atas hasil AI (AI-SPEC §8). */
  koreksi_tahun?: number | null;
  koreksi_periode_mulai?: string;
  koreksi_periode_akhir?: string;
  dikoreksi_oleh?: string;
  dikoreksi_pada?: string;
}

export interface StatusItemResult {
  tanggal: string;
  item_id: string;
  status: StatusItemCode;
  alasan: string;
  dokumen_id?: string;
  periode_terdeteksi: string;
  periode_wajib: string;
}

export interface PengalihanSlug {
  slug_lama: string;
  slug_baru: string;
}

export interface Pengguna {
  email: string;
  peran: PeranPengguna;
  aktif: boolean;
}

/**
 * Snapshot publik — HANYA kolom allowlist (PLAN §7.4).
 * Tidak ada nomor WA, email PIC, status internal, atau hasil AI.
 */
export interface PublicSnapshotDokumen {
  dokumen_id: string;
  judul: string;
  tahun: number | null;
  drive_file_id: string;
  diperbarui_pada: string;
}

export interface PublicSnapshotItem {
  item_id: string;
  kategori_slug: string;
  slug: string;
  jenis_informasi: string;
  dokumen_wajib: string;
  link_luar?: string;
  diperbarui_pada: string;
  dokumen: PublicSnapshotDokumen[];
}

export interface PublicSnapshot {
  version: number;
  generated_at: string;
  last_verified_at: string;
  kategori: Kategori[];
  items: PublicSnapshotItem[];
  pengalihan: PengalihanSlug[];
}
