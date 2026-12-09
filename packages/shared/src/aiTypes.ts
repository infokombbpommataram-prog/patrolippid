export interface AiJob {
  job_id: string;
  dibuat_oleh: string;
  dibuat_pada: string;
  cakupan: { jenis: 'kategori' | 'item' | 'dokumen'; id: string };
  mode: 'baru' | 'ulang_ragu' | 'semua' | 'paksa';
  status: 'antre' | 'jalan' | 'ditunda_kuota' | 'selesai' | 'dibatalkan' | 'gagal';
  est_permintaan: [number, number];
  est_token: number;
  total: number;
  selesai: number;
  ragu: number;
  gagal: number;
  dilewati: number;
}

export interface AiUnit {
  job_id: string;
  dokumen_id: string;
  versi_hash: string;
  tahap: 'sampul' | 'perluas' | `jendela:${number}`;
  status: 'antre' | 'jalan' | 'selesai' | 'ragu' | 'gagal' | 'dilewati';
  percobaan: number;
  alasan?: string;
  est_token: number;
}

export interface AiConfig {
  rpmSafe: number;
  tpmSafe: number;
  rpdSafe: number;
  chunkTokenMax: number;
  halamanSampul: number;
  maksDokPerItem: number;
  maksPermintaanPerDok: number;
  ambangKeyakinan: number;
}
