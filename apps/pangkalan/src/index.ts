import { Hono } from 'hono';
import {
  escapeHtml,
  formatTanggal,
  PublicSnapshot,
  safeJsonForScript
} from '@ppid/shared';

export interface Env {
  SNAPSHOT: KVNamespace;
  STATE?: KVNamespace;
  PATROLI_BASE_URL?: string;
}

const app = new Hono<{ Bindings: Env }>();

async function loadSnapshot(kv: KVNamespace): Promise<PublicSnapshot | null> {
  try {
    const currentKey = await kv.get('snapshot:current');
    if (!currentKey) return null;
    const raw = await kv.get(currentKey);
    if (!raw) return null;
    return JSON.parse(raw) as PublicSnapshot;
  } catch {
    return null;
  }
}

function layout(
  title: string,
  snap: PublicSnapshot | null,
  body: string,
  description = 'Informasi publik resmi BBPOM di Mataram'
): string {
  const nav = (snap?.kategori || [])
    .map((k) => `<a href="/informasi/${escapeHtml(k.slug)}">${escapeHtml(k.nama)}</a>`)
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="description" content="${escapeHtml(description)}" />
  <title>${escapeHtml(title)} — Informasi Publik BBPOM di Mataram</title>
  <style>
    :root{color-scheme:light}
    body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;line-height:1.55}
    header{background:#0f172a;color:#fff;padding:16px 20px}
    .wrap{max-width:1040px;margin:0 auto;padding:0 16px}
    nav{display:flex;flex-wrap:wrap;gap:14px;margin-top:10px}
    nav a{color:#cbd5e1;text-decoration:none;font-size:14px;font-weight:600}
    nav a:hover,nav a:focus{color:#fff;text-decoration:underline}
    main{padding:24px 0 48px;min-height:55vh}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px;margin-bottom:16px}
    .badge{display:inline-block;background:#e0f2fe;color:#0369a1;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600}
    .search{width:100%;padding:11px 14px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;margin-bottom:16px}
    .doc{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #f1f5f9;flex-wrap:wrap}
    .btn{background:#0284c7;color:#fff;padding:7px 13px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:600;white-space:nowrap}
    footer{border-top:1px solid #e2e8f0;padding:16px 0;font-size:12px;color:#64748b}
    a{color:#0284c7}
    h1,h2,h3{line-height:1.25}
    @media(max-width:520px){header{padding:14px}.wrap{padding:0 12px}}
  </style>
</head>
<body>
  <header>
    <div class="wrap">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <a href="/" style="color:#fff;text-decoration:none;font-weight:800;font-size:18px">Pangkalan Data Informasi Publik — BBPOM di Mataram</a>
        <span class="badge">Terakhir diverifikasi: ${escapeHtml(formatTanggal(snap?.last_verified_at))}</span>
      </div>
      <nav>
        <a href="/">Beranda</a>
        ${nav}
        <a href="/tentang">Tentang</a>
      </nav>
    </div>
  </header>
  <main class="wrap">${body}</main>
  <footer><div class="wrap">PPID Pelaksana BBPOM di Mataram · Snapshot v${Number(snap?.version || 0)}</div></footer>
</body>
</html>`;
}

function notFound(snap: PublicSnapshot | null): string {
  return layout(
    'Tidak ditemukan',
    snap,
    `<div class="card"><h2>Halaman tidak ditemukan</h2><p>Informasi yang Anda cari mungkin sudah dipindahkan. Silakan kembali ke <a href="/">beranda</a>.</p></div>`
  );
}

app.get('/health', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  return c.json({
    ok: !!snap,
    service: 'pangkalan',
    snapshot_version: snap?.version || 0,
    generated_at: snap?.generated_at || null,
    last_verified_at: snap?.last_verified_at || null
  });
});

app.get('/robots.txt', (c) => {
  return c.text(`User-agent: *\nAllow: /\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`);
});

app.get('/sitemap.xml', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  const origin = new URL(c.req.url).origin;
  const urls = ['/', '/tentang', ...(snap?.kategori || []).map((k) => `/informasi/${k.slug}`)];
  for (const item of snap?.items || []) urls.push(`/informasi/${encodeURIComponent(item.kategori_slug)}/${encodeURIComponent(item.slug)}`);
  const body = urls.map((u) => `<url><loc>${escapeHtml(origin + u)}</loc></url>`).join('');
  c.header('Content-Type', 'application/xml; charset=utf-8');
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`);
});

app.get('/', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  if (!snap) {
    return c.html(
      layout(
        'Beranda',
        null,
        '<div class="card">Snapshot belum tersedia. Administrator perlu menjalankan sinkronisasi dari aplikasi Patroli.</div>'
      ),
      503
    );
  }

  const indexJson = safeJsonForScript(
    snap.items.map((i) => ({
      judul: i.jenis_informasi,
      kat: i.kategori_slug,
      slug: i.slug,
      docs: i.dokumen.length
    }))
  );

  const katCards = snap.kategori
    .map((k) => {
      const count = snap.items.filter((i) => i.kategori_slug === k.slug).length;
      return `<div class="card" style="margin:0">
        <h3 style="margin:0 0 6px"><a href="/informasi/${escapeHtml(k.slug)}" style="text-decoration:none">${escapeHtml(k.nama)}</a></h3>
        <p style="margin:0;color:#64748b;font-size:13px">${count} jenis informasi tersedia</p>
      </div>`;
    })
    .join('');

  const body = `
    <label for="q" style="font-weight:700">Cari informasi publik</label>
    <input class="search" id="q" type="search" placeholder="mis. Laporan Kinerja, DIPA, SKM…" oninput="filterIdx(this.value)" aria-controls="results" />
    <div id="results" style="display:none" class="card" role="status" aria-live="polite"></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">${katCards}</div>
    <script>
      const IDX = ${indexJson};
      function filterIdx(q){
        const box = document.getElementById('results');
        if(!q.trim()){ box.style.display='none'; return; }
        const ql = q.toLowerCase();
        const hits = IDX.filter(x => x.judul.toLowerCase().includes(ql)).slice(0, 15);
        box.style.display='block';
        if(!hits.length){ box.textContent = 'Tidak ditemukan informasi yang cocok.'; return; }
        box.replaceChildren(...hits.map(h => {
          const div = document.createElement('div');
          div.style.cssText = 'padding:6px 0;border-bottom:1px solid #f1f5f9';
          const a = document.createElement('a');
          a.href = '/informasi/' + encodeURIComponent(h.kat) + '/' + encodeURIComponent(h.slug);
          a.textContent = h.judul;
          div.append(a, ' (' + h.docs + ' dokumen)');
          return div;
        }));
      }
    </script>`;
  c.header('Cache-Control', 'public, max-age=60');
  return c.html(layout('Beranda', snap, body));
});

app.get('/informasi/:kategori', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  if (!snap) return c.text('Snapshot belum tersedia', 503);

  const katSlug = c.req.param('kategori');
  const kat = snap.kategori.find((k) => k.slug === katSlug);
  if (!kat) return c.html(notFound(snap), 404);

  const list = snap.items.filter((i) => i.kategori_slug === katSlug);
  const rows = list
    .map(
      (i) => `<div class="card">
        <h3 style="margin:0 0 4px"><a href="/informasi/${escapeHtml(katSlug)}/${escapeHtml(i.slug)}" style="text-decoration:none">${escapeHtml(i.jenis_informasi)}</a></h3>
        <p style="margin:0;color:#64748b;font-size:13px">${i.dokumen.length} dokumen terbit · Pembaruan: ${escapeHtml(formatTanggal(i.diperbarui_pada))}</p>
      </div>`
    )
    .join('');

  return c.html(
    layout(kat.nama, snap, `<h2>${escapeHtml(kat.nama)}</h2>${rows || '<div class="card">Belum ada item terbit.</div>'}`)
  );
});

app.get('/informasi/:kategori/:slug', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  if (!snap) return c.text('Snapshot belum tersedia', 503);

  const katSlug = c.req.param('kategori');
  const slug = c.req.param('slug');

  const redirect = snap.pengalihan.find((p) => p.slug_lama === slug);
  if (redirect) {
    return c.redirect(`/informasi/${encodeURIComponent(katSlug)}/${encodeURIComponent(redirect.slug_baru)}`, 301);
  }

  const item = snap.items.find((i) => i.kategori_slug === katSlug && i.slug === slug);
  if (!item) return c.html(notFound(snap), 404);

  const docsHtml = item.dokumen
    .map(
      (d) => `<div class="doc">
        <div>
          <strong>${escapeHtml(d.judul)}</strong>
          <div style="font-size:12px;color:#64748b">Tahun: ${escapeHtml(d.tahun || '-')} · Diperbarui: ${escapeHtml(formatTanggal(d.diperbarui_pada))}</div>
        </div>
        <a class="btn" href="/dokumen/${encodeURIComponent(d.dokumen_id)}" target="_blank" rel="noopener">Buka di Drive ↗</a>
      </div>`
    )
    .join('');

  const body = `
    <p style="font-size:13px"><a href="/informasi/${escapeHtml(katSlug)}">← Kembali ke kategori</a></p>
    <div class="card">
      <h1 style="margin-top:0">${escapeHtml(item.jenis_informasi)}</h1>
      <p style="color:#475569;font-size:14px">${escapeHtml(item.dokumen_wajib || 'Dokumen informasi publik resmi BBPOM di Mataram.')}</p>
      ${item.link_luar ? `<p><a href="${escapeHtml(item.link_luar)}" target="_blank" rel="noopener">Buka Tautan Sumber Resmi ↗</a></p>` : ''}
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0" />
      ${docsHtml || '<p style="color:#64748b">Belum ada dokumen terbit untuk informasi ini.</p>'}
    </div>`;

  return c.html(layout(item.jenis_informasi, snap, body, item.dokumen_wajib));
});

app.get('/dokumen/:id', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  if (!snap) return c.text('Snapshot belum tersedia', 503);
  const id = c.req.param('id');
  for (const item of snap.items) {
    const doc = item.dokumen.find((d) => d.dokumen_id === id);
    if (doc) {
      return c.redirect(`https://drive.google.com/file/d/${encodeURIComponent(doc.drive_file_id)}/view`, 302);
    }
  }
  return c.html(notFound(snap), 404);
});

