import { describe, expect, it } from 'vitest';
import { linkIngatkan, normalizePortalUrl, slugify, validateWaE164 } from './utils';

describe('shared utils — linkIngatkan & validasi WA E164', () => {
  it('validasi nomor WA format 62xxx', () => {
    expect(validateWaE164('6281234567890').valid).toBe(true);
    expect(validateWaE164('+6281234567890').valid).toBe(false);
    expect(validateWaE164('081234567890').valid).toBe(false);
  });

  it('membuat tautan wa.me dengan folder Drive item', () => {
    const url = linkIngatkan(
      { jenis_informasi: 'Laporan Kinerja', drive_folder_id: 'FOLDER_XYZ' },
      { wa_e164: '6281234567890' },
      'PERLU_UPDATE'
    );
    expect(url).toContain('https://wa.me/6281234567890?text=');
    expect(decodeURIComponent(url)).toContain('https://drive.google.com/drive/folders/FOLDER_XYZ');
    expect(decodeURIComponent(url)).toContain('Laporan Kinerja');
  });

  it('slugify & normalizePortalUrl', () => {
    expect(slugify('Laporan Kinerja (LKjIP) 2026')).toBe('laporan-kinerja-lkjip-2026');
    expect(normalizePortalUrl('http://mataram.pom.go.id/storage/a.pdf?authuser=0')).toBe(
      'https://mataram.pom.go.id/storage/a.pdf'
    );
  });
});
