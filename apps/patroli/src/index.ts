import { Hono } from 'hono';
import {
  Aturan,
  HasilAi,
  Item,
  Kategori,
  linkIngatkan,
  Pengguna,
  Pic,
  slugify,
  StatusItemResult,
  validateWaE164
} from '@ppid/shared';
import { evaluateAllItems } from '@ppid/engine';
import { AppEnv, Env } from './env';
import { authRoutes, canWrite, isAdmin, readSession } from './auth';
import { createRepo, invalidateDatabase, loadDatabase } from './repo';
import {
  publishSnapshot,
  runHeartbeat,
  runPatrolTick,
  sendSystemEmail
} from './patrol';
import { createAiJob, getAiQueueStatus, resumeAiJobs, runAiTick } from './ai/queue';
import {
  aturanPage,
  dashboardPage,
  dokumenFormPage,
  itemDetailPage,
  itemFormPage,
  itemsPage,
  kategoriPage,
  layout,
  logPage,
  monevExportPage,
  pengalihanPage,
  penggunaPage,
  picPage,
  reviewPage,
  UiUser
} from './ui';

const app = new Hono<AppEnv>();

app.route('/', authRoutes);

app.get('/health', async (c) => {
  const [snapVer, lastRun, fail] = await Promise.all([
    c.env.SNAPSHOT.get('snapshot:version'),
    c.env.STATE.get('patrol:last_run'),
    c.env.STATE.get('health:public_fail')
  ]);
  return c.json({
    ok: true,
    service: 'patroli',
    snapshot_version: Number(snapVer || '0'),
    last_patrol_at: lastRun || null,
    public_health_failures: Number(fail || '0')
  });
});

// Semua rute setelah ini wajib login (kecuali yang didaftarkan sebelum middleware).
app.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/auth/') || path === '/health') return next();
  const user = await readSession(c.env, c.req.header('cookie'));
  if (!user) {
    if (path.startsWith('/api/')) return c.json({ ok: false, error: 'Belum login' }, 401);
    return c.redirect('/auth/login', 302);
  }
  c.set('user', user);
  await next();
});

function flash(c: { req: { query: (k: string) => string | undefined } }): { ok?: string; err?: string } {
  return {
    ok: c.req.query('ok') || undefined,
    err: c.req.query('err') || undefined
  };
}

function user(c: { get: (k: 'user') => UiUser }): UiUser {
  return c.get('user');
}

function redirectWith(c: { redirect: (u: string, s: 302 | 303) => Response }, key: 'ok' | 'err', msg: string, to = '/'): Response {
  return c.redirect(`${to}?${key}=${encodeURIComponent(msg)}`, 303);
}

function scopedDatabase(
  db: Awaited<ReturnType<typeof loadDatabase>>,
  user: UiUser
): Awaited<ReturnType<typeof loadDatabase>> {
  if (user.role !== 'pic') return db;
  const picIds = new Set(
    db.pic
      .filter((p) => p.email_google.toLowerCase().trim() === user.email.toLowerCase().trim())
      .map((p) => p.pic_id)
  );
  const items = db.items.filter((i) => i.pic_id && picIds.has(i.pic_id));
  const itemIds = new Set(items.map((i) => i.item_id));
  const dokumen = db.dokumen.filter((d) => itemIds.has(d.item_id));
  const docIds = new Set(dokumen.map((d) => d.dokumen_id));
  return {
    ...db,
    items,
    dokumen,
    hasilAi: db.hasilAi.filter((a) => docIds.has(a.dokumen_id))
  };
}

async function loadResults(
  env: Env,
  user: UiUser
): Promise<{ results: StatusItemResult[]; db: Awaited<ReturnType<typeof loadDatabase>> }> {
  const db = scopedDatabase(await loadDatabase(env), user);
  const results = evaluateAllItems({
    db,
    referenceDate: new Date(),
    ambangKeyakinanAi: Number(db.config.ambang_keyakinan_ai || '0.7')
  });
  return { results, db };
}

function statusMap(results: StatusItemResult[]): Record<string, StatusItemResult> {
  return Object.fromEntries(results.map((r) => [r.item_id, r]));
}

// ---------- Halaman ----------

