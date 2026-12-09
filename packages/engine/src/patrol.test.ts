import { describe, expect, it } from 'vitest';
import { Item } from '@ppid/shared';
import { buildPatrolQueue, takeBatch } from './patrol';

const item = (overrides: Partial<Item>): Item => ({
  item_id: 'A01',
  kategori_id: 'berkala',
  slug: 'slug',
  jenis_informasi: 'Informasi',
  unit_id: 'TU',
  tipe_cek: 'periode',
  frekuensi: 'tahunan',
  aturan_id: 'tahunan_T-1',
  drive_folder_id: 'FOLDER1',
  urutan: 1,
  tampil_publik: true,
  folder_terbatas: false,
  auto_terbit: true,
  dari_form_monev: true,
  aktif: true,
  ...overrides
});

describe('buildPatrolQueue', () => {
  it('membuat unit folder untuk item aktif berfolder dan unit link untuk item tautan', () => {
    const q = buildPatrolQueue([
      item({ item_id: 'A01' }),
      item({ item_id: 'B01', tipe_cek: 'link', link_wajib: 'https://example.com', drive_folder_id: '' }),
      item({ item_id: 'C01', aktif: false }),
      item({ item_id: 'D01', drive_folder_id: '' })
    ]);
    expect(q.map((u) => [u.jenis, u.item_id])).toEqual([
      ['folder', 'A01'],
      ['link', 'B01']
    ]);
  });

  it('memasukkan blackbox hanya untuk item publik yang punya dokumen', () => {
    const q = buildPatrolQueue([item({ item_id: 'A01' }), item({ item_id: 'C01', tampil_publik: false })], ['A01']);
    expect(q.filter((u) => u.jenis === 'blackbox').map((u) => u.item_id)).toEqual(['A01']);
  });
});

describe('takeBatch', () => {
  const queue = [
    { unit_id: 'folder:A01', jenis: 'folder' as const, item_id: 'A01' },
    { unit_id: 'folder:A02', jenis: 'folder' as const, item_id: 'A02' },
    { unit_id: 'link:B01', jenis: 'link' as const, item_id: 'B01' }
  ];

  it('mengambil sejumlah unit dari kursor', () => {
    expect(takeBatch(queue, 0, 2).batch.map((u) => u.unit_id)).toEqual(['folder:A01', 'folder:A02']);
    expect(takeBatch(queue, 2, 2)).toMatchObject({ nextCursor: 3, done: true });
  });

  it('kursor melewati batas dianggap selesai dan dijepit ke panjang antrean', () => {
    expect(takeBatch(queue, 99, 5)).toEqual({ batch: [], nextCursor: 3, done: true });
  });
});