app.get('/tentang', async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  return c.html(
    layout(
      'Tentang',
      snap,
      `<div class="card">
        <h2>Tentang Pangkalan Data PPID BBPOM di Mataram</h2>
        <p>Situs ini menyajikan informasi publik resmi Balai Besar POM di Mataram. Dokumen disimpan di Google Drive dan kelengkapannya dipantau otomatis oleh aplikasi Patroli PPID.</p>
        <p><strong>Versi Snapshot:</strong> v${Number(snap?.version || 0)}<br/>
        <strong>Dibuat:</strong> ${escapeHtml(formatTanggal(snap?.generated_at))}<br/>
        <strong>Terakhir diverifikasi:</strong> ${escapeHtml(formatTanggal(snap?.last_verified_at))}</p>
        <p class="muted" style="color:#64748b;font-size:13px">Situs publik hanya membaca snapshot, tidak memanggil Google Sheets atau Drive saat Anda membuka halaman.</p>
      </div>`
    )
  );
});

app.notFound(async (c) => {
  const snap = await loadSnapshot(c.env.SNAPSHOT);
  return c.html(notFound(snap), 404);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!env.PATROLI_BASE_URL) return;
    ctx.waitUntil(
      (async () => {
        try {
          const resp = await fetch(`${env.PATROLI_BASE_URL}/health`, { signal: AbortSignal.timeout(10000) });
          if (env.STATE) {
            const prev = Number((await env.STATE.get('health:patroli_fail')) || '0');
            await env.STATE.put('health:patroli_fail', resp.ok ? '0' : String(prev + 1));
          }
        } catch {
          if (env.STATE) {
            const prev = Number((await env.STATE.get('health:patroli_fail')) || '0');
            await env.STATE.put('health:patroli_fail', String(prev + 1));
          }
        }
      })()
    );
  }
};