app.get('/', async (c) => {
  const { results, db } = await loadResults(c.env, user(c));
  const [lastRun, snapVer, ai, runs] = await Promise.all([
    c.env.STATE.get('patrol:last_run'),
    c.env.SNAPSHOT.get('snapshot:version'),
    getAiQueueStatus(c.env).catch(() => ({ jobs: [], antre: 0, ditunda: 0, hari_ini: 0, batas_harian: 400 })),
    (async () => {
      try {
        const { repo } = createRepo(c.env);
        return await repo.readLog('patrol_run');
      } catch {
        return [];
      }
    })()
  ]);
  return c.html(
    layout(
      'Dashboard',
      user(c),
      dashboardPage({
        results,
        lastRun,
        snapshotVersion: Number(snapVer || '0'),
        warnings: db.warnings || [],
        ai: { antre: ai.antre, ditunda: ai.ditunda, hari_ini: ai.hari_ini, batas_harian: ai.batas_harian },
        kategori: db.kategori,
        canWrite: canWrite(user(c).role),
        recentRuns: runs
      }),
      flash(c)
    )
  );
});

app.get('/items', async (c) => {
  const { results, db } = await loadResults(c.env, user(c));
  return c.html(
    layout(
      'Item',
      user(c),
      itemsPage({
        items: db.items,
        kategori: db.kategori,
        results: statusMap(results),
        pic: db.pic,
        q: c.req.query('q') || '',
        status: c.req.query('status') || '',
        canWrite: canWrite(user(c).role)
      }),
      flash(c)
    )
  );
});

app.get('/items/baru', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const db = await loadDatabase(c.env);
  return c.html(layout('Item Baru', user(c), itemFormPage({ kategori: db.kategori, unit: db.unit, pic: db.pic }), flash(c)));
});

app.get('/items/:id/edit', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const db = await loadDatabase(c.env);
  const item = db.items.find((i) => i.item_id === c.req.param('id'));
  if (!item) return c.notFound();
  return c.html(
    layout(`Ubah ${item.item_id}`, user(c), itemFormPage({ item, kategori: db.kategori, unit: db.unit, pic: db.pic }), flash(c))
  );
});

app.get('/items/:id', async (c) => {
  const { results, db } = await loadResults(c.env, user(c));
  const item = db.items.find((i) => i.item_id === c.req.param('id'));
  if (!item) return c.notFound();
  const docs = db.dokumen.filter((d) => d.item_id === item.item_id);
  const docIds = new Set(docs.map((d) => d.dokumen_id));
  return c.html(
    layout(
      item.jenis_informasi,
      user(c),
      itemDetailPage({
        item,
        kategori: db.kategori.find((k) => k.id === item.kategori_id),
        pic: db.pic.find((p) => p.pic_id === item.pic_id),
        docs,
        hasilAi: db.hasilAi.filter((a) => docIds.has(a.dokumen_id)),
        status: results.find((r) => r.item_id === item.item_id),
        canWrite: canWrite(user(c).role)
      }),
      flash(c)
    )
  );
});

app.get('/dokumen/:id/edit', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const db = await loadDatabase(c.env);
  const doc = db.dokumen.find((d) => d.dokumen_id === c.req.param('id'));
  if (!doc) return c.notFound();
  const item = db.items.find((i) => i.item_id === doc.item_id);
  if (!item) return c.notFound();
  return c.html(layout('Ubah Dokumen', user(c), dokumenFormPage(doc, item), flash(c)));
});

app.get('/pic', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const db = await loadDatabase(c.env);
  return c.html(layout('PIC', user(c), picPage(db.pic, db.unit), flash(c)));
});

app.get('/kategori', async (c) => {
  const db = await loadDatabase(c.env);
  return c.html(layout('Kategori', user(c), kategoriPage(db.kategori), flash(c)));
});

app.get('/aturan', async (c) => {
  const db = await loadDatabase(c.env);
  return c.html(layout('Aturan', user(c), aturanPage(db.aturan), flash(c)));
});

app.get('/pengguna', async (c) => {
  if (!isAdmin(user(c).role)) return c.text('Forbidden', 403);
  const db = await loadDatabase(c.env);
  return c.html(layout('Pengguna', user(c), penggunaPage(db.pengguna), flash(c)));
});

app.get('/pengalihan', async (c) => {
  const db = await loadDatabase(c.env);
  return c.html(layout('Pengalihan', user(c), pengalihanPage(db.pengalihan), flash(c)));
});

app.get('/review', async (c) => {
  const { results, db } = await loadResults(c.env, user(c));
  return c.html(layout('Review', user(c), reviewPage(db.items, results), flash(c)));
});

