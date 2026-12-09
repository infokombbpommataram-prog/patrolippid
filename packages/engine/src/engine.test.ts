import { describe, expect, it } from 'vitest';
import { Aturan, Dokumen, HasilAi, Item } from '@ppid/shared';
import { buildPublicSnapshot, evaluateItemStatus } from './index';

const baseItem: Item = {
  item_id: 'A12',
  kategori_id: 'berkala',
  slug: 'laporan-kinerja',
  jenis_informasi: 'Laporan Kinerja Instansi',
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
  aktif: true
};

const aturanTahunan: Aturan = {
  aturan_id: 'tahunan_T-1',
  jenis_periode: 'tahunan',
  tenggat_bulan: 3,
  tenggat_hari: 31,
  grace_hari: 0
};

const aturanBerjalan: Aturan = {
  aturan_id: 'tahun_berjalan',
  jenis_periode: 'tahunan',
  grace_hari: 30,
  tahun_wajib_offset: 0
};

const makeDoc = (overrides: Partial<Dokumen>): Dokumen => ({
  dokumen_id: 'DOC1',
  item_id: 'A12',
  drive_file_id: 'FILE1',
  judul: 'Laporan Kinerja',
  tahun: 2025,
  status_publikasi: 'terbit',
  akses_publik_ok: true,
  versi_hash: 'v1',
  ...overrides
});

