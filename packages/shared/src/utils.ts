import { Item, Pic, StatusItemCode } from './types';

export function slugify(text: string): string {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function validateWaE164(phone: string): { valid: boolean; normalized: string; error?: string } {
  const cleaned = String(phone || '').replace(/[\s\-()]/g, '');
  if (!cleaned) {
    return { valid: false, normalized: '', error: 'Nomor WhatsApp wajib diisi' };
  }
  if (cleaned.startsWith('+')) {
    return { valid: false, normalized: '', error: 'Gunakan format 628xxx tanpa tanda +' };
  }
  if (cleaned.startsWith('0')) {
    return { valid: false, normalized: '', error: 'Gunakan kode negara 62 (bukan 0 di depan)' };
  }
  if (!/^62[0-9]{8,13}$/.test(cleaned)) {
    return { valid: false, normalized: '', error: 'Format nomor harus 62 diikuti 8-13 digit angka' };
  }
  return { valid: true, normalized: cleaned };
}

export function linkIngatkan(
  item: Pick<Item, 'jenis_informasi' | 'drive_folder_id'>,
  pic: Pick<Pic, 'wa_e164'>,
  status: StatusItemCode | string
): string {
  const check = validateWaE164(pic.wa_e164);
  if (!check.valid) {
    throw new Error(check.error || 'Nomor WhatsApp PIC tidak valid');
  }
  const folder = `https://drive.google.com/drive/folders/${item.drive_folder_id}`;
  const teks =
    `Mohon update dokumen "${item.jenis_informasi}" (status: ${status}). ` +
    `Silakan unggah di: ${folder}. Terima kasih.`;
  return `https://wa.me/${check.normalized}?text=${encodeURIComponent(teks)}`;
}

export function cleanDocumentTitle(filename: string): string {
  return String(filename || '')
    .replace(/\.(pdf|docx?|xlsx?|pptx?|csv|txt)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePortalUrl(url: string): string {
  let u = String(url || '').trim();
  if (u.startsWith('http://mataram.pom.go.id')) {
    u = u.replace('http://', 'https://');
  }
  u = u.replace(/([?&])authuser=\d+(&?)/gi, (_, p1, p2) => {
    if (p1 === '?' && p2 === '&') return '?';
    if (p1 === '&' && p2 === '&') return '&';
    return '';
  });
  return u.replace(/[?&]$/, '');
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON aman untuk disisipkan di dalam tag <script>. */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const BULAN = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

export function formatTanggal(value: string | Date | null | undefined): string {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const STATUS_LABEL: Record<string, string> = {
  LENGKAP: 'Lengkap',
  PERLU_UPDATE: 'Perlu Update',
  BELUM_ADA: 'Belum Ada',
  BERMASALAH: 'Bermasalah',
  PERLU_REVIEW: 'Perlu Review'
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] || status;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}
