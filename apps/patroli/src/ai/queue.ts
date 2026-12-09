import {
  AiConfig,
  AiJob,
  AiUnit,
  HasilAi
} from '@ppid/shared';
import {
  DEFAULT_AI_CONFIG,
  guardAiResult,
  pickUnitsForTick,
  RateLimiterState,
  selectDocumentsForAi
} from '@ppid/engine';
import { Env } from '../env';
import { createRepo, invalidateDatabase, loadDatabase } from '../repo';
import { callGemini, DEFAULT_GEMINI_MODEL, toHasilAi } from './gemini';
import type { AiJobRecord } from '@ppid/data';

const QUEUE_KEY = 'ai:queue';
const LEDGER_KEY = 'ai:ledger';
const TICK_LIMIT = 2;
const MAX_QUEUE = 200;

interface QueueState {
  jobs: AiJob[];
  units: AiUnit[];
  updated_at: string;
}

interface JobCounts {
  total: number;
  selesai: number;
  ragu: number;
  gagal: number;
  dilewati: number;
}

function dayKeyWita(now = new Date()): string {
  const wita = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return wita.toISOString().slice(0, 10);
}

function emptyLedger(): RateLimiterState {
  return { ledger: [], rpd: {}, cooldownUntil: 0 };
}

async function readQueue(env: Env): Promise<QueueState> {
  const raw = await env.STATE.get(QUEUE_KEY);
  if (!raw) return { jobs: [], units: [], updated_at: new Date().toISOString() };
  try {
    return JSON.parse(raw) as QueueState;
  } catch {
    return { jobs: [], units: [], updated_at: new Date().toISOString() };
  }
}

function countUnits(units: AiUnit[]): JobCounts {
  return {
    total: units.length,
    selesai: units.filter((u) => u.status === 'selesai').length,
    ragu: units.filter((u) => u.status === 'ragu').length,
    gagal: units.filter((u) => u.status === 'gagal').length,
    dilewati: units.filter((u) => u.status === 'dilewati').length
  };
}

function jobToRecord(job: AiJob, counts: JobCounts): AiJobRecord {
  return {
    job_id: job.job_id,
    dibuat_oleh: job.dibuat_oleh,
    dibuat_pada: job.dibuat_pada,
    cakupan_jenis: job.cakupan.jenis,
    cakupan_id: job.cakupan.id,
    mode: job.mode,
    status: job.status,
    est_permintaan: `${job.est_permintaan[0]}-${job.est_permintaan[1]}`,
    est_token: job.est_token,
    total: counts.total,
    selesai: counts.selesai,
    ragu: counts.ragu,
    gagal: counts.gagal,
    dilewati: counts.dilewati
  };
}

export interface CreateJobInput {
  scope: { jenis: 'kategori' | 'item' | 'dokumen'; id: string };
  mode: 'baru' | 'ulang_ragu' | 'semua' | 'paksa';
  actor: string;
}

export interface CreateJobResult {
  job_id: string;
  total_dokumen: number;
  est_permintaan: [number, number];
  est_token: number;
  dilewati: number;
}

export async function createAiJob(env: Env, input: CreateJobInput, cfg: AiConfig = DEFAULT_AI_CONFIG): Promise<CreateJobResult> {
  const db = await loadDatabase(env);
  const at = new Date().toISOString();
  const jobsId = `AI-${Date.now().toString(36).toUpperCase()}`;

  let items = db.items.filter((i) => i.aktif && !i.folder_terbatas);
  if (input.scope.jenis === 'kategori') items = items.filter((i) => i.kategori_id === input.scope.id);
  if (input.scope.jenis === 'item') items = items.filter((i) => i.item_id === input.scope.id);

  let docs = db.dokumen.filter((d) => d.status_publikasi === 'terbit');
  if (input.scope.jenis === 'dokumen') docs = docs.filter((d) => d.dokumen_id === input.scope.id);
  else docs = docs.filter((d) => items.some((i) => i.item_id === d.item_id));

  const aiMap = Object.fromEntries(db.hasilAi.map((a) => [`${a.dokumen_id}|${a.versi_hash}`, a]));
  const selected = selectDocumentsForAi(items, docs, aiMap, input.mode, cfg);
  const total = Math.min(selected.length, MAX_QUEUE);

  const units: AiUnit[] = selected.slice(0, total).map((d) => ({
    job_id: jobsId,
    dokumen_id: d.dokumen_id,
    versi_hash: d.versi_hash || '',
    tahap: 'sampul',
    status: 'antre',
    percobaan: 0,
    est_token: cfg.chunkTokenMax
  }));

  const job: AiJob = {
    job_id: jobsId,
    dibuat_oleh: input.actor,
    dibuat_pada: at,
    cakupan: input.scope,
    mode: input.mode,
    status: units.length ? 'antre' : 'selesai',
    est_permintaan: [units.length, units.length],
    est_token: units.length * cfg.chunkTokenMax,
    total: units.length,
    selesai: 0,
    ragu: 0,
    gagal: 0,
    dilewati: 0
  };

  const queue = await readQueue(env);
  queue.jobs.push(job);
  queue.jobs = queue.jobs.slice(-50);
  queue.units.push(...units);
  queue.updated_at = at;
  await env.STATE.put(QUEUE_KEY, JSON.stringify(queue));

  const { repo } = createRepo(env);
  await repo.upsertAiJob(jobToRecord(job, { total: units.length, selesai: 0, ragu: 0, gagal: 0, dilewati: 0 }));

  return {
    job_id: jobsId,
    total_dokumen: units.length,
    est_permintaan: [units.length, units.length],
    est_token: units.length * cfg.chunkTokenMax,
    dilewati: selected.length - total
  };
}

