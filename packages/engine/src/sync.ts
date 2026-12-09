import {
  Aturan,
  cleanDocumentTitle,
  Dokumen,
  HasilAi,
  Item,
  StatusItemCode,
  StatusItemResult
} from '@ppid/shared';
import { evaluateItemStatus, EvaluateInput } from './evaluate';

/** Bagian database yang dibutuhkan mesin status (tanpa I/O). */
export interface EngineDatabase {
  items: Item[];
  aturan: Aturan[];
  dokumen: Dokumen[];
  hasilAi: HasilAi[];
}

/**
 * Sinkronisasi folder Drive → baris `dokumen` (PLAN §6.4).
 * Fungsi murni: tidak memanggil Drive/Sheets. Pemanggil menyediakan daftar file
 * beserta hasil cek akses publik.
 */

export interface DriveFileInput {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  md5Checksum?: string;
  /** Hasil cek anonim: bisa dibuka tanpa login. */
  akses_publik_ok?: boolean;
}

export interface SyncOptions {
  /** Saklar global `config.auto_terbit`. */
  autoTerbitGlobal: boolean;
  checkedAt: string;
}

export interface SyncUpdate {
  dokumen_id: string;
  drive_file_id: string;
  drive_modified_at?: string;
  versi_hash?: string;
  akses_publik_ok?: boolean;
  terakhir_dicek: string;
}

export interface SyncPlan {
  created: Dokumen[];
  updated: SyncUpdate[];
  missing: Dokumen[];
  temuan: string[];
  checked: number;
}

const SUPPORTED_MIME = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.spreadsheet',
  'application/vnd.google-apps.presentation'
]);

function hashFor(file: DriveFileInput): string {
  if (file.md5Checksum) return file.md5Checksum;
  return `${file.modifiedTime || ''}|${file.size || ''}|${file.mimeType}`;
}

function yearFromName(name: string): number | null {
  const matches = String(name || '').match(/(?:^|\D)(20\d{2})(?:\D|$)/g);
  if (!matches) return null;
  const years = matches
    .map((m) => Number(m.replace(/\D/g, '')))
    .filter((y) => y >= 2000 && y <= new Date().getUTCFullYear() + 1);
  return years.length ? Math.max(...years) : null;
}

export function isSupportedMime(mimeType: string): boolean {
  return SUPPORTED_MIME.has(mimeType);
}

export function planDriveSync(
  item: Item,
  existingDocs: Dokumen[],
  files: DriveFileInput[],
  opts: SyncOptions
): SyncPlan {
  const plan: SyncPlan = { created: [], updated: [], missing: [], temuan: [], checked: 0 };
  const existingByFile = new Map(existingDocs.map((d) => [d.drive_file_id, d]));
  const seen = new Set<string>();

  for (const file of files) {
    seen.add(file.id);
    plan.checked++;

    const aksesOk = file.akses_publik_ok !== false;
    const sizeOk = file.size === undefined || Number(file.size) > 0;
    const mimeOk = isSupportedMime(file.mimeType);
    const dasarOk = aksesOk && sizeOk && mimeOk;

    const existing = existingByFile.get(file.id);
    if (existing) {
      const newHash = hashFor(file);
      const changed = existing.versi_hash !== newHash;
      if (changed || existing.akses_publik_ok !== aksesOk) {
        plan.updated.push({
          dokumen_id: existing.dokumen_id,
          drive_file_id: file.id,
          drive_modified_at: file.modifiedTime,
          versi_hash: newHash,
          akses_publik_ok: aksesOk,
          terakhir_dicek: opts.checkedAt
        });
      }
      if (!dasarOk) {
        plan.temuan.push(`${item.item_id}/${file.name}: ${!mimeOk ? 'format tidak didukung' : !sizeOk ? 'file kosong' : 'tidak dapat diakses publik'}`);
      }
      continue;
    }

    const status = dasarOk && opts.autoTerbitGlobal && item.auto_terbit ? 'terbit' : 'draf';
    if (!dasarOk) {
      plan.temuan.push(
        `${item.item_id}/${file.name}: ${!mimeOk ? `format tidak didukung (${file.mimeType})` : !sizeOk ? 'file kosong' : 'tidak dapat diakses publik'}`
      );
    }

    plan.created.push({
      dokumen_id: `DOK-${file.id}`,
      item_id: item.item_id,
      drive_file_id: file.id,
      judul: cleanDocumentTitle(file.name),
      tahun: yearFromName(file.name),
      status_publikasi: status,
      drive_modified_at: file.modifiedTime,
      versi_hash: hashFor(file),
      akses_publik_ok: aksesOk,
      terakhir_dicek: opts.checkedAt,
      terdeteksi_pada: opts.checkedAt,
      ukuran_bytes: file.size ? Number(file.size) : undefined,
      mime_type: file.mimeType
    });
  }

  for (const doc of existingDocs) {
    if (!seen.has(doc.drive_file_id) && doc.status_publikasi === 'terbit') {
      plan.missing.push(doc);
      plan.temuan.push(`${item.item_id}/${doc.judul}: file tidak ditemukan lagi di folder Drive`);
    }
  }

  return plan;
}

export interface EvaluateAllInput {
  db: EngineDatabase;
  referenceDate: Date;
  ambangKeyakinanAi?: number;
  blackboxByItem?: Record<string, boolean>;
  linkStatusByItem?: Record<string, number | null>;
}

/** Evaluasi semua item aktif memakai aturan dari Sheet. */
export function evaluateAllItems(input: EvaluateAllInput): StatusItemResult[] {
  const aturanMap = new Map(input.db.aturan.map((a) => [a.aturan_id, a]));
  const aiMap = Object.fromEntries(input.db.hasilAi.map((a) => [`${a.dokumen_id}|${a.versi_hash}`, a]));

  return input.db.items
    .filter((i) => i.aktif)
    .map((item) => {
      const evaluateInput: EvaluateInput = {
        item,
        aturan: aturanMap.get(item.aturan_id),
        dokumen: input.db.dokumen,
        hasilAiMap: aiMap,
        referenceDate: input.referenceDate,
        ambangKeyakinanAi: input.ambangKeyakinanAi,
        blackboxVisible: input.blackboxByItem?.[item.item_id] ?? true,
        linkHttpStatus: input.linkStatusByItem?.[item.item_id]
      };
      return evaluateItemStatus(evaluateInput);
    });
}

export function summarizeStatuses(results: StatusItemResult[]): Record<StatusItemCode, number> {
  const summary: Record<StatusItemCode, number> = {
    LENGKAP: 0,
    PERLU_UPDATE: 0,
    BELUM_ADA: 0,
    BERMASALAH: 0,
    PERLU_REVIEW: 0
  };
  for (const r of results) summary[r.status]++;
  return summary;
}