describe('evaluateItemStatus — skenario BRIEF §7.1', () => {
  it('acuan 9 Des 2026 (tahunan_T-1): wajib 2025 -> dok 2025 LENGKAP, dok 2024 PERLU_UPDATE, kosong BELUM_ADA', () => {
    const ref = new Date('2026-12-09T00:00:00Z');
    expect(evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [makeDoc({ tahun: 2025 })], hasilAiMap: {}, referenceDate: ref }).status).toBe('LENGKAP');
    expect(evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [makeDoc({ tahun: 2024 })], hasilAiMap: {}, referenceDate: ref }).status).toBe('PERLU_UPDATE');
    expect(evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [], hasilAiMap: {}, referenceDate: ref }).status).toBe('BELUM_ADA');
  });

  it('acuan 1 Feb 2026 (sebelum tenggat 31 Maret) -> wajib 2024, dok 2024 LENGKAP', () => {
    const ref = new Date('2026-02-01T00:00:00Z');
    const res = evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [makeDoc({ tahun: 2024 })], hasilAiMap: {}, referenceDate: ref });
    expect(res.status).toBe('LENGKAP');
    expect(res.periode_wajib).toBe('Tahun 2024');
  });

  it('tahun_berjalan (grace 30 hari): 15 Jan 2026 dok 2025 LENGKAP; 15 Feb 2026 PERLU_UPDATE', () => {
    const item = { ...baseItem, aturan_id: 'tahun_berjalan' };
    expect(evaluateItemStatus({ item, aturan: aturanBerjalan, dokumen: [makeDoc({ tahun: 2025 })], hasilAiMap: {}, referenceDate: new Date('2026-01-15T00:00:00Z') }).status).toBe('LENGKAP');
    expect(evaluateItemStatus({ item, aturan: aturanBerjalan, dokumen: [makeDoc({ tahun: 2025 })], hasilAiMap: {}, referenceDate: new Date('2026-02-15T00:00:00Z') }).status).toBe('PERLU_UPDATE');
  });

  it('akses_publik_ok = false -> BERMASALAH', () => {
    const res = evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [makeDoc({ akses_publik_ok: false })], hasilAiMap: {}, referenceDate: new Date('2026-12-09T00:00:00Z') });
    expect(res.status).toBe('BERMASALAH');
  });

  it('terbit di Sheet tapi tidak tampil di situs publik (black-box) -> BERMASALAH', () => {
    const res = evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [makeDoc({ tahun: 2025 })], hasilAiMap: {}, referenceDate: new Date('2026-12-09T00:00:00Z'), blackboxVisible: false });
    expect(res.status).toBe('BERMASALAH');
  });

  it('keyakinan AI rendah -> PERLU_REVIEW', () => {
    const ai: HasilAi = {
      dokumen_id: 'DOC1',
      versi_hash: 'v1',
      jenis_dokumen: 'Laporan',
      tahun: 2025,
      sesuai_kategori: true,
      keyakinan: 0.45,
      bukti_kutipan: 'Laporan',
      model: 'gemini-3.5-flash-lite',
      diproses_pada: '2026-12-09'
    };
    const res = evaluateItemStatus({ item: baseItem, aturan: aturanTahunan, dokumen: [makeDoc({ tahun: 2025 })], hasilAiMap: { 'DOC1|v1': ai }, referenceDate: new Date('2026-12-09T00:00:00Z') });
    expect(res.status).toBe('PERLU_REVIEW');
  });

  it('koreksi manual menang atas keyakinan rendah dan tahun AI', () => {
    const ai: HasilAi = {
      dokumen_id: 'DOC1',
      versi_hash: 'v1',
      jenis_dokumen: 'Laporan',
      tahun: 2024,
      sesuai_kategori: true,
      keyakinan: 0.4,
      bukti_kutipan: 'Laporan Tahun 2025',
      model: 'gemini-3.5-flash-lite',
      diproses_pada: '2026-12-09',
      koreksi_tahun: 2025,
      dikoreksi_oleh: 'operator@example.com',
      dikoreksi_pada: '2026-12-09T10:00:00Z'
    };
    const res = evaluateItemStatus({
      item: baseItem,
      aturan: aturanTahunan,
      dokumen: [makeDoc({ tahun: 2024 })],
      hasilAiMap: { 'DOC1|v1': ai },
      referenceDate: new Date('2026-12-09T00:00:00Z')
    });
    expect(res.status).toBe('LENGKAP');
    expect(res.periode_terdeteksi).toBe('2025');
  });

  it('tipe event > 30 hari -> PERLU_UPDATE', () => {
    const evItem: Item = { ...baseItem, tipe_cek: 'event', aturan_id: 'event_30hari' };
    const evAturan: Aturan = { aturan_id: 'event_30hari', jenis_periode: 'event', grace_hari: 0, batas_hari: 30 };
    const res = evaluateItemStatus({
      item: evItem,
      aturan: evAturan,
      dokumen: [makeDoc({ drive_modified_at: '2026-10-01T00:00:00Z' })],
      hasilAiMap: {},
      referenceDate: new Date('2026-12-09T00:00:00Z')
    });
    expect(res.status).toBe('PERLU_UPDATE');
  });

  it('memetakan kategori_id item ke slug kategori untuk URL publik', () => {
    const snap = buildPublicSnapshot({
      version: 1,
      generatedAt: '2026-12-09T00:00:00Z',
      lastVerifiedAt: '2026-12-09T00:00:00Z',
      kategori: [{ id: 'K1', slug: 'berkala', nama: 'Berkala', urutan: 1, tampil: true }],
      items: [{ ...baseItem, kategori_id: 'K1' }],
      dokumen: [makeDoc({ item_id: 'A12' })],
      pengalihan: []
    });
    expect(snap.items[0].kategori_slug).toBe('berkala');
  });

  it('item folder_terbatas tetap dinilai tapi tidak masuk snapshot publik', () => {
    const terbatasItem: Item = { ...baseItem, item_id: 'C08', tampil_publik: false, folder_terbatas: true, wa_e164: '6281234567890' };
    const evalRes = evaluateItemStatus({ item: terbatasItem, aturan: aturanTahunan, dokumen: [makeDoc({ item_id: 'C08', tahun: 2025 })], hasilAiMap: {}, referenceDate: new Date('2026-12-09T00:00:00Z') });
    expect(evalRes.status).toBe('LENGKAP');

    const snap = buildPublicSnapshot({
      version: 1,
      generatedAt: '2026-12-09T00:00:00Z',
      lastVerifiedAt: '2026-12-09T00:00:00Z',
      kategori: [{ id: 'berkala', slug: 'berkala', nama: 'Berkala', urutan: 1, tampil: true }],
      items: [terbatasItem, baseItem],
      dokumen: [makeDoc({ item_id: 'C08' }), makeDoc({ item_id: 'A12' })],
      pengalihan: []
    });
    expect(snap.items.map((i) => i.item_id)).toEqual(['A12']);
    expect(JSON.stringify(snap)).not.toContain('6281234567890');
  });

  it('item pada kategori tampil=false tidak masuk snapshot publik', () => {
    const snap = buildPublicSnapshot({
      version: 1,
      generatedAt: '2026-12-09T00:00:00Z',
      lastVerifiedAt: '2026-12-09T00:00:00Z',
      kategori: [{ id: 'K1', slug: 'tersembunyi', nama: 'Tersembunyi', urutan: 1, tampil: false }],
      items: [{ ...baseItem, kategori_id: 'K1' }],
      dokumen: [makeDoc({ item_id: 'A12' })],
      pengalihan: []
    });
    expect(snap.items).toHaveLength(0);
    expect(snap.kategori).toHaveLength(0);
  });
});
