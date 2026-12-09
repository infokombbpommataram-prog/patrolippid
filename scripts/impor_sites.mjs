#!/usr/bin/env node
/**
 * scripts/impor_sites.mjs
 * Impor sekali jalan dari Google Site lama ke tab `dokumen` PPID-DB.
 *
 * Skrip ini TIDAK merayapi (crawl) Google Site dan TIDAK memanggil Google API.
 * Ia memetakan manifest hasil verifikasi manusia ke baris CSV `dokumen` yang
 * siap ditempel/diimpor ke Sheet. Semua dokumen masuk sebagai `draf` agar admin
 * meninjau sebelum diterbitkan.
 *
 * Pemakaian:
 *   node scripts/impor_sites.mjs --manifest data/sites_manifest.csv --out data/dokumen_impor.csv
 *   node scripts/impor_sites.mjs --manifest data/sites_manifest.example.csv
 *
 * Format manifest (header wajib):
 *   halaman_sites,slug_item,judul_dokumen,drive_file_id,tahun,url_sumber
 *
 * - `slug_item` boleh berupa slug item atau item_id (A01, AN05, ...).
 * - `drive_file_id` wajib; ambil ID dari URL Drive (.../file/d/<ID>/view).
 * - `tahun` boleh kosong bila tidak terbaca; admin mengoreksi di Sheet.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

function parseArgs(argv) {
  const out = {
    manifest: resolve(root, 'data/sites_manifest.csv'),
    seed: resolve(root, 'data/checklist_seed.csv'),
    out: '',
    status: 'draf'
  };
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Nilai untuk ${arg} tidak ada`);
      return value;
    };
    if (arg === '--manifest') out.manifest = resolve(process.cwd(), next());
    else if (arg === '--seed') out.seed = resolve(process.cwd(), next());
    else if (arg === '--out') out.out = resolve(process.cwd(), next());
    else if (arg === '--status') out.status = next();
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Argumen tidak dikenal: ${arg}`);
  }
  if (!['draf', 'terbit'].includes(out.status)) {
    throw new Error('--status hanya boleh draf atau terbit');
  }
  return out;
}

/** Parser CSV minimal yang mendukung tanda kutip ganda dan newline di dalam sel. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

export function toObjects(rows) {
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = (r[i] ?? '').trim();
    });
    return obj;
  });
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function driveIdFromUrl(value) {
  const match = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(value);
  return match ? match[1] : value.trim();
}

function stableId(slug, fileId) {
  let hash = 2166136261;
  for (const ch of `${slug}|${fileId}`) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `DOC-${(hash >>> 0).toString(36).toUpperCase()}`;
}

const DOKUMEN_HEADERS = [
  'dokumen_id',
  'item_id',
  'drive_file_id',
  'judul',
  'tahun',
  'periode_mulai',
  'periode_akhir',
  'status_publikasi',
  'drive_modified_at',
  'versi_hash',
  'akses_publik_ok',
  'terakhir_dicek',
  'terdeteksi_pada',
  'diterbitkan_oleh',
  'diterbitkan_pada',
  'ukuran_bytes',
  'mime_type'
];

export function buildRows(seedRows, manifestRows, opts) {
  const bySlug = new Map();
  const byId = new Map();
  for (const item of seedRows) {
    if (item.item_id) byId.set(item.item_id.toUpperCase(), item);
    if (item.slug) bySlug.set(item.slug.toLowerCase(), item);
  }

  const now = new Date().toISOString();
  const seenFiles = new Set();
  const rows = [];
  const warnings = [];

  manifestRows.forEach((m, index) => {
    const line = index + 2;
    const key = (m.slug_item || '').trim();
    const item = byId.get(key.toUpperCase()) || bySlug.get(key.toLowerCase());
    if (!item) {
      warnings.push(`baris ${line}: slug_item "${key}" tidak ada di checklist_seed.csv`);
      return;
    }
    const fileId = driveIdFromUrl(m.drive_file_id || m.url_sumber || '');
    if (!fileId) {
      warnings.push(`baris ${line}: drive_file_id kosong`);
      return;
    }
    if (seenFiles.has(fileId)) {
      warnings.push(`baris ${line}: file ${fileId} duplikat, dilewati`);
      return;
    }
    seenFiles.add(fileId);
    const tahun = /^\d{4}$/.test(m.tahun || '') ? Number(m.tahun) : '';
    rows.push({
      dokumen_id: stableId(item.slug || item.item_id, fileId),
      item_id: item.item_id,
      drive_file_id: fileId,
      judul: m.judul_dokumen || item.jenis_informasi || fileId,
      tahun,
      periode_mulai: m.periode_mulai || '',
      periode_akhir: m.periode_akhir || '',
      status_publikasi: opts.status,
      drive_modified_at: m.drive_modified_at || '',
      versi_hash: '',
      akses_publik_ok: 'FALSE',
      terakhir_dicek: now,
      terdeteksi_pada: now,
      diterbitkan_oleh: '',
      diterbitkan_pada: '',
      ukuran_bytes: '',
      mime_type: m.mime_type || 'application/pdf'
    });
  });

  return { rows, warnings };
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log('Lihat komentar di scripts/impor_sites.mjs untuk format manifest.');
    return;
  }

  let seed;
  let manifest;
  try {
    seed = toObjects(parseCsv(readFileSync(opts.seed, 'utf8')));
  } catch (err) {
    console.error(`Gagal membaca seed ${opts.seed}: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  try {
    manifest = toObjects(parseCsv(readFileSync(opts.manifest, 'utf8')));
  } catch (err) {
    console.error(`Gagal membaca manifest ${opts.manifest}: ${err.message}`);
    console.error('Salin data/sites_manifest.example.csv lalu isi hasil verifikasi Sites.');
    process.exitCode = 1;
    return;
  }

  const { rows, warnings } = buildRows(seed, manifest, opts);
  for (const warning of warnings) console.warn(`PERINGATAN: ${warning}`);
  if (!rows.length) {
    console.error('Tidak ada baris dokumen yang dapat dibuat. Periksa manifest.');
    process.exitCode = 1;
    return;
  }

  const csv = [DOKUMEN_HEADERS, ...rows.map((r) => DOKUMEN_HEADERS.map((h) => r[h]))]
    .map((line) => line.map(csvCell).join(','))
    .join('\r\n');

  if (opts.out) {
    writeFileSync(opts.out, `\uFEFF${csv}\r\n`, 'utf8');
    console.log(`${rows.length} baris dokumen ditulis ke ${opts.out}`);
  } else {
    console.log(csv);
    console.log(`\n${rows.length} baris siap. Tambahkan --out <file.csv> untuk menyimpan.`);
  }
  if (warnings.length) {
    console.log(`${warnings.length} peringatan dilewati; tinjau sebelum impor ke Sheet.`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