app.get('/log', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const { repo } = createRepo(c.env);
  const [audit, runs, temuan] = await Promise.all([
    repo.readLog('audit_log').catch(() => []),
    repo.readLog('patrol_run').catch(() => []),
    repo.readLog('patrol_temuan').catch(() => [])
  ]);
  return c.html(layout('Log', user(c), logPage({ audit, runs, temuan }), flash(c)));
});

app.get('/ekspor/monev', async (c) => {
  const { results, db } = await loadResults(c.env, user(c));
  return c.html(monevExportPage(db.items, results, db.pic));
});

app.get('/ekspor/monev.csv', async (c) => {
  const { results, db } = await loadResults(c.env, user(c));
  const map = new Map(results.map((r) => [r.item_id, r]));
  const picMap = new Map(db.pic.map((p) => [p.pic_id, p.nama]));
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['item_id', 'jenis_informasi', 'kategori_id', 'pic', 'status', 'periode_terdeteksi', 'periode_wajib', 'alasan'].map(esc).join(','),
    ...db.items.map((i) =>
      [i.item_id, i.jenis_informasi, i.kategori_id, picMap.get(i.pic_id || '') || '', map.get(i.item_id)?.status || 'BELUM_ADA', map.get(i.item_id)?.periode_terdeteksi || '', map.get(i.item_id)?.periode_wajib || '', map.get(i.item_id)?.alasan || '']
        .map(esc)
        .join(',')
    )
  ];
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="form-monev-ppid.csv"');
  return c.body(`\uFEFF${lines.join('\r\n')}`);
});

// ---------- Aksi tulis ----------

function str(body: Record<string, string | File>, key: string): string {
  const v = body[key];
  return typeof v === 'string' ? v.trim() : '';
}
function bool(body: Record<string, string | File>, key: string): boolean {
  const v = body[key];
  return v === 'TRUE' || v === 'on' || v === '1';
}
function optNum(body: Record<string, string | File>, key: string): number | undefined {
  const v = str(body, key);
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

app.post('/api/items', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const itemId = str(body, 'item_id').toUpperCase();
  if (!itemId) return redirectWith(c, 'err', 'ID item wajib diisi', '/items');
  const jenis = str(body, 'jenis_informasi');
  const db = await loadDatabase(c.env);
  const picId = str(body, 'pic_id');
  const pic = db.pic.find((p) => p.pic_id === picId);
  const item: Item = {
    item_id: itemId,
    kategori_id: str(body, 'kategori_id'),
    slug: str(body, 'slug') || slugify(jenis),
    jenis_informasi: jenis,
    unit_id: str(body, 'unit_id'),
    pic_id: picId || undefined,
    pic_nama: pic?.nama,
    dokumen_wajib: str(body, 'dokumen_wajib'),
    tipe_cek: (str(body, 'tipe_cek') || 'statis') as Item['tipe_cek'],
    frekuensi: (str(body, 'frekuensi') || 'tahunan') as Item['frekuensi'],
    aturan_id: str(body, 'aturan_id') || 'statis_12bln',
    drive_folder_id: str(body, 'drive_folder_id'),
    urutan: optNum(body, 'urutan') ?? 0,
    tampil_publik: bool(body, 'tampil_publik'),
    folder_terbatas: bool(body, 'folder_terbatas'),
    auto_terbit: bool(body, 'auto_terbit'),
    dari_form_monev: bool(body, 'dari_form_monev'),
    aktif: bool(body, 'aktif'),
    link_wajib: str(body, 'link_wajib') || undefined
  };
  const { repo } = createRepo(c.env);
  await repo.upsertItem(item);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'buat', tab: 'item', kunci: item.item_id, sebelum: '', sesudah: JSON.stringify(item) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `Item ${item.item_id} disimpan`, `/items/${item.item_id}`);
});