export interface AiTickResult {
  processed: number;
  skipped: number;
  rateLimited: boolean;
  message: string;
}

export async function runAiTick(env: Env, cfg: AiConfig = DEFAULT_AI_CONFIG): Promise<AiTickResult> {
  if (!env.GEMINI_API_KEY) {
    return { processed: 0, skipped: 0, rateLimited: false, message: 'GEMINI_API_KEY belum diatur' };
  }
  const queue = await readQueue(env);
  const now = Date.now();
  const day = dayKeyWita(new Date(now));
  const rawLedger = await env.STATE.get(LEDGER_KEY);
  const ledger: RateLimiterState = rawLedger ? (JSON.parse(rawLedger) as RateLimiterState) : emptyLedger();
  // Job yang ditunda karena kuota tidak lanjut otomatis; operator memanggil /api/ai/resume.
  const pausedJobs = new Set(queue.jobs.filter((j) => j.status === 'ditunda_kuota').map((j) => j.job_id));
  const antre = queue.units.filter((u) => u.status === 'antre' && !pausedJobs.has(u.job_id));
  if (!antre.length) {
    const msg = pausedJobs.size
      ? 'Antrean AI ditunda karena kuota. Tekan "Lanjutkan antrean AI" setelah kuota reset.'
      : 'Antrean AI kosong';
    return { processed: 0, skipped: 0, rateLimited: false, message: msg };
  }

  const { picked, quotaExceeded } = pickUnitsForTick(antre, ledger, day, now, cfg);
  if (!picked.length) {
    if (quotaExceeded) {
      const { repo } = createRepo(env);
      for (const job of queue.jobs) {
        if (queue.units.some((u) => u.job_id === job.job_id && u.status === 'antre' && !pausedJobs.has(u.job_id))) {
          job.status = 'ditunda_kuota';
          await repo.upsertAiJob(
            jobToRecord(job, {
              total: job.total,
              selesai: job.selesai,
              ragu: job.ragu,
              gagal: job.gagal,
              dilewati: job.dilewati
            })
          );
        }
      }
      await env.STATE.put(QUEUE_KEY, JSON.stringify(queue));
    }
    const msg = quotaExceeded ? 'Kuota harian AI habis; antrean ditunda' : 'Menunggu jendela pembatas laju';
    return { processed: 0, skipped: 0, rateLimited: quotaExceeded, message: msg };
  }

  const db = await loadDatabase(env);
  const { repo, drive } = createRepo(env);
  const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const processedUnits = picked.slice(0, TICK_LIMIT);
  let processed = 0;
  let skipped = 0;
  let rateLimited = false;
  const hasilRows: HasilAi[] = [];
  const touchedJobs = new Set<string>();
  const touchedUnits: AiUnit[] = [];

  for (const unit of processedUnits) {
    touchedJobs.add(unit.job_id);
    touchedUnits.push(unit);
    const doc = db.dokumen.find((d) => d.dokumen_id === unit.dokumen_id);
    const item = doc ? db.items.find((i) => i.item_id === doc.item_id) : undefined;
    if (!doc || !item) {
      unit.status = 'gagal';
      unit.alasan = 'Dokumen/item tidak ditemukan';
      continue;
    }
    if (item.folder_terbatas || doc.status_publikasi !== 'terbit') {
      unit.status = 'dilewati';
      unit.alasan = 'Dokumen tidak publik / folder terbatas';
      skipped++;
      continue;
    }
    if (doc.mime_type && doc.mime_type !== 'application/pdf') {
      unit.status = 'dilewati';
      unit.alasan = `Hanya PDF yang didukung (${doc.mime_type})`;
      skipped++;
      continue;
    }

    let download: Awaited<ReturnType<typeof drive.downloadFile>>;
    try {
      download = await drive.downloadFile(doc.drive_file_id);
    } catch (err) {
      unit.percobaan++;
      unit.alasan = String(err).slice(0, 200);
      if (unit.percobaan >= 2) unit.status = 'gagal';
      skipped++;
      continue;
    }
    if (download.mimeType !== 'application/pdf') {
      unit.status = 'dilewati';
      unit.alasan = `Hanya PDF yang didukung (${download.mimeType})`;
      skipped++;
      continue;
    }

    const res = await callGemini(env, item, doc, download.bytes, download.mimeType);
    if (!res.ok) {
      unit.percobaan++;
      unit.alasan = res.error.slice(0, 200);
      if (res.rateLimited) {
        rateLimited = true;
        ledger.cooldownUntil = now + (res.retryAfterMs || 60000);
        break;
      }
      if (unit.percobaan >= 2) unit.status = 'gagal';
      skipped++;
      continue;
    }

    const guard = guardAiResult(
      res.result,
      null,
      doc.tahun ?? null,
      new Date().getUTCFullYear(),
      cfg.ambangKeyakinan
    );
    hasilRows.push(toHasilAi(doc, res.result, model, new Date().toISOString(), guard.adjustedKeyakinan));
    unit.status = guard.adjustedKeyakinan < cfg.ambangKeyakinan || !res.result.bukti_kutipan ? 'ragu' : 'selesai';
    unit.alasan = guard.alasan.join('; ') || undefined;
    processed++;

    ledger.ledger.push({ ts: now, tokens: res.tokens });
    ledger.rpd[day] = (ledger.rpd[day] || 0) + 1;
  }

  // Hitungan job dihitung dari unit yang masih tersimpan (termasuk yang selesai).
  queue.updated_at = new Date().toISOString();

  for (const jobId of touchedJobs) {
    const job = queue.jobs.find((j) => j.job_id === jobId);
    if (!job) continue;
    const counts = countUnits(touchedUnits.filter((u) => u.job_id === jobId));
    const sisa = queue.units.filter((u) => u.job_id === jobId && u.status === 'antre').length;
    job.selesai += counts.selesai;
    job.ragu += counts.ragu;
    job.gagal += counts.gagal;
    job.dilewati += counts.dilewati;
    job.total = Math.max(job.total, job.selesai + job.ragu + job.gagal + job.dilewati + sisa);
    job.status = sisa === 0 ? (job.gagal === job.total ? 'gagal' : 'selesai') : 'jalan';
    await repo.upsertAiJob(jobToRecord(job, {
      total: job.total,
      selesai: job.selesai,
      ragu: job.ragu,
      gagal: job.gagal,
      dilewati: job.dilewati
    }));
  }

  if (hasilRows.length) {
    await repo.saveHasilAi(hasilRows);
    invalidateDatabase(env);
  }
  // Setelah hitungan tersimpan, buang unit terminal agar KV tidak membengkak.
  queue.units = queue.units.filter((u) => u.status === 'antre').slice(-MAX_QUEUE);
  ledger.ledger = ledger.ledger.filter((e) => e.ts > now - 24 * 60 * 60 * 1000);
  for (const key of Object.keys(ledger.rpd)) {
    if (key < dayKeyWita(new Date(now - 7 * 24 * 60 * 60 * 1000))) delete ledger.rpd[key];
  }
  await env.STATE.put(QUEUE_KEY, JSON.stringify(queue));
  await env.STATE.put(LEDGER_KEY, JSON.stringify(ledger));

  return {
    processed,
    skipped,
    rateLimited,
    message: `AI: ${processed} selesai, ${skipped} dilewati/gagal`
  };
}

