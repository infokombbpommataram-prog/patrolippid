# Implementasi Semua Fase — Patroli + Pangkalan Data PPID

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Menyelesaikan Fase 0–4: monorepo siap build, situs publik dari snapshot KV, admin/patroli dengan login Google, sinkron Drive, mesin status, antrean AI, black-box, ekspor, dan dokumentasi operasi.

**Architecture:** Dua Cloudflare Worker berbagi `packages/data` (Sheets/Drive) dan `packages/engine` (fungsi murni). Patroli menulis Sheet + snapshot KV; Pangkalan hanya membaca KV. Semua rahasia lewat env/secret.

**Tech Stack:** TypeScript, pnpm workspaces, Hono, zod, vitest, wrangler.

**Spec:** `docs/PLAN.md`, `docs/BRIEF.md`, `docs/Rancangan_Pemeriksaan_AI.md`

## Global Constraints

- Bahasa UI/data: Indonesia; ramah seluler; aksesibel.
- Publik tidak pernah memanggil Sheets/Drive saat request; hanya snapshot KV.
- Snapshot hanya allowlist; tanpa WA/email/status internal/hasil AI.
- Satu penulis per kolom (PLAN §5.2).
- AI hanya dari `scheduled`, manual per menu/item; batas 12 RPM/200k TPM/400 RPD.
- Jangan commit rahasia. Jangan klaim teruji terhadap layanan nyata tanpa bukti.

## Review Focus

1. Judul/kategori berisi HTML/`</script>` → harus di-escape, tidak merusak halaman.
2. Item `folder_terbatas`/`tampil_publik=false` → tidak pernah masuk snapshot.
3. File Drive tanpa akses publik/format tak didukung → `draf` + temuan, bukan `terbit`.
4. Cookie sesi dipalsukan/kedaluwarsa → ditolak; email di luar allowlist → 403.
5. Rate limiter AI pada jam palsu → tidak melewati 12 RPM/400 RPD.

---

### Task 1: Sinkron Drive murni + antrean patroli
**Files:** `packages/engine/src/sync.ts`, `patrol.ts`, tests.
**Produces:** `planDriveSync(item, existingDocs, files, opts): SyncPlan`; `buildPatrolQueue(items): PatrolUnit[]`; `takeBatch(queue, cursor, size)`; `evaluateAllItems`.

### Task 2: Repositori tulis (Sheets + InMemory)
**Files:** `packages/data/src/sheetsClient.ts`, `repository.ts`, tests.
**Produces:** `SheetsClient.updateByKey/appendObject/listFolders`; `PpidRepository.upsertItem/upsertPic/upsertKategori/upsertAturan/upsertPengguna/setConfig/appendDokumen/updateDokumenDetection/setDokumenStatus/saveHasilAi/appendPatrolRun`.

### Task 3: Sesi + login Google
**Files:** `apps/patroli/src/auth.ts`, `apps/patroli/src/session.ts`, tests.
**Produces:** `signSession/verifySession`, `authRoutes`, `requireRole`.

### Task 4: Sinkronisasi Drive + patroli berkursor
**Files:** `apps/patroli/src/patrol.ts`, `apps/patroli/src/index.ts`.
**Produces:** `runPatrolTick(env)` (folder/link/blackbox, cursor KV), `publishSnapshot(env)`.

### Task 5: AI (Gemini, antrean, guard)
**Files:** `apps/patroli/src/ai/gemini.ts`, `apps/patroli/src/ai/queue.ts`, tests for queue math.
**Produces:** `callGemini`, `enqueueAiJob`, `runAiTick(env)`.

### Task 6: Admin UI + API
**Files:** `apps/patroli/src/ui.ts`, `apps/patroli/src/index.ts`.
**Produces:** dashboard, item/detail, PIC, kategori, aturan, pengguna, pengalihan, review, log, ekspor.

### Task 7: Pangkalan publik hardening
**Files:** `apps/pangkalan/src/index.ts`, `packages/shared/src/utils.ts`.
**Produces:** `escapeHtml`, snapshot aman, sitemap/robots, health.

### Task 8: Skrip impor + docs + build
**Files:** `scripts/impor_sites.mjs`, `README.md`, `docs/SETUP.md`, `docs/DECISIONS.md`, package scripts, CI.
**Verifikasi:** `pnpm typecheck`, `pnpm test`, `pnpm build`.
