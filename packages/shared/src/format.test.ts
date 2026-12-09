import { describe, expect, it } from 'vitest';
import { escapeHtml, formatTanggal, safeJsonForScript, statusLabel } from './utils';

describe('escapeHtml', () => {
  it('meng-escape karakter HTML berbahaya', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;'
    );
  });

  it('mengembalikan string kosong untuk null/undefined', () => {
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
  });
});

describe('safeJsonForScript', () => {
  it('tidak membiarkan urutan penutup script muncul di dalam <script>', () => {
    const out = safeJsonForScript({ judul: '</script><img src=x onerror=alert(1)>' });
    expect(out).not.toContain('</script>');
    expect(out).toContain('\\u003c');
    expect(JSON.parse(out)).toEqual({ judul: '</script><img src=x onerror=alert(1)>' });
  });
});

describe('formatTanggal', () => {
  it('memformat ISO menjadi tanggal Indonesia', () => {
    expect(formatTanggal('2026-12-09T10:00:00Z')).toBe('9 Desember 2026');
  });
  it('mengembalikan tanda hubung untuk tanggal kosong', () => {
    expect(formatTanggal('')).toBe('-');
  });
});

describe('statusLabel', () => {
  it('memberi label manusiawi', () => {
    expect(statusLabel('PERLU_UPDATE')).toBe('Perlu Update');
  });
});
