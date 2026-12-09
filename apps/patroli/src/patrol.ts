import {
  buildPatrolQueue,
  buildPublicSnapshot,
  evaluateAllItems,
  newDailyPatrolState,
  planDriveSync,
  summarizeStatuses,
  takeBatch
} from '@ppid/engine';
import type { DailyPatrolState, PatrolUnit } from '@ppid/engine';
import { Dokumen } from '@ppid/shared';
import { DriveFileInput } from '@ppid/engine';
import { Env } from './env';
import { createRepo, invalidateDatabase, loadDatabase } from './repo';

const STATE_KEY = 'patrol:state';
const SNAP_CHECKSUM = 'snapshot:checksum';
const HEALTH_FAIL_KEY = 'health:public_fail';
const DAY_MS = 24 * 60 * 60 * 1000;

interface ExtendedState extends DailyPatrolState {
  link_status: Record<string, number | null>;
  blackbox: Record<string, boolean>;
}

function todayWita(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function itemPath(kategori: string, slug: string): string {
  return `/informasi/${encodeURIComponent(kategori)}/${encodeURIComponent(slug)}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function publishSnapshot(
  env: Env,
  opts: { force?: boolean } = {}
): Promise<{ published: boolean; version: number; itemCount: number }> {
  const { repo } = createRepo(env);
  const db = await repo.loadAll();
  const now = new Date().toISOString();

  const payload = {
    kategori: db.kategori,
    items: db.items.filter((i) => i.aktif && i.tampil_publik && !i.folder_terbatas),
    dokumen: db.dokumen.filter((d) => d.status_publikasi === 'terbit'),
    pengalihan: db.pengalihan
  };
  const checksum = await sha256Hex(JSON.stringify(payload));

  const prevChecksum = await env.SNAPSHOT.get(SNAP_CHECKSUM);
  const current = await env.SNAPSHOT.get('snapshot:current');
  if (!opts.force && current && prevChecksum === checksum) {
    const version = Number((await env.SNAPSHOT.get('snapshot:version')) || '0');
    const snap = await env.SNAPSHOT.get(current);
    const itemCount = snap ? (JSON.parse(snap) as { items?: unknown[] }).items?.length || 0 : 0;
    return { published: false, version, itemCount };
  }

  const prevVer = Number((await env.SNAPSHOT.get('snapshot:version')) || '0');
  const nextVer = prevVer + 1;
  const snapshot = buildPublicSnapshot({
    version: nextVer,
    generatedAt: now,
    lastVerifiedAt: now,
    kategori: db.kategori,
    items: db.items,
    dokumen: db.dokumen,
    pengalihan: db.pengalihan
  });

  const key = `snapshot:v${nextVer}`;
  await env.SNAPSHOT.put(key, JSON.stringify(snapshot));
  await env.SNAPSHOT.put('snapshot:current', key);
  await env.SNAPSHOT.put('snapshot:version', String(nextVer));
  await env.SNAPSHOT.put(SNAP_CHECKSUM, checksum);
  return { published: true, version: nextVer, itemCount: snapshot.items.length };
}

export async function sendSystemEmail(env: Env, to: string, subject: string, text: string): Promise<boolean> {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM || !to) return false;
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: to.split(',').map((s) => s.trim()).filter(Boolean),
        subject,
        text
      })
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function loadState(env: Env, queue: PatrolUnit[]): Promise<ExtendedState> {
  const raw = await env.STATE.get(STATE_KEY);
  const day = todayWita();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as ExtendedState;
      if (parsed.day === day) return parsed;
    } catch {
      /* bangun state baru */
    }
  }
  const base = newDailyPatrolState(day, queue);
  return { ...base, link_status: {}, blackbox: {} };
}

interface SyncOutcome {
  checked: number;
  created: number;
  updated: number;
  temuan: string[];
}

async function syncFolderItem(env: Env, itemId: string, checkedAt: string): Promise<SyncOutcome> {
  const db = await loadDatabase(env);
  const item = db.items.find((i) => i.item_id === itemId);
  if (!item) return { checked: 0, created: 0, updated: 0, temuan: ['Item tidak ditemukan'] };
  const { repo, drive } = createRepo(env);
  const existing = db.dokumen.filter((d) => d.item_id === itemId);
  const files = await drive.listFolderFiles(item.drive_folder_id);

  const currentByFile = new Map(existing.map((d) => [d.drive_file_id, d]));
  const inputs: DriveFileInput[] = [];
  for (const file of files) {
    const prev = currentByFile.get(file.id);
    const hash = file.md5Checksum || `${file.modifiedTime || ''}|${file.size || ''}|${file.mimeType}`;
    let akses = prev?.akses_publik_ok;
    if (!prev || prev.versi_hash !== hash) {
      akses = await drive.checkPublicAccess(file.id);
    }
    inputs.push({
      id: file.id,
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
      modifiedTime: file.modifiedTime,
      md5Checksum: file.md5Checksum,
      akses_publik_ok: akses
    });
  }

  const autoTerbitGlobal = (db.config.auto_terbit || 'TRUE').toUpperCase() === 'TRUE';
  const plan = planDriveSync(item, existing, inputs, { autoTerbitGlobal, checkedAt });
  if (plan.created.length) await repo.appendDokumen(plan.created);
  if (plan.updated.length) await repo.updateDokumenDetection(plan.updated);
  if (plan.created.length || plan.updated.length) invalidateDatabase(env);

  return { checked: plan.checked, created: plan.created.length, updated: plan.updated.length, temuan: plan.temuan };
}

async function checkLink(url: string): Promise<number | null> {
  try {
    const resp = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10000)
    });
    return resp.status;
  } catch {
    return 0;
  }
}

async function checkBlackbox(env: Env, itemId: string, publishedDocs: Dokumen[]): Promise<boolean | undefined> {
  if (!env.PUBLIC_BASE_URL) return undefined;
  const db = await loadDatabase(env);
  const item = db.items.find((i) => i.item_id === itemId);
  if (!item) return false;
  try {
    const resp = await fetch(`${env.PUBLIC_BASE_URL}${itemPath(item.kategori_id, item.slug)}`, {
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) return false;
    const html = await resp.text();
    return publishedDocs.every((d) => html.includes(d.dokumen_id));
  } catch {
    return false;
  }
}

export interface PatrolTickResult {
  batch: number;
  done: boolean;
  created: number;
  temuan: number;
  evaluated?: number;
  snapshot?: { published: boolean; version: number; itemCount: number };
  message: string;
}

export async function runPatrolTick(
  env: Env,
  opts: { manual?: boolean } = {}
): Promise<PatrolTickResult> {
  const db = await loadDatabase(env);
  const publishedIds = Array.from(
    new Set(db.dokumen.filter((d) => d.status_publikasi === 'terbit').map((d) => d.item_id))
  );
  const queue = buildPatrolQueue(db.items, publishedIds);
  const state = await loadState(env, queue);

  // Operator menekan "Jalankan Satu Batch Patroli" setelah antrean hari ini
  // selesai (mis. baru mengunggah dokumen) -> mulai putaran baru, bukan diam.
  if (opts.manual && state.selesai) {
    state.cursor = 0;
    state.queue = queue;
    state.selesai = queue.length === 0;
    state.ringkasan_terkirim = false;
  }
  const batchSize = Math.max(1, Math.min(10, Number(env.PATROL_BATCH_SIZE || '2')));
  const { batch, nextCursor, done } = takeBatch(state.queue, state.cursor, batchSize);
  const at = new Date().toISOString();
  const runId = `RUN-${Date.now().toString(36).toUpperCase()}`;
  const temuan: Array<{ run_id: string; item_id: string; jenis: string; pesan: string }> = [];
  let created = 0;

  for (const unit of batch) {
    try {
      if (unit.jenis === 'folder') {
        const res = await syncFolderItem(env, unit.item_id, at);
        created += res.created;
        for (const msg of res.temuan) {
          temuan.push({ run_id: runId, item_id: unit.item_id, jenis: 'sinkron_drive', pesan: msg });
        }
      } else if (unit.jenis === 'link') {
        const item = db.items.find((i) => i.item_id === unit.item_id);
        if (item?.link_wajib) state.link_status[item.item_id] = await checkLink(item.link_wajib);
      } else if (unit.jenis === 'blackbox') {
        const docs = db.dokumen.filter((d) => d.item_id === unit.item_id && d.status_publikasi === 'terbit');
        const visible = await checkBlackbox(env, unit.item_id, docs);
        if (visible !== undefined) state.blackbox[unit.item_id] = visible;
      }
    } catch (err) {
      temuan.push({
        run_id: runId,
        item_id: unit.item_id,
        jenis: `gagal_${unit.jenis}`,
        pesan: String(err).slice(0, 300)
      });
    }
  }

  state.cursor = nextCursor;
  state.selesai = done;
  await env.STATE.put(STATE_KEY, JSON.stringify(state));

  const { repo } = createRepo(env);
  await repo.appendPatrolRun({
    run_id: runId,
    mulai: at,
    selesai: new Date().toISOString(),
    jenis: `patrol_batch_${batch.length}`,
    status: temuan.length ? 'selesai_dengan_temuan' : 'sukses',
    jumlah_unit: batch.length,
    jumlah_temuan: temuan.length
  });
  if (temuan.length) await repo.appendPatrolTemuan(temuan);

  let evaluated: number | undefined;
  let snapshot: PatrolTickResult['snapshot'];
  if (done && !state.ringkasan_terkirim) {
    const fresh = await loadDatabase(env, true);
    const blackboxByItem: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(state.blackbox)) {
      if (v === false) blackboxByItem[k] = false;
    }
    const results = evaluateAllItems({
      db: fresh,
      referenceDate: new Date(),
      ambangKeyakinanAi: Number(fresh.config.ambang_keyakinan_ai || '0.7'),
      blackboxByItem,
      linkStatusByItem: state.link_status
    });
    await repo.saveStatusItems(results);
    evaluated = results.length;

    const sum = summarizeStatuses(results);
    const text = [
      `Patroli PPID selesai ${new Date().toISOString()}`,
      `Total item: ${results.length}`,
      ...Object.entries(sum).map(([k, v]) => `${k}: ${v}`),
      '',
      'Daftar yang belum lengkap:'
    ].join('\n');
    const daftar = results
      .filter((r) => r.status !== 'LENGKAP')
      .slice(0, 50)
      .map((r) => `- ${r.item_id} [${r.status}] ${r.alasan}`)
      .join('\n');
    await sendSystemEmail(
      env,
      fresh.config.email_peringatan || '',
      '[PPID] Ringkasan patroli harian',
      `${text}\n${daftar}`
    );

    snapshot = await publishSnapshot(env, { force: false });
    state.ringkasan_terkirim = true;
    await env.STATE.put(STATE_KEY, JSON.stringify(state));
    await env.STATE.put('patrol:last_run', new Date().toISOString());
  }

  invalidateDatabase(env);
  return {
    batch: batch.length,
    done,
    created,
    temuan: temuan.length,
    evaluated,
    snapshot,
    message: done ? 'Antrean patroli harian selesai' : `Memproses ${nextCursor}/${state.queue.length}`
  };
}

export async function runHeartbeat(env: Env): Promise<{ ok: boolean; failures: number }> {
  if (!env.PUBLIC_BASE_URL) return { ok: true, failures: 0 };
  let ok = false;
  try {
    const resp = await fetch(`${env.PUBLIC_BASE_URL}/health`, { signal: AbortSignal.timeout(10000) });
    ok = resp.ok;
  } catch {
    ok = false;
  }
  const prev = Number((await env.STATE.get(HEALTH_FAIL_KEY)) || '0');
  const failures = ok ? 0 : prev + 1;
  await env.STATE.put(HEALTH_FAIL_KEY, String(failures));
  if (!ok && failures >= 3) {
    const db = await loadDatabase(env);
    const text = `Pangkalan Data tidak merespons /health selama ${failures} pemeriksaan berturut-turut. Terakhir: ${new Date().toISOString()}`;
    await sendSystemEmail(env, db.config.email_peringatan || '', '[PERINGATAN] Pangkalan Data PPID tidak merespons', text);
  }
  return { ok, failures };
}

export async function cleanupOldState(env: Env): Promise<void> {
  const last = Number((await env.STATE.get('patrol:last_run_ms')) || '0');
  if (last && Date.now() - last < DAY_MS) return;
  await env.STATE.put('patrol:last_run_ms', String(Date.now()));
}
