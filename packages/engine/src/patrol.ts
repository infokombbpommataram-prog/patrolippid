import { Item } from '@ppid/shared';

export type PatrolUnitType = 'folder' | 'link' | 'blackbox';

export interface PatrolUnit {
  unit_id: string;
  jenis: PatrolUnitType;
  item_id: string;
}

/**
 * Antrean patroli non-AI harian (PLAN §6.1):
 * - folder: sinkron isi Drive item
 * - link: cek HTTP tautan luar
 * - blackbox: cocokkan dokumen terbit dengan situs publik
 */
export function buildPatrolQueue(items: Item[], publishedItemIds: string[] = []): PatrolUnit[] {
  const published = new Set(publishedItemIds);
  const queue: PatrolUnit[] = [];

  for (const item of items.filter((i) => i.aktif)) {
    if (item.drive_folder_id) {
      queue.push({ unit_id: `folder:${item.item_id}`, jenis: 'folder', item_id: item.item_id });
    }
    if (item.tipe_cek === 'link' && item.link_wajib) {
      queue.push({ unit_id: `link:${item.item_id}`, jenis: 'link', item_id: item.item_id });
    }
    if (item.tampil_publik && !item.folder_terbatas && published.has(item.item_id)) {
      queue.push({ unit_id: `blackbox:${item.item_id}`, jenis: 'blackbox', item_id: item.item_id });
    }
  }

  return queue;
}

export interface BatchResult {
  batch: PatrolUnit[];
  nextCursor: number;
  done: boolean;
}

/** Ambil beberapa unit kerja mulai dari kursor; sisa dikerjakan cron berikutnya. */
export function takeBatch(queue: PatrolUnit[], cursor: number, size: number): BatchResult {
  const start = Math.max(0, Math.min(cursor, queue.length));
  const batch = queue.slice(start, start + Math.max(0, size));
  const nextCursor = start + batch.length;
  return { batch, nextCursor, done: nextCursor >= queue.length };
}

export interface DailyPatrolState {
  day: string;
  cursor: number;
  queue: PatrolUnit[];
  selesai: boolean;
  ringkasan_terkirim: boolean;
}

export function newDailyPatrolState(day: string, queue: PatrolUnit[]): DailyPatrolState {
  return { day, cursor: 0, queue, selesai: queue.length === 0, ringkasan_terkirim: false };
}