export interface AiQueueStatus {
  jobs: AiJob[];
  antre: number;
  ditunda: number;
  hari_ini: number;
  batas_harian: number;
}

/** Operator menyetujui lanjut setelah kuota reset; cron berikutnya yang memproses. */
export async function resumeAiJobs(env: Env): Promise<{ resumed: number; antre: number }> {
  const queue = await readQueue(env);
  let resumed = 0;
  for (const job of queue.jobs) {
    if (job.status === 'ditunda_kuota') {
      job.status = 'antre';
      resumed++;
    }
  }
  if (resumed) {
    queue.updated_at = new Date().toISOString();
    await env.STATE.put(QUEUE_KEY, JSON.stringify(queue));
  }
  return { resumed, antre: queue.units.filter((u) => u.status === 'antre').length };
}

export async function getAiQueueStatus(env: Env): Promise<AiQueueStatus> {
  const queue = await readQueue(env);
  const raw = await env.STATE.get(LEDGER_KEY);
  const ledger: RateLimiterState = raw ? (JSON.parse(raw) as RateLimiterState) : emptyLedger();
  const day = dayKeyWita();
  return {
    jobs: queue.jobs.slice(-20),
    antre: queue.units.filter((u) => u.status === 'antre').length,
    ditunda: queue.jobs.filter((j) => j.status === 'ditunda_kuota').length,
    hari_ini: ledger.rpd[day] || 0,
    batas_harian: DEFAULT_AI_CONFIG.rpdSafe
  };
}