app.post('/api/items/:id', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const id = c.req.param('id');
  const db = await loadDatabase(c.env);
  const before = db.items.find((i) => i.item_id === id);
  if (!before) return c.notFound();
  const picId = str(body, 'pic_id');
  const pic = db.pic.find((p) => p.pic_id === picId);
  const item: Item = {
    ...before,
    kategori_id: str(body, 'kategori_id') || before.kategori_id,
    slug: str(body, 'slug') || before.slug,
    jenis_informasi: str(body, 'jenis_informasi') || before.jenis_informasi,
    unit_id: str(body, 'unit_id'),
    pic_id: picId || undefined,
    pic_nama: pic?.nama,
    dokumen_wajib: str(body, 'dokumen_wajib'),
    tipe_cek: (str(body, 'tipe_cek') || before.tipe_cek) as Item['tipe_cek'],
    frekuensi: (str(body, 'frekuensi') || before.frekuensi) as Item['frekuensi'],
    aturan_id: str(body, 'aturan_id') || before.aturan_id,
    drive_folder_id: str(body, 'drive_folder_id'),
    urutan: optNum(body, 'urutan') ?? before.urutan,
    tampil_publik: bool(body, 'tampil_publik'),
    folder_terbatas: bool(body, 'folder_terbatas'),
    auto_terbit: bool(body, 'auto_terbit'),
    dari_form_monev: bool(body, 'dari_form_monev'),
    aktif: bool(body, 'aktif'),
    link_wajib: str(body, 'link_wajib') || undefined
  };
  const { repo } = createRepo(c.env);
  await repo.upsertItem(item);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'ubah', tab: 'item', kunci: id, sebelum: JSON.stringify(before), sesudah: JSON.stringify(item) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `Item ${id} diperbarui`, `/items/${id}`);
});

app.post('/api/pic', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const wa = validateWaE164(str(body, 'wa_e164'));
  if (!wa.valid) return redirectWith(c, 'err', wa.error || 'Nomor WhatsApp tidak valid', '/pic');
  const pic: Pic = {
    pic_id: str(body, 'pic_id').toUpperCase(),
    nama: str(body, 'nama'),
    unit_id: str(body, 'unit_id'),
    wa_e164: wa.normalized,
    email_google: str(body, 'email_google'),
    aktif: bool(body, 'aktif')
  };
  if (!pic.pic_id || !pic.nama) return redirectWith(c, 'err', 'ID dan nama PIC wajib', '/pic');
  const { repo } = createRepo(c.env);
  await repo.upsertPic(pic);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'simpan', tab: 'pic', kunci: pic.pic_id, sebelum: '', sesudah: JSON.stringify(pic) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `PIC ${pic.nama} disimpan`, '/pic');
});

app.post('/api/kategori', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const kategori: Kategori = {
    id: str(body, 'id'),
    slug: str(body, 'slug') || slugify(str(body, 'nama')),
    nama: str(body, 'nama'),
    urutan: optNum(body, 'urutan') ?? 0,
    tampil: bool(body, 'tampil')
  };
  if (!kategori.id || !kategori.nama) return redirectWith(c, 'err', 'ID dan nama kategori wajib', '/kategori');
  const { repo } = createRepo(c.env);
  await repo.upsertKategori(kategori);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'simpan', tab: 'kategori', kunci: kategori.id, sebelum: '', sesudah: JSON.stringify(kategori) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `Kategori ${kategori.nama} disimpan`, '/kategori');
});

app.post('/api/aturan', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const aturan: Aturan = {
    aturan_id: str(body, 'aturan_id'),
    jenis_periode: (str(body, 'jenis_periode') || 'tahunan') as Aturan['jenis_periode'],
    tenggat_bulan: optNum(body, 'tenggat_bulan'),
    tenggat_hari: optNum(body, 'tenggat_hari'),
    grace_hari: optNum(body, 'grace_hari') ?? 0,
    tahun_wajib_offset: optNum(body, 'tahun_wajib_offset'),
    batas_hari: optNum(body, 'batas_hari'),
    keterangan: str(body, 'keterangan')
  };
  if (!aturan.aturan_id) return redirectWith(c, 'err', 'ID aturan wajib', '/aturan');
  const { repo } = createRepo(c.env);
  await repo.upsertAturan(aturan);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'simpan', tab: 'aturan', kunci: aturan.aturan_id, sebelum: '', sesudah: JSON.stringify(aturan) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `Aturan ${aturan.aturan_id} disimpan`, '/aturan');
});

app.post('/api/pengguna', async (c) => {
  if (!isAdmin(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const pengguna: Pengguna = {
    email: str(body, 'email').toLowerCase(),
    peran: (str(body, 'peran') || 'viewer') as Pengguna['peran'],
    aktif: bool(body, 'aktif')
  };
  if (!pengguna.email) return redirectWith(c, 'err', 'Email wajib', '/pengguna');
  const { repo } = createRepo(c.env);
  await repo.upsertPengguna(pengguna);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'simpan', tab: 'pengguna', kunci: pengguna.email, sebelum: '', sesudah: JSON.stringify(pengguna) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `Pengguna ${pengguna.email} disimpan`, '/pengguna');
});

app.post('/api/pengalihan', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const row = { slug_lama: str(body, 'slug_lama'), slug_baru: str(body, 'slug_baru') };
  if (!row.slug_lama || !row.slug_baru) return redirectWith(c, 'err', 'Slug lama dan baru wajib', '/pengalihan');
  const { repo } = createRepo(c.env);
  await repo.upsertPengalihan(row);
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: 'simpan', tab: 'pengalihan', kunci: row.slug_lama, sebelum: '', sesudah: JSON.stringify(row) });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', 'Pengalihan disimpan', '/pengalihan');
});

