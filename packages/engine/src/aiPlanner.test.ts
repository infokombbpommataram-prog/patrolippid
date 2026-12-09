import { describe, expect, it } from 'vitest';
import { AiUnit, Dokumen, HasilAi, Item } from '@ppid/shared';
import {
  DEFAULT_AI_CONFIG,
  guardAiResult,
  mergeWindowCounts,
  pickUnitsForTick,
  planDocumentChunks,
  selectDocumentsForAi
} from './aiPlanner';

describe('aiPlanner — skenario Rancangan_Pemeriksaan_AI.md §10', () => {
  it('pembatas laju: maks 12 RPM per tick dan berhenti di RPD ke-400', () => {
    const queue: AiUnit[] = Array.from({ length: 30 }, (_, i) => ({
      job_id: 'JOB1',
      dokumen_id: `D${i}`,
      versi_hash: 'h1',
      tahap: 'sampul',
      status: 'antre',
      percobaan: 0,
      est_token: 5000
    }));
    const state = { ledger: [], rpd: { '2026-12-09': 0 }, cooldownUntil: 0 };
    const tick1 = pickUnitsForTick(queue, state, '2026-12-09', 100000);
    expect(tick1.picked.length).toBe(12);
    expect(tick1.quotaExceeded).toBe(false);

    const stateAt400 = { ledger: [], rpd: { '2026-12-09': 400 }, cooldownUntil: 0 };
    const tickLimit = pickUnitsForTick(queue, stateAt400, '2026-12-09', 200000);
    expect(tickLimit.picked.length).toBe(0);
    expect(tickLimit.quotaExceeded).toBe(true);
  });

  it('jendela token: tahan unit jika melewati 200.000 TPM', () => {
    const queue: AiUnit[] = [
      { job_id: 'J', dokumen_id: 'D1', versi_hash: 'h', tahap: 'sampul', status: 'antre', percobaan: 0, est_token: 150000 },
      { job_id: 'J', dokumen_id: 'D2', versi_hash: 'h', tahap: 'sampul', status: 'antre', percobaan: 0, est_token: 60000 }
    ];
    const res = pickUnitsForTick(queue, { ledger: [], rpd: {}, cooldownUntil: 0 }, '2026-12-09', 100000);
    expect(res.picked.map((u) => u.dokumen_id)).toEqual(['D1']);
  });

  it('perencana chunk: periode 40 hal -> sampul 1-5 + hal terakhir; jumlah 70 hal -> 4 jendela; 130 hal -> PERLU_REVIEW', () => {
    const p40 = planDocumentChunks('periode', 40);
    expect(p40.status).toBe('ok');
    expect(p40.requests[0].pages).toEqual([1, 2, 3, 4, 5, 40]);

    const j70 = planDocumentChunks('jumlah', 70);
    expect(j70.status).toBe('ok');
    expect(j70.requests.length).toBe(4);

    const j130 = planDocumentChunks('jumlah', 130);
    expect(j130.status).toBe('perlu_review');
  });

  it('pemilihan dokumen: maks 3 terbaru per item, lewati cache kecuali paksa', () => {
    const item: Item = {
      item_id: 'A1', kategori_id: 'berkala', slug: 'a1', jenis_informasi: 'A1', unit_id: 'TU',
      tipe_cek: 'periode', frekuensi: 'tahunan', aturan_id: 'tahunan_T-1', drive_folder_id: 'F',
      urutan: 1, tampil_publik: true, folder_terbatas: false, auto_terbit: true, dari_form_monev: true, aktif: true
    };
    const docs: Dokumen[] = Array.from({ length: 8 }, (_, i) => ({
      dokumen_id: `D${i}`, item_id: 'A1', drive_file_id: `F${i}`, judul: `Doc ${i}`,
      status_publikasi: 'terbit', akses_publik_ok: true, versi_hash: `v${i}`,
      drive_modified_at: `2026-01-0${i + 1}T00:00:00Z`
    }));
    const cache: Record<string, HasilAi> = {
      'D7|v7': {
        dokumen_id: 'D7', versi_hash: 'v7', jenis_dokumen: 'Lap', sesuai_kategori: true,
        keyakinan: 0.9, bukti_kutipan: 'Lap', model: 'gemini', diproses_pada: '2026-12-09'
      }
    };
    expect(selectDocumentsForAi([item], docs, cache, 'baru', DEFAULT_AI_CONFIG).length).toBe(2);
    expect(selectDocumentsForAi([item], docs, cache, 'paksa', DEFAULT_AI_CONFIG).length).toBe(3);
  });

  it('guard hasil: kutipan tak ditemukan -> keyakinan turun; tahun 1850 / konflik nama file -> ragu', () => {
    const g1 = guardAiResult(
      { tahun: 2025, periode_mulai: '2025-01-01', periode_akhir: '2025-12-31', keyakinan: 0.95, bukti_kutipan: 'Teks palsu' },
      'Laporan Kinerja Tahun 2025',
      2025,
      2026
    );
    expect(g1.ragu).toBe(true);
    expect(g1.adjustedKeyakinan).toBeLessThanOrEqual(0.5);

    const g2 = guardAiResult(
      { tahun: 1850, keyakinan: 0.9, bukti_kutipan: 'Laporan' },
      'Laporan Tahun 1850',
      2025,
      2026
    );
    expect(g2.ragu).toBe(true);
  });

  it('penggabungan jendela jumlah', () => {
    expect(mergeWindowCounts([{ jumlah: 4 }, { jumlah: 7 }, { jumlah: 3 }])).toBe(14);
  });
});
