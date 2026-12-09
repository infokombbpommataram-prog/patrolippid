import { describe, expect, it } from 'vitest';
import { Aturan, Dokumen, StatusItemResult } from '@ppid/shared';
import { InMemoryPpidRepository, DatabaseBundle, SheetsPpidRepository } from './repository';
import type { SheetsClient } from './sheetsClient';

function makeBundle(): DatabaseBundle {
  return {
    kategori: [{ id: 'berkala', slug: 'berkala', nama: 'Berkala', urutan: 1, tampil: true }],
    unit: [{ id: 'TU', nama: 'Tata Usaha' }],
    pic: [
      { pic_id: 'P01', nama: 'Budi', unit_id: 'TU', wa_e164: '628111111111', email_google: 'budi@example.com', aktif: true }
    ],
    items: [
      {
        item_id: 'A01',
        kategori_id: 'berkala',
        slug: 'laporan-kinerja',
        jenis_informasi: 'Laporan Kinerja',
        unit_id: 'TU',
        pic_id: 'P01',
        tipe_cek: 'periode',
        frekuensi: 'tahunan',
        aturan_id: 'tahunan_T-1',
        drive_folder_id: 'folder_a01',
        urutan: 1,
        tampil_publik: true,
        folder_terbatas: false,
        auto_terbit: true,
        dari_form_monev: true,
        aktif: true
      }
    ],
    aturan: [
      { aturan_id: 'tahunan_T-1', jenis_periode: 'tahunan', tenggat_bulan: 3, tenggat_hari: 31, grace_hari: 0 }
    ],
    dokumen: [
      {
        dokumen_id: 'D01',
        item_id: 'A01',
        drive_file_id: 'F01',
        judul: 'Laporan Kinerja 2025',
        tahun: 2025,
        status_publikasi: 'terbit',
        akses_publik_ok: true,
        versi_hash: 'h1'
      }
    ],
    hasilAi: [],
    pengalihan: [],
    pengguna: [],
    config: { ambang_keyakinan_ai: '0.7' }
  };
}

describe('InMemoryPpidRepository', () => {
  it('mengembalikan bundle apa adanya dan menyimpan status/reminder/audit', async () => {
    const bundle = makeBundle();
    const repo = new InMemoryPpidRepository(bundle);

    expect(await repo.loadAll()).toBe(bundle);

    const rows: StatusItemResult[] = [
      { tanggal: '2026-12-09', item_id: 'A01', status: 'LENGKAP', alasan: 'ok', periode_terdeteksi: '2025', periode_wajib: 'Tahun 2025' }
    ];
    await repo.saveStatusItems(rows);
    expect(repo.statusItems).toEqual(rows);

    const log = { waktu: '2026-12-09', item_id: 'A01', pic_id: 'P01', dibuat_oleh: 'admin', pesan: 'https://wa.me/628111111111' };
    await repo.appendReminderLog(log);
    expect(repo.reminderLogs).toEqual([log]);

    const audit = { waktu: '2026-12-09', pengguna: 'admin', aksi: 'update', tab: 'item', kunci: 'A01', sebelum: '', sesudah: '{}' };
    await repo.appendAuditLog(audit);
    expect(repo.auditLogs).toEqual([audit]);
  });

  it('memperbarui metadata dokumen dan status publikasi', async () => {
    const bundle = makeBundle();
    const repo = new InMemoryPpidRepository(bundle);
    await repo.updateDokumenMetadata('D01', { judul: 'Laporan Baru', tahun: 2026, periode_mulai: '2026-01-01', periode_akhir: '2026-12-31' });
    expect(bundle.dokumen[0]).toMatchObject({
      judul: 'Laporan Baru',
      tahun: 2026,
      periode_mulai: '2026-01-01',
      periode_akhir: '2026-12-31'
    });
    await repo.setDokumenStatus('D01', 'ditarik', 'admin', '2026-12-09T00:00:00Z');
    expect(bundle.dokumen[0].status_publikasi).toBe('ditarik');
  });
});

describe('SheetsPpidRepository.loadAll', () => {
  it('memetakan baris berdasarkan nama header, menyambung ulang PIC lewat pic_id, dan mengubah tipe', async () => {
    const raw: Record<string, Record<string, string>[]> = {
      kategori: [{ id: 'berkala', parent_id: '', slug: 'berkala', nama: 'Berkala', urutan: '2', tampil: 'TRUE' }],
      pic: [
        { pic_id: 'P01', nama: 'Budi', unit_id: 'TU', wa_e164: '628111111111', email_google: 'budi@example.com', aktif: 'TRUE' },
        { pic_id: 'P02', nama: 'Sari', unit_id: 'TU', wa_e164: '628222222222', email_google: 'sari@example.com', aktif: 'FALSE' }
      ],
      item: [
        {
          item_id: 'A01',
          kategori_id: 'berkala',
          slug: 'laporan-kinerja',
          jenis_informasi: 'Laporan Kinerja',
          unit_id: 'TU',
          // Rumus/junk di kolom PIC tidak boleh dipercaya.
          pic_nama: 'Nama Lama',
          pic_id: 'P02',
          wa_e164: '0000',
          tipe_cek: '',
          frekuensi: '',
          aturan_id: '',
          drive_folder_id: '',
          urutan: '3',
          tampil_publik: 'FALSE',
          folder_terbatas: 'TRUE',
          auto_terbit: 'FALSE',
          dari_form_monev: 'FALSE',
          aktif: 'TRUE'
        }
      ],
      aturan: [
        { aturan_id: 'tahunan_T-1', jenis_periode: 'tahunan', tenggat_bulan: '3', tenggat_hari: '31', grace_hari: '', tahun_wajib_offset: '', batas_hari: '' }
      ],
      dokumen: [
        { dokumen_id: 'D01', item_id: 'A01', drive_file_id: 'F01', judul: 'Laporan', tahun: '2025', status_publikasi: 'terbit', akses_publik_ok: 'TRUE', versi_hash: 'h1' }
      ],
      hasil_ai: [],
      pengalihan: [],
      pengguna: [],
      config: [{ kunci: 'ambang_keyakinan_ai', nilai: '0.8' }]
    };

    const fakeSheets = { batchReadTabs: async () => raw } as unknown as SheetsClient;
    const repo = new SheetsPpidRepository(fakeSheets);
    const db = await repo.loadAll();

    const item = db.items[0];
    expect(item.pic_id).toBe('P02');
    expect(item.pic_nama).toBe('Sari');
    expect(item.wa_e164).toBe('628222222222');
    expect(item.tipe_cek).toBe('statis');
    expect(item.frekuensi).toBe('tahunan');
    expect(item.aturan_id).toBe('statis_12bln');
    expect(item.urutan).toBe(3);
    expect(item.tampil_publik).toBe(false);
    expect(item.folder_terbatas).toBe(true);

    expect(db.aturan[0]).toMatchObject<Partial<Aturan>>({ grace_hari: 0, tenggat_bulan: 3, tenggat_hari: 31 });
    expect(db.aturan[0].tahun_wajib_offset).toBeUndefined();

    expect(db.dokumen[0]).toMatchObject<Partial<Dokumen>>({ tahun: 2025, akses_publik_ok: true, status_publikasi: 'terbit' });
    expect(db.config.ambang_keyakinan_ai).toBe('0.8');
    expect(db.pic[1].aktif).toBe(false);
  });
});
