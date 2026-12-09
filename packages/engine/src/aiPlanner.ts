import { AiConfig, AiUnit, Dokumen, HasilAi, Item } from '@ppid/shared';

export const DEFAULT_AI_CONFIG: AiConfig = {
  rpmSafe: 12,
  tpmSafe: 200000,
  rpdSafe: 400,
  chunkTokenMax: 12000,
  halamanSampul: 5,
  maksDokPerItem: 3,
  maksPermintaanPerDok: 5,
  ambangKeyakinan: 0.7
};

export interface ChunkPlan {
  status: 'ok' | 'perlu_review' | 'lewati';
  alasan?: string;
  requests: Array<{ tahap: AiUnit['tahap']; pages: number[]; estToken: number }>;
}

/**
 * Perencana chunking sesuai AI-SPEC §3.3:
 * - link -> lewati (0 permintaan)
 * - periode/statis/event -> sampul (hal 1..5 + hal terakhir jika > 10 hal)
 * - jumlah -> jendela 20 hal dengan overlap 1 hal, maks 5 jendela (>100 hal -> PERLU_REVIEW)
 */
export function planDocumentChunks(
  tipeCek: Item['tipe_cek'],
  totalPages: number,
  cfg: AiConfig = DEFAULT_AI_CONFIG
): ChunkPlan {
  if (tipeCek === 'link') {
    return { status: 'lewati', alasan: 'Tipe link tidak diperiksa AI', requests: [] };
  }
  if (totalPages <= 0) {
    return { status: 'lewati', alasan: 'Dokumen kosong', requests: [] };
  }

  if (tipeCek === 'jumlah') {
    const windowSize = 20;
    const step = 19; // overlap 1 halaman
    const requests: ChunkPlan['requests'] = [];
    let start = 1;
    let idx = 1;
    while (start <= totalPages) {
      if (idx > cfg.maksPermintaanPerDok) {
        return {
          status: 'perlu_review',
          alasan: `Dokumen terlalu panjang (${totalPages} halaman, melebihi 5 jendela)`,
          requests: []
        };
      }
      const end = Math.min(totalPages, start + windowSize - 1);
      const pages: number[] = [];
      for (let p = start; p <= end; p++) pages.push(p);
      requests.push({
        tahap: `jendela:${idx}`,
        pages,
        estToken: Math.min(cfg.chunkTokenMax, pages.length * 400)
      });
      if (end === totalPages) break;
      start += step;
      idx++;
    }
    return { status: 'ok', requests };
  }

  // periode / statis / event -> sampul
  const sampulEnd = Math.min(totalPages, cfg.halamanSampul);
  const pages: number[] = [];
  for (let p = 1; p <= sampulEnd; p++) pages.push(p);
  if (totalPages > 10 && pages[pages.length - 1] !== totalPages) {
    pages.push(totalPages);
  }
  return {
    status: 'ok',
    requests: [{ tahap: 'sampul', pages, estToken: Math.min(cfg.chunkTokenMax, pages.length * 450) }]
  };
}

/**
 * Pilih dokumen per item sesuai AI-SPEC §4 (hemat RPD):
 * maksimal `maksDokPerItem` terbaru, lewati cache kecuali mode='paksa'.
 */
export function selectDocumentsForAi(
  items: Item[],
  dokumen: Dokumen[],
  hasilAiMap: Record<string, HasilAi>,
  mode: 'baru' | 'ulang_ragu' | 'semua' | 'paksa',
  cfg: AiConfig = DEFAULT_AI_CONFIG
): Dokumen[] {
  const selected: Dokumen[] = [];
  for (const item of items) {
    if (!item.aktif || item.tipe_cek === 'link' || item.folder_terbatas) continue;
    const itemDocs = dokumen
      .filter((d) => d.item_id === item.item_id && d.akses_publik_ok)
      .sort((a, b) => String(b.drive_modified_at || '').localeCompare(String(a.drive_modified_at || '')))
      .slice(0, cfg.maksDokPerItem);

    for (const d of itemDocs) {
      const key = `${d.dokumen_id}|${d.versi_hash || ''}`;
      const cached = hasilAiMap[key];
      if (cached?.dikoreksi_oleh && mode !== 'paksa') continue;
      if (mode === 'baru' && cached) continue;
      if (mode === 'ulang_ragu' && cached && cached.keyakinan >= cfg.ambangKeyakinan) continue;
      if (mode === 'semua' && cached) continue;
      selected.push(d);
    }
  }
  return selected;
}

