#!/usr/bin/env node
/**
 * Pemeriksaan sebelum deploy nyata.
 * Gagal (exit 1) bila wrangler.toml masih berisi placeholder atau URL contoh,
 * sehingga CI/CD tidak pernah men-deploy konfigurasi setengah jadi.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['apps/pangkalan/wrangler.toml', 'apps/patroli/wrangler.toml'];
const problems = [];

for (const file of files) {
  let text;
  try {
    text = readFileSync(resolve(root, file), 'utf8');
  } catch {
    problems.push(`${file}: tidak bisa dibaca`);
    continue;
  }
  if (/GANTI[_-]/i.test(text)) problems.push(`${file}: masih ada placeholder GANTI_`);
  const ids = [...text.matchAll(/^\s*id\s*=\s*"([^"]*)"/gm)].map((m) => m[1]);
  if (!ids.length) problems.push(`${file}: tidak ada id KV namespace`);
  for (const id of ids) {
    if (!/^[a-f0-9]{32}$/i.test(id)) problems.push(`${file}: id KV "${id}" tidak valid`);
  }
  const urls = [...text.matchAll(/^\s*(?:PUBLIC_BASE_URL|PATROLI_BASE_URL)\s*=\s*"([^"]*)"/gm)].map((m) => m[1]);
  if (!urls.length) problems.push(`${file}: URL Worker belum diisi`);
  for (const url of urls) {
    if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(url)) {
      problems.push(`${file}: URL "${url}" belum berupa URL workers.dev final`);
    }
  }
  if (file.includes('patroli') && !/crons\s*=/.test(text)) {
    problems.push(`${file}: cron trigger belum diatur`);
  }
}

if (process.env.CI) {
  for (const key of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
    if (!process.env[key]) problems.push(`CI: secret ${key} belum diisi di GitHub`);
  }
}

if (problems.length) {
  console.error('Preflight deploy gagal:');
  for (const p of problems) console.error(`- ${p}`);
  console.error('Lihat docs/SETUP.md §5–§6.');
  process.exit(1);
}

console.log('Preflight deploy lolos: KV id dan URL final, siap deploy.');