app.post('/api/dokumen/:id/status', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const status = str(body, 'status') as 'draf' | 'terbit' | 'ditarik';
  const id = c.req.param('id');
  if (!['draf', 'terbit', 'ditarik'].includes(status)) return c.text('Status tidak valid', 400);
  const { repo } = createRepo(c.env);
  await repo.setDokumenStatus(id, status, user(c).email, new Date().toISOString());
  await repo.appendAuditLog({ waktu: new Date().toISOString(), pengguna: user(c).email, aksi: status, tab: 'dokumen', kunci: id, sebelum: '', sesudah: status });
  invalidateDatabase(c.env);
  let target = '/items';
  try {
    const ref = c.req.header('referer');
    if (ref) target = new URL(ref).pathname;
  } catch {
    /* pakai default */
  }
  return redirectWith(c, 'ok', `Dokumen ${id} -> ${status}`, target);
});

app.post('/api/dokumen/:id/meta', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const id = c.req.param('id');
  const judul = str(body, 'judul');
  if (!judul) return redirectWith(c, 'err', 'Judul dokumen wajib diisi', `/dokumen/${encodeURIComponent(id)}/edit`);
  const tahun = optNum(body, 'tahun');
  if (tahun !== undefined && (tahun < 2000 || tahun > 2100)) {
    return redirectWith(c, 'err', 'Tahun tidak wajar', `/dokumen/${encodeURIComponent(id)}/edit`);
  }
  const periodeMulai = str(body, 'periode_mulai');
  const periodeAkhir = str(body, 'periode_akhir');
  if (periodeMulai && periodeAkhir && periodeAkhir < periodeMulai) {
    return redirectWith(c, 'err', 'Periode akhir lebih awal dari periode mulai', `/dokumen/${encodeURIComponent(id)}/edit`);
  }
  const db = await loadDatabase(c.env);
  const before = db.dokumen.find((d) => d.dokumen_id === id);
  if (!before) return c.notFound();
  const { repo } = createRepo(c.env);
  await repo.updateDokumenMetadata(id, {
    judul,
    tahun: tahun ?? null,
    periode_mulai: periodeMulai,
    periode_akhir: periodeAkhir
  });
  await repo.appendAuditLog({
    waktu: new Date().toISOString(),
    pengguna: user(c).email,
    aksi: 'ubah_dokumen',
    tab: 'dokumen',
    kunci: id,
    sebelum: JSON.stringify({ judul: before.judul, tahun: before.tahun }),
    sesudah: JSON.stringify({ judul, tahun: tahun ?? null })
  });
  invalidateDatabase(c.env);
  return redirectWith(c, 'ok', `Dokumen ${id} diperbarui`, `/items/${encodeURIComponent(before.item_id)}`);
});

app.get('/ingatkan/:item_id', async (c) => {
  const db = scopedDatabase(await loadDatabase(c.env), user(c));
  const item = db.items.find((i) => i.item_id === c.req.param('item_id'));
  if (!item) return c.notFound();
  const pic = db.pic.find((p) => p.pic_id === item.pic_id);
  if (!pic) return c.text('PIC belum ditetapkan untuk item ini', 400);
  const results = evaluateAllItems({ db, referenceDate: new Date() });
  const status = results.find((r) => r.item_id === item.item_id)?.status || 'BELUM_ADA';
  let url: string;
  try {
    url = linkIngatkan(item, pic, status);
  } catch (err) {
    return c.text(String(err), 400);
  }
  const { repo } = createRepo(c.env);
  await repo.appendReminderLog({
    waktu: new Date().toISOString(),
    item_id: item.item_id,
    pic_id: pic.pic_id,
    dibuat_oleh: user(c).email,
    pesan: url
  });
  return c.redirect(url, 302);
});

// ---------- API patroli / AI ----------

app.get('/api/summary', async (c) => {
  const { results } = await loadResults(c.env, user(c));
  return c.json({ ok: true, total: results.length, results });
});

