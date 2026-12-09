import { describe, expect, it } from 'vitest';
import { columnLetter, mapRowByHeaders, rowsToObjects } from './sheetMapping';

describe('columnLetter', () => {
  it('mengubah indeks kolom 0-based menjadi huruf A, Z, AA', () => {
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(25)).toBe('Z');
    expect(columnLetter(26)).toBe('AA');
    expect(columnLetter(27)).toBe('AB');
  });
});

describe('rowsToObjects', () => {
  it('memetakan berdasarkan nama header, bukan indeks', () => {
    const rows = [
      ['nama', 'id', 'aktif'],
      ['Budi', 'P01', 'TRUE']
    ];
    expect(rowsToObjects(rows)).toEqual([{ nama: 'Budi', id: 'P01', aktif: 'TRUE' }]);
  });

  it('mengabaikan header kosong dan sel yang tidak ada', () => {
    const rows = [
      ['id', '', 'nama'],
      ['A01', 'x']
    ];
    expect(rowsToObjects(rows)).toEqual([{ id: 'A01', nama: '' }]);
  });

  it('mengembalikan array kosong bila hanya ada header', () => {
    expect(rowsToObjects([['id', 'nama']])).toEqual([]);
    expect(rowsToObjects([])).toEqual([]);
  });
});

describe('mapRowByHeaders', () => {
  it('menyusun nilai sesuai urutan header dan mengosongkan kolom yang tidak diberikan', () => {
    expect(mapRowByHeaders(['id', 'nama', 'aktif'], { aktif: true, id: 'A01' })).toEqual(['A01', '', 'TRUE']);
  });

  it('mengubah boolean dan angka menjadi string sel', () => {
    expect(mapRowByHeaders(['a', 'b', 'c'], { a: false, b: 42, c: null })).toEqual(['FALSE', '42', '']);
  });
});