export interface RateLimiterState {
  ledger: Array<{ ts: number; tokens: number }>;
  rpd: Record<string, number>;
  cooldownUntil: number;
}

/**
 * Seleksi unit yang boleh diproses dalam satu tick (AI-SPEC §6.2)
 * tanpa melampaui 12 RPM, 200.000 TPM, dan 400 RPD.
 */
export function pickUnitsForTick(
  queue: AiUnit[],
  state: RateLimiterState,
  dayKey: string,
  nowMs: number,
  cfg: AiConfig = DEFAULT_AI_CONFIG
): { picked: AiUnit[]; quotaExceeded: boolean } {
  if (nowMs < state.cooldownUntil) {
    return { picked: [], quotaExceeded: false };
  }
  const activeLedger = state.ledger.filter((e) => e.ts > nowMs - 60000);
  let reqWin = activeLedger.length;
  let tokWin = activeLedger.reduce((acc, e) => acc + e.tokens, 0);
  let rpdUsed = state.rpd[dayKey] || 0;

  const picked: AiUnit[] = [];
  let quotaExceeded = false;

  for (const unit of queue) {
    if (unit.status !== 'antre') continue;
    if (reqWin + 1 > cfg.rpmSafe) break;
    if (tokWin + unit.est_token > cfg.tpmSafe) break;
    if (rpdUsed + 1 > cfg.rpdSafe) {
      quotaExceeded = true;
      break;
    }
    picked.push(unit);
    reqWin++;
    tokWin += unit.est_token;
    rpdUsed++;
  }
  return { picked, quotaExceeded };
}

export interface GuardResult {
  valid: boolean;
  ragu: boolean;
  alasan: string[];
  adjustedKeyakinan: number;
}

/**
 * Guard hasil AI oleh kode (AI-SPEC §7.2).
 */
export function guardAiResult(
  ai: Pick<HasilAi, 'tahun' | 'periode_mulai' | 'periode_akhir' | 'keyakinan' | 'bukti_kutipan'>,
  sourceText: string | null,
  filenameYear: number | null,
  currentYear: number,
  ambang = 0.7
): GuardResult {
  const alasan: string[] = [];
  let keyakinan = ai.keyakinan;

  if (ai.tahun !== null && ai.tahun !== undefined) {
    if (ai.tahun < 2000 || ai.tahun > currentYear + 1) {
      alasan.push(`Tahun di luar rentang wajar (${ai.tahun})`);
    }
  }

  if (ai.periode_mulai && ai.periode_akhir && ai.periode_akhir < ai.periode_mulai) {
    alasan.push('periode_akhir lebih awal dari periode_mulai');
  }

  if (sourceText !== null) {
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!ai.bukti_kutipan || !norm(sourceText).includes(norm(ai.bukti_kutipan))) {
      keyakinan = Math.min(keyakinan, 0.5);
      alasan.push('Kutipan bukti tidak ditemukan persis di teks');
    }
  }

  if (filenameYear && ai.tahun && filenameYear !== ai.tahun) {
    alasan.push(`Tahun nama file (${filenameYear}) berbeda dengan tahun AI (${ai.tahun})`);
  }

  if (keyakinan < ambang) {
    alasan.push(`Keyakinan (${keyakinan}) di bawah ambang (${ambang})`);
  }

  return {
    valid: alasan.length === 0,
    ragu: alasan.length > 0,
    alasan,
    adjustedKeyakinan: keyakinan
  };
}

export function mergeWindowCounts(windowResults: Array<{ jumlah?: number | null }>): number {
  return windowResults.reduce((sum, w) => sum + (w.jumlah || 0), 0);
}