app.post('/api/publish', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const res = await publishSnapshot(c.env, { force: true });
  return redirectWith(c, 'ok', `Snapshot v${res.version} terbit (${res.itemCount} item)`, '/');
});

app.post('/api/patrol/run', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const res = await runPatrolTick(c.env, { manual: true });
  return redirectWith(c, 'ok', res.message, '/');
});

app.post('/api/ai/start', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const scopeId = str(body, 'scope_id');
  const jenis = (str(body, 'scope') || 'kategori') as 'kategori' | 'item' | 'dokumen';
  if (!scopeId) return redirectWith(c, 'err', 'Cakupan AI wajib dipilih', '/');
  const mode = (str(body, 'mode') || 'baru') as 'baru' | 'ulang_ragu' | 'semua' | 'paksa';
  const res = await createAiJob(c.env, { scope: { jenis, id: scopeId }, mode, actor: user(c).email });
  const target = jenis === 'item' ? `/items/${encodeURIComponent(scopeId)}` : '/';
  return redirectWith(c, 'ok', `Job ${res.job_id}: ${res.total_dokumen} dokumen diantrekan (diproses cron)`, target);
});

app.post('/api/ai/koreksi', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const body = await c.req.parseBody();
  const dokumenId = str(body, 'dokumen_id');
  const versiHash = str(body, 'versi_hash');
  const aksi = str(body, 'aksi') === 'terima' ? 'terima' : 'koreksi';
  const tahun = optNum(body, 'koreksi_tahun');
  const db = await loadDatabase(c.env);
  const rows = db.hasilAi.filter(
    (a) => a.dokumen_id === dokumenId && (!versiHash || a.versi_hash === versiHash)
  );
  const base = rows[rows.length - 1];
  if (!base) return redirectWith(c, 'err', 'Hasil AI tidak ditemukan', '/review');
  const now = new Date().toISOString();
  const koreksi: HasilAi = {
    ...base,
    koreksi_tahun: tahun ?? base.tahun ?? null,
    dikoreksi_oleh: user(c).email,
    dikoreksi_pada: now
  };
  const { repo } = createRepo(c.env);
  await repo.saveHasilAi([koreksi]);
  await repo.appendAuditLog({
    waktu: now,
    pengguna: user(c).email,
    aksi: aksi === 'terima' ? 'terima_ai' : 'koreksi_ai',
    tab: 'hasil_ai',
    kunci: `${dokumenId}|${versiHash}`,
    sebelum: JSON.stringify({ tahun: base.tahun, keyakinan: base.keyakinan }),
    sesudah: JSON.stringify({ tahun: koreksi.koreksi_tahun, dikoreksi_oleh: user(c).email })
  });
  invalidateDatabase(c.env);
  const doc = db.dokumen.find((d) => d.dokumen_id === dokumenId);
  const target = doc ? `/items/${encodeURIComponent(doc.item_id)}` : '/review';
  return redirectWith(c, 'ok', aksi === 'terima' ? 'Hasil AI diterima' : 'Koreksi tahun disimpan', target);
});

app.get('/api/ai/status', async (c) => {
  return c.json({ ok: true, ...(await getAiQueueStatus(c.env)) });
});

app.post('/api/ai/resume', async (c) => {
  if (!canWrite(user(c).role)) return c.text('Forbidden', 403);
  const res = await resumeAiJobs(c.env);
  return redirectWith(c, 'ok', `${res.resumed} job dilanjutkan; ${res.antre} unit menunggu cron`, '/');
});

app.get('/api/health/run', async (c) => {
  const res = await runHeartbeat(c.env);
  return c.json({ ok: res.ok, failures: res.failures });
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    const run = async () => {
      try {
        if (event.cron === '* * * * *') {
          await runAiTick(env);
        } else if (event.cron === '*/15 * * * *') {
          await publishSnapshot(env);
        } else if (event.cron === '0 * * * *') {
          await runHeartbeat(env);
        } else {
          await runPatrolTick(env);
        }
      } catch (err) {
        await env.STATE.put('patrol:last_error', `${new Date().toISOString()} ${String(err)}`);
        const db = await loadDatabase(env).catch(() => null);
        await sendSystemEmail(
          env,
          db?.config.email_peringatan || '',
          '[PERINGATAN] Patroli PPID gagal',
          `Cron ${event.cron} gagal pada ${new Date().toISOString()}: ${String(err)}`
        );
      }
    };
    ctx.waitUntil(run());
  }
};
