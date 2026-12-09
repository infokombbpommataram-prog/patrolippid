import { describe, expect, it } from 'vitest';
import { Dokumen, Item } from '@ppid/shared';
import { planDriveSync, isSupportedMime, summarizeStatuses } from './sync';
import type { StatusItemResult } from '@ppid/shared';

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    item_id: 'A12',
    kategori_id: 'berkala',
    slug: 'laporan-kinerja',
    jenis_informasi: 'Laporan Kinerja',
    unit_id: 'TU',
    tipe_cek: 'periode',
    frekuensi: 'tahunan',
    aturan_id: 'tahunan_T-1',
    drive_folder_id: 'folder_a12',
    urutan: 1,
    tampil_publik: true,
    folder_terbatas: false,
    auto_terbit: true,
    dari_form_monev: true,
    aktif: true,
    ...overrides
  };
}

const file = (overrides: Partial<Parameters<typeof planDriveSync>[2][number]> = {}) => ({
  id: 'FILE1',
  name: 'Laporan Kinerja 2025.pdf',
  mimeType: 'application/pdf',
  size: '1000',
  modifiedTime: '2026-01-02T00:00:00Z',
  md5Checksum: 'hash1',
  akses_publik_ok: true,
  ...overrides
});

const opts = { autoTerbitGlobal: true, checkedAt: '2026-12-09T00:00:00Z' };

describe('planDriveSync', () => {
  it('file baru yang lolos pemeriksaan dasar langsung terbit dengan judul bersih dan tahun dari nama', () => {
    const plan = planDriveSync(makeItem(), [], [file()], opts);
    expect(plan.created).toHaveLength(1);
    const doc = plan.created[0];
    expect(doc.status_publikasi).toBe('terbit');
    expect(doc.judul).toBe('Laporan Kinerja 2025');
    expect(doc.tahun).toBe(2025);
    expect(doc.versi_hash).toBe('hash1');
    expect(doc.dokumen_id).toBe('DOK-FILE1');
    expect(plan.temuan).toHaveLength(0);
  });

  it('file gagal cek dasar menjadi draf + temuan, bukan terbit', () => {
    const plan = planDriveSync(
      makeItem(),
      [],
      [file({ id: 'F2', akses_publik_ok: false }), file({ id: 'F3', mimeType: 'application/x-msdownload' }), file({ id: 'F4', size: '0' })],
      opts
    );
    expect(plan.created.map((d) => d.status_publikasi)).toEqual(['draf', 'draf', 'draf']);
    expect(plan.temuan).toHaveLength(3);
  });

  it('auto_terbit global/item FALSE menahan dokumen sebagai draf', () => {
    expect(planDriveSync(makeItem(), [], [file()], { ...opts, autoTerbitGlobal: false }).created[0].status_publikasi).toBe('draf');
    expect(planDriveSync(makeItem({ auto_terbit: false }), [], [file()], opts).created[0].status_publikasi).toBe('draf');
  });

  it('file berubah memperbarui kolom deteksi saja dan tidak mengubah status terbit', () => {
    const existing: Dokumen[] = [
      {
        dokumen_id: 'DOK-FILE1',
        item_id: 'A12',
        drive_file_id: 'FILE1',
        judul: 'Laporan Kinerja 2025',
        tahun: 2025,
        status_publikasi: 'terbit',
        versi_hash: 'lama',
        akses_publik_ok: true
      }
    ];
    const plan = planDriveSync(makeItem(), existing, [file({ md5Checksum: 'baru' })], opts);
    expect(plan.created).toHaveLength(0);
    expect(plan.updated).toHaveLength(1);
    expect(plan.updated[0]).toMatchObject({ dokumen_id: 'DOK-FILE1', versi_hash: 'baru', terakhir_dicek: opts.checkedAt });
    expect(plan.updated[0]).not.toHaveProperty('status_publikasi');
  });

  it('file terbit yang hilang dari folder dicatat sebagai temuan', () => {
    const existing: Dokumen[] = [
      { dokumen_id: 'D1', item_id: 'A12', drive_file_id: 'GONE', judul: 'Hilang', status_publikasi: 'terbit', akses_publik_ok: true }
    ];
    const plan = planDriveSync(makeItem(), existing, [file()], opts);
    expect(plan.missing.map((d) => d.dokumen_id)).toEqual(['D1']);
    expect(plan.temuan.some((t) => t.includes('tidak ditemukan'))).toBe(true);
  });

  it('mengenali MIME yang didukung dan menolak yang tidak', () => {
    expect(isSupportedMime('application/pdf')).toBe(true);
    expect(isSupportedMime('application/vnd.google-apps.document')).toBe(true);
    expect(isSupportedMime('application/zip')).toBe(false);
  });
});

describe('summarizeStatuses', () => {
  it('menghitung setiap status', () => {
    const rows = [
      { status: 'LENGKAP' },
      { status: 'LENGKAP' },
      { status: 'BELUM_ADA' }
    ] as StatusItemResult[];
    expect(summarizeStatuses(rows)).toMatchObject({ LENGKAP: 2, BELUM_ADA: 1, PERLU_UPDATE: 0 });
  });
});
