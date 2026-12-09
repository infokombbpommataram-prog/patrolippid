import {
  Aturan,
  Dokumen,
  escapeHtml,
  formatTanggal,
  HasilAi,
  Item,
  Kategori,
  Pengguna,
  Pic,
  StatusItemResult,
  statusLabel,
  Unit
} from '@ppid/shared';

export interface UiUser {
  email: string;
  role: 'admin' | 'operator' | 'pic' | 'viewer';
  nama?: string;
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f1f5f9;color:#0f172a;line-height:1.5}
a{color:#0369a1}
header{background:#0f172a;color:#fff;padding:12px 18px}
header .wrap{display:flex;gap:18px;flex-wrap:wrap;align-items:center;justify-content:space-between}
header nav{display:flex;gap:12px;flex-wrap:wrap}
header nav a{color:#cbd5e1;text-decoration:none;font-size:14px;font-weight:600}
header nav a:hover{color:#fff}
main{max-width:1180px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:22px;margin:0 0 14px}
h2{font-size:18px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.stat{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px}
.stat b{display:block;font-size:26px}
table{width:100%;border-collapse:collapse;font-size:14px;background:#fff}
th,td{text-align:left;padding:8px;border-bottom:1px solid #e2e8f0;vertical-align:top}
th{background:#f8fafc;font-size:12px;text-transform:uppercase;letter-spacing:.03em;color:#475569}
tr:hover td{background:#f8fafc}
.badge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}
.LENGKAP{background:#dcfce7;color:#166534}.PERLU_UPDATE{background:#fef9c3;color:#854d0e}.BELUM_ADA{background:#fee2e2;color:#991b1b}.BERMASALAH{background:#fecaca;color:#7f1d1d}.PERLU_REVIEW{background:#e0e7ff;color:#3730a3}
input,select,textarea,button{font:inherit}
input[type=text],input[type=email],input[type=number],input[type=url],select,textarea{width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff}
label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}
button,.btn{background:#0369a1;color:#fff;border:none;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-block}
button.secondary,.btn.secondary{background:#e2e8f0;color:#0f172a}
button.danger,.btn.danger{background:#b91c1c}
form.inline{display:inline}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 14px}
.flash{background:#dcfce7;border:1px solid #86efac;padding:10px 14px;border-radius:10px;margin-bottom:14px}
.flash.err{background:#fee2e2;border-color:#fca5a5}
.muted{color:#64748b;font-size:13px}
.toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.toolbar form{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.right{text-align:right}
`;

export function layout(title: string, user: UiUser, body: string, flash?: { ok?: string; err?: string }): string {
  const writer = user.role === 'admin' || user.role === 'operator';
  const navDefs: Array<[string, string, boolean]> = [
    ['/', 'Dashboard', true],
    ['/items', 'Item', true],
    ['/pic', 'PIC', writer],
    ['/kategori', 'Kategori', true],
    ['/aturan', 'Aturan', true],
    ['/pengguna', 'Pengguna', user.role === 'admin'],
    ['/pengalihan', 'Pengalihan', true],
    ['/review', 'Review', true],
    ['/log', 'Log', writer],
    ['/ekspor/monev', 'Ekspor', true]
  ];
  const nav = navDefs
    .filter(([, , visible]) => visible)
    .map(([href, label]) => `<a href="${href}">${label}</a>`)
    .join('');
  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} — Patroli PPID BBPOM Mataram</title><style>${CSS}</style></head>
<body><header><div class="wrap">
  <strong>Patroli &amp; Admin PPID — BBPOM di Mataram</strong>
  <nav>${nav}<form class="inline" method="post" action="/auth/logout"><button class="secondary" type="submit">Keluar (${escapeHtml(user.email)})</button></form></nav>
</div></header><main>
${flash?.ok ? `<div class="flash">${escapeHtml(flash.ok)}</div>` : ''}
${flash?.err ? `<div class="flash err">${escapeHtml(flash.err)}</div>` : ''}
${body}</main></body></html>`;
}

function badge(status: string): string {
  const safe = escapeHtml(status);
  return `<span class="badge ${safe}">${escapeHtml(statusLabel(status))}</span>`;
}

export interface DashboardData {
  results: StatusItemResult[];
  lastRun: string | null;
  snapshotVersion: number;
  warnings: string[];
  ai: { antre: number; ditunda: number; hari_ini: number; batas_harian: number };
  kategori: Kategori[];
  canWrite: boolean;
  recentRuns: Record<string, string>[];
}

export function dashboardPage(d: DashboardData): string {
  const by = (s: string) => d.results.filter((r) => r.status === s).length;
  const cards = [
    ['LENGKAP', by('LENGKAP')],
    ['PERLU_UPDATE', by('PERLU_UPDATE')],
    ['BELUM_ADA', by('BELUM_ADA')],
    ['BERMASALAH', by('BERMASALAH')],
    ['PERLU_REVIEW', by('PERLU_REVIEW')]
  ]
    .map(([s, n]) => `<div class="stat"><span class="badge ${s}">${escapeHtml(statusLabel(String(s)))}</span><b>${n}</b></div>`)
    .join('');

  const runs = d.recentRuns
    .slice(-8)
    .reverse()
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.run_id || '-')}</td><td>${escapeHtml(r.jenis || '-')}</td><td>${escapeHtml(r.status || '-')}</td><td>${escapeHtml(r.jumlah_unit || '0')}</td><td>${escapeHtml(r.mulai || '-')}</td></tr>`
    )
    .join('');

  return `
<h1>Dashboard Patroli</h1>
<div class="grid">${cards}</div>
<div class="card" style="margin-top:16px">
  <div class="toolbar">
    ${d.canWrite ? `<form method="post" action="/api/publish"><button type="submit">Terbitkan Snapshot</button></form>
    <form method="post" action="/api/patrol/run"><button type="submit" class="secondary">Jalankan Satu Batch Patroli</button></form>
    <form method="post" action="/api/ai/start">
      <input type="hidden" name="scope" value="kategori" />
      <select name="scope_id" aria-label="Kategori untuk pemeriksaan AI" required>
        <option value="">Pilih kategori…</option>
        ${d.kategori.map((k) => `<option value="${escapeHtml(k.id)}">${escapeHtml(k.nama)}</option>`).join('')}
      </select>
      <select name="mode"><option value="baru">Dokumen baru</option><option value="ulang_ragu">Ulang yang ragu</option><option value="paksa">Paksa</option></select>
      <button type="submit" class="secondary">Antrekan AI</button>
    </form>
    ${d.ai.ditunda > 0 ? `<form method="post" action="/api/ai/resume"><button type="submit" class="secondary">Lanjutkan antrean AI (${d.ai.ditunda} job ditunda)</button></form>` : ''}` : ''}
  </div>
  <p class="muted">Snapshot v${d.snapshotVersion} · Patroli terakhir: ${escapeHtml(d.lastRun || 'belum pernah')} · Kuota AI hari ini: ${d.ai.hari_ini}/${d.ai.batas_harian} · Antrean AI: ${d.ai.antre}${d.ai.ditunda ? ` · Ditunda kuota: ${d.ai.ditunda}` : ''}</p>
  ${d.warnings.length ? `<div class="flash err"><strong>Baris Sheet ditolak:</strong><br>${d.warnings.map(escapeHtml).join('<br>')}</div>` : ''}
</div>
<div class="card"><h2>Riwayat patroli</h2>
<table><thead><tr><th>Run</th><th>Jenis</th><th>Status</th><th>Unit</th><th>Mulai</th></tr></thead><tbody>${runs || '<tr><td colspan="5" class="muted">Belum ada riwayat.</td></tr>'}</tbody></table>
</div>`;
}

export interface ItemsData {
  items: Item[];
  kategori: Kategori[];
  results: Record<string, StatusItemResult>;
  pic: Pic[];
  q: string;
  status: string;
  canWrite: boolean;
}

export function itemsPage(d: ItemsData): string {
  const katName = new Map(d.kategori.map((k) => [k.id, k.nama]));
  const picName = new Map(d.pic.map((p) => [p.pic_id, p.nama]));
  const rows = d.items
    .filter((i) => !d.q || `${i.item_id} ${i.jenis_informasi} ${i.slug}`.toLowerCase().includes(d.q.toLowerCase()))
    .filter((i) => !d.status || d.results[i.item_id]?.status === d.status)
    .sort((a, b) => a.item_id.localeCompare(b.item_id))
    .map((i) => {
      const r = d.results[i.item_id];
      return `<tr>
<td>${escapeHtml(i.item_id)}</td>
<td><a href="/items/${encodeURIComponent(i.item_id)}">${escapeHtml(i.jenis_informasi)}</a><div class="muted">/${escapeHtml(i.slug)}</div></td>
<td>${escapeHtml(katName.get(i.kategori_id) || i.kategori_id)}</td>
<td>${escapeHtml(i.pic_id ? picName.get(i.pic_id) || i.pic_id : '—')}</td>
<td>${badge(r?.status || 'BELUM_ADA')}</td>
<td class="right"><a class="btn secondary" href="/items/${encodeURIComponent(i.item_id)}/edit">Ubah</a></td>
</tr>`;
    })
    .join('');
  const katOptions = d.kategori.map((k) => `<option value="${escapeHtml(k.id)}">${escapeHtml(k.nama)}</option>`).join('');
  return `<h1>Item Informasi <span class="muted">(${d.items.length})</span></h1>
<div class="toolbar">
  <form method="get" action="/items">
    <input type="text" name="q" value="${escapeHtml(d.q)}" placeholder="Cari item…" />
    <select name="status">${['', 'LENGKAP', 'PERLU_UPDATE', 'BELUM_ADA', 'BERMASALAH', 'PERLU_REVIEW'].map((s) => `<option value="${s}" ${d.status === s ? 'selected' : ''}>${s || 'Semua status'}</option>`).join('')}</select>
    <button type="submit">Filter</button>
  </form>
  <a class="btn" href="/items/baru" ${d.canWrite ? '' : 'hidden'}>+ Item Baru</a>
</div>
<div class="card" style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Informasi</th><th>Kategori</th><th>PIC</th><th>Status</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="6" class="muted">Tidak ada item.</td></tr>'}</tbody></table></div>
<p class="muted">Kategori tersedia: ${escapeHtml(katOptions.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())}</p>`;
}

export interface ItemDetailData {
  item: Item;
  kategori?: Kategori;
  pic?: Pic;
  docs: Dokumen[];
  hasilAi: HasilAi[];
  status?: StatusItemResult;
  canWrite: boolean;
}

export function itemDetailPage(d: ItemDetailData): string {
  const docs = d.docs
    .sort((a, b) => (b.tahun || 0) - (a.tahun || 0))
    .map(
      (doc) => `<tr>
<td>${escapeHtml(doc.judul)}</td><td>${escapeHtml(doc.tahun ?? '—')}</td><td>${badge(doc.status_publikasi === 'terbit' ? 'LENGKAP' : 'PERLU_REVIEW')} <span class="muted">${escapeHtml(doc.status_publikasi)}</span></td>
<td>${escapeHtml(formatTanggal(doc.drive_modified_at || doc.terdeteksi_pada))}</td>
<td class="right">
${d.canWrite ? `<form class="inline" method="post" action="/api/dokumen/${encodeURIComponent(doc.dokumen_id)}/status"><input type="hidden" name="status" value="${doc.status_publikasi === 'terbit' ? 'ditarik' : 'terbit'}"><button class="${doc.status_publikasi === 'terbit' ? 'danger' : ''}" type="submit">${doc.status_publikasi === 'terbit' ? 'Tarik' : 'Terbitkan'}</button></form>
<a class="btn secondary" href="/dokumen/${encodeURIComponent(doc.dokumen_id)}/edit">Ubah</a>` : ''}
<a class="btn secondary" href="https://drive.google.com/file/d/${encodeURIComponent(doc.drive_file_id)}/view" target="_blank" rel="noopener">Buka</a></td>
</tr>`
    )
    .join('');

  const seenAi = new Set<string>();
  const ai = [...d.hasilAi]
    .reverse()
    .filter((a) => {
      const key = `${a.dokumen_id}|${a.versi_hash}`;
      if (seenAi.has(key)) return false;
      seenAi.add(key);
      return true;
    })
    .slice(0, 5)
    .map(
      (a) => `<tr>
<td>${escapeHtml(a.jenis_dokumen)}</td>
<td>${escapeHtml(a.koreksi_tahun ?? a.tahun ?? '—')}</td>
<td>${escapeHtml(a.keyakinan)}</td>
<td>${escapeHtml(a.sesuai_kategori ? 'sesuai' : 'tidak sesuai')}${a.dikoreksi_oleh ? `<div class="muted">dikoreksi ${escapeHtml(a.dikoreksi_oleh)}</div>` : ''}</td>
<td class="muted">${escapeHtml(a.bukti_kutipan).slice(0, 160)}</td>
<td>${d.canWrite ? `<form method="post" action="/api/ai/koreksi">
<input type="hidden" name="dokumen_id" value="${escapeHtml(a.dokumen_id)}" />
<input type="hidden" name="versi_hash" value="${escapeHtml(a.versi_hash)}" />
<input type="number" name="koreksi_tahun" min="2000" max="2100" value="${escapeHtml(a.koreksi_tahun ?? a.tahun ?? '')}" aria-label="Koreksi tahun" style="max-width:100px" />
<button type="submit" name="aksi" value="koreksi">Koreksi</button>
<button type="submit" name="aksi" value="terima" class="secondary">Terima</button>
</form>` : ''}</td>
</tr>`
    )
    .join('');

  return `<h1>${escapeHtml(d.item.item_id)} — ${escapeHtml(d.item.jenis_informasi)}</h1>
<div class="card">
  <p><strong>Kategori:</strong> ${escapeHtml(d.kategori?.nama || d.item.kategori_id)} · <strong>Unit:</strong> ${escapeHtml(d.item.unit_id || '—')} · <strong>PIC:</strong> ${escapeHtml(d.pic?.nama || 'belum ditetapkan')} · <strong>Folder:</strong> ${d.item.drive_folder_id ? `<a href="https://drive.google.com/drive/folders/${encodeURIComponent(d.item.drive_folder_id)}" target="_blank" rel="noopener">Drive</a>` : '—'}</p>
  <p><strong>Status:</strong> ${badge(d.status?.status || 'BELUM_ADA')} — ${escapeHtml(d.status?.alasan || 'Belum dievaluasi')}<br><span class="muted">Periode terdeteksi: ${escapeHtml(d.status?.periode_terdeteksi || '-')} · Periode wajib: ${escapeHtml(d.status?.periode_wajib || '-')}</span></p>
  <div class="toolbar">
    <a class="btn secondary" href="/items/${encodeURIComponent(d.item.item_id)}/edit">Ubah Item</a>
    ${d.canWrite ? `<form method="post" action="/api/ai/start">
      <input type="hidden" name="scope" value="item" />
      <input type="hidden" name="scope_id" value="${escapeHtml(d.item.item_id)}" />
      <input type="hidden" name="mode" value="baru" />
      <button type="submit" class="secondary">Periksa AI item ini</button>
    </form>` : ''}
    ${d.pic ? `<a class="btn" href="/ingatkan/${encodeURIComponent(d.item.item_id)}" target="_blank" rel="noopener">Ingatkan PIC via WhatsApp</a>` : '<span class="muted">Tetapkan PIC agar tombol pengingat aktif.</span>'}
  </div>
</div>
<div class="card"><h2>Dokumen</h2><div style="overflow-x:auto"><table><thead><tr><th>Judul</th><th>Tahun</th><th>Status</th><th>Diperbarui</th><th></th></tr></thead><tbody>${docs || '<tr><td colspan="5" class="muted">Belum ada dokumen.</td></tr>'}</tbody></table></div></div>
<div class="card"><h2>Hasil AI terakhir</h2><div style="overflow-x:auto"><table><thead><tr><th>Jenis</th><th>Tahun</th><th>Keyakinan</th><th>Sesuai</th><th>Bukti</th><th>Aksi</th></tr></thead><tbody>${ai || '<tr><td colspan="6" class="muted">Belum diperiksa AI.</td></tr>'}</tbody></table></div>
<p class="muted">Koreksi manual menang atas hasil AI. Pemeriksaan AI hanya diantrekan manual dan diproses oleh cron penjadwal.</p></div>`;
}

export function dokumenFormPage(doc: Dokumen, item: Item): string {
  return `<h1>Ubah Dokumen</h1>
<p class="muted">Item ${escapeHtml(item.item_id)} — ${escapeHtml(item.jenis_informasi)}</p>
<form method="post" action="/api/dokumen/${encodeURIComponent(doc.dokumen_id)}/meta" class="card">
  <label>Judul</label><input type="text" name="judul" required value="${escapeHtml(doc.judul)}" />
  <div class="row">
    <div><label>Tahun</label><input type="number" name="tahun" min="2000" max="2100" value="${escapeHtml(doc.tahun ?? '')}" /></div>
    <div><label>Periode mulai</label><input type="text" name="periode_mulai" placeholder="YYYY-MM-DD" value="${escapeHtml(doc.periode_mulai || '')}" /></div>
    <div><label>Periode akhir</label><input type="text" name="periode_akhir" placeholder="YYYY-MM-DD" value="${escapeHtml(doc.periode_akhir || '')}" /></div>
  </div>
  <p class="muted">Status publikasi: ${escapeHtml(doc.status_publikasi)} · File Drive: ${escapeHtml(doc.drive_file_id)}</p>
  <div class="toolbar" style="margin-top:16px"><button type="submit">Simpan Dokumen</button><a class="btn secondary" href="/items/${encodeURIComponent(item.item_id)}">Batal</a></div>
</form>`;
}

export interface ItemFormData {
  item?: Item;
  kategori: Kategori[];
  unit: Unit[];
  pic: Pic[];
}

export function itemFormPage(d: ItemFormData): string {
  const i = d.item;
  const isNew = !i;
  const opt = (value: string, label: string, selected: string) =>
    `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  const checks: Array<[keyof Item, string]> = [
    ['tampil_publik', 'Tampil di situs publik'],
    ['folder_terbatas', 'Folder terbatas (LHKPN/dikecualikan)'],
    ['auto_terbit', 'Auto-terbit dokumen baru'],
    ['dari_form_monev', 'Berasal dari Form Monev'],
    ['aktif', 'Aktif dipantau']
  ];
  return `<h1>${isNew ? 'Item Baru' : `Ubah ${escapeHtml(i!.item_id)}`}</h1>
<form method="post" action="${isNew ? '/api/items' : `/api/items/${encodeURIComponent(i!.item_id)}`}" class="card">
<div class="row">
  <div><label>ID Item</label><input type="text" name="item_id" required ${isNew ? '' : 'readonly'} value="${escapeHtml(i?.item_id || '')}" /></div>
  <div><label>Kategori</label><select name="kategori_id">${d.kategori.map((k) => opt(k.id, k.nama, i?.kategori_id || '')).join('')}</select></div>
  <div><label>Unit</label><select name="unit_id">${d.unit.map((u) => opt(u.id, u.nama, i?.unit_id || '')).join('')}</select></div>
  <div><label>PIC</label><select name="pic_id"><option value="">— belum ditetapkan —</option>${d.pic.map((p) => opt(p.pic_id, p.nama, i?.pic_id || '')).join('')}</select></div>
</div>
<label>Jenis Informasi</label><input type="text" name="jenis_informasi" required value="${escapeHtml(i?.jenis_informasi || '')}" />
<div class="row">
  <div><label>Slug</label><input type="text" name="slug" required value="${escapeHtml(i?.slug || '')}" /></div>
  <div><label>Tipe Cek</label><select name="tipe_cek">${['periode', 'statis', 'event', 'link', 'jumlah'].map((t) => opt(t, t, i?.tipe_cek || 'statis')).join('')}</select></div>
  <div><label>Frekuensi</label><select name="frekuensi">${['tahunan', 'semester', 'triwulan', 'bulanan', 'setiap_saat'].map((t) => opt(t, t, i?.frekuensi || 'tahunan')).join('')}</select></div>
  <div><label>Aturan</label><input type="text" name="aturan_id" value="${escapeHtml(i?.aturan_id || 'statis_12bln')}" /></div>
</div>
<label>Dokumen wajib</label><input type="text" name="dokumen_wajib" value="${escapeHtml(i?.dokumen_wajib || '')}" />
<div class="row">
  <div><label>Folder Drive ID</label><input type="text" name="drive_folder_id" value="${escapeHtml(i?.drive_folder_id || '')}" /></div>
  <div><label>Link wajib (tipe link)</label><input type="url" name="link_wajib" value="${escapeHtml(i?.link_wajib || '')}" /></div>
  <div><label>Urutan</label><input type="number" name="urutan" value="${escapeHtml(i?.urutan ?? 0)}" /></div>
</div>
${checks.map(([key, label]) => `<label style="font-weight:400"><input type="checkbox" name="${key}" value="TRUE" ${(isNew ? key !== 'folder_terbatas' : i?.[key]) ? 'checked' : ''}> ${label}</label>`).join('')}
<div class="toolbar" style="margin-top:16px"><button type="submit">Simpan</button><a class="btn secondary" href="/items">Batal</a></div>
</form>`;
}

export function picPage(pics: Pic[], units: Unit[]): string {
  const unitName = new Map(units.map((u) => [u.id, u.nama]));
  const rows = pics
    .map(
      (p) => `<tr><td>${escapeHtml(p.pic_id)}</td><td>${escapeHtml(p.nama)}</td><td>${escapeHtml(unitName.get(p.unit_id) || p.unit_id)}</td><td>${escapeHtml(p.wa_e164)}</td><td>${escapeHtml(p.email_google)}</td><td>${p.aktif ? 'Aktif' : 'Nonaktif'}</td><td class="right"><a class="btn secondary" href="/pic?edit=${encodeURIComponent(p.pic_id)}">Ubah</a></td></tr>`
    )
    .join('');
  return `<h1>PIC</h1>
<div class="card"><h2>Tambah / Ubah PIC</h2>
<form method="post" action="/api/pic">
<div class="row">
<div><label>ID PIC</label><input type="text" name="pic_id" required /></div>
<div><label>Nama</label><input type="text" name="nama" required /></div>
<div><label>Unit</label><select name="unit_id">${units.map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.nama)}</option>`).join('')}</select></div>
<div><label>WhatsApp (62…)</label><input type="text" name="wa_e164" placeholder="6281234567890" required /></div>
<div><label>Email Google</label><input type="email" name="email_google" required /></div>
<div><label>Aktif</label><select name="aktif"><option value="TRUE">Aktif</option><option value="FALSE">Nonaktif</option></select></div>
</div><div class="toolbar" style="margin-top:12px"><button type="submit">Simpan PIC</button></div>
</form></div>
<div class="card" style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Nama</th><th>Unit</th><th>WhatsApp</th><th>Email</th><th>Status</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">Belum ada PIC.</td></tr>'}</tbody></table></div>`;
}

export function kategoriPage(kategori: Kategori[]): string {
  const rows = kategori
    .map(
      (k) => `<tr><td>${escapeHtml(k.id)}</td><td>${escapeHtml(k.slug)}</td><td>${escapeHtml(k.nama)}</td><td>${escapeHtml(k.urutan)}</td><td>${k.tampil ? 'Tampil' : 'Disembunyikan'}</td></tr>`
    )
    .join('');
  return `<h1>Kategori</h1>
<div class="card"><form method="post" action="/api/kategori"><div class="row">
<div><label>ID</label><input type="text" name="id" required /></div>
<div><label>Slug</label><input type="text" name="slug" required /></div>
<div><label>Nama</label><input type="text" name="nama" required /></div>
<div><label>Urutan</label><input type="number" name="urutan" value="0" /></div>
<div><label>Tampil</label><select name="tampil"><option value="TRUE">Ya</option><option value="FALSE">Tidak</option></select></div>
</div><div class="toolbar" style="margin-top:12px"><button type="submit">Simpan Kategori</button></div></form></div>
<div class="card" style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Slug</th><th>Nama</th><th>Urutan</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">Belum ada kategori.</td></tr>'}</tbody></table></div>`;
}

export function aturanPage(aturan: Aturan[]): string {
  const rows = aturan
    .map(
      (a) => `<tr><td>${escapeHtml(a.aturan_id)}</td><td>${escapeHtml(a.jenis_periode)}</td><td>${escapeHtml(a.tenggat_bulan ?? '—')}/${escapeHtml(a.tenggat_hari ?? '—')}</td><td>${escapeHtml(a.grace_hari)}</td><td>${escapeHtml(a.tahun_wajib_offset ?? '—')}</td><td>${escapeHtml(a.batas_hari ?? '—')}</td><td>${escapeHtml(a.keterangan || '')}</td></tr>`
    )
    .join('');
  return `<h1>Aturan Periode</h1>
<div class="card"><form method="post" action="/api/aturan"><div class="row">
<div><label>ID Aturan</label><input type="text" name="aturan_id" required /></div>
<div><label>Jenis Periode</label><select name="jenis_periode">${['tahunan', 'triwulan', 'bulanan', 'statis', 'event', 'link'].map((t) => `<option value="${t}">${t}</option>`).join('')}</select></div>
<div><label>Tenggat Bulan</label><input type="number" name="tenggat_bulan" min="1" max="12" /></div>
<div><label>Tenggat Hari</label><input type="number" name="tenggat_hari" min="1" max="31" /></div>
<div><label>Grace (hari)</label><input type="number" name="grace_hari" value="0" /></div>
<div><label>Offset Tahun Wajib</label><input type="number" name="tahun_wajib_offset" /></div>
<div><label>Batas Hari (event)</label><input type="number" name="batas_hari" /></div>
<div><label>Keterangan</label><input type="text" name="keterangan" /></div>
</div><div class="toolbar" style="margin-top:12px"><button type="submit">Simpan Aturan</button></div></form></div>
<div class="card" style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Jenis</th><th>Tenggat</th><th>Grace</th><th>Offset</th><th>Batas hari</th><th>Keterangan</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">Belum ada aturan.</td></tr>'}</tbody></table></div>`;
}

export function penggunaPage(pengguna: Pengguna[]): string {
  const rows = pengguna
    .map((p) => `<tr><td>${escapeHtml(p.email)}</td><td>${escapeHtml(p.peran)}</td><td>${p.aktif ? 'Aktif' : 'Nonaktif'}</td></tr>`)
    .join('');
  return `<h1>Pengguna</h1>
<div class="card"><form method="post" action="/api/pengguna"><div class="row">
<div><label>Email Google</label><input type="email" name="email" required /></div>
<div><label>Peran</label><select name="peran">${['admin', 'operator', 'pic', 'viewer'].map((r) => `<option value="${r}">${r}</option>`).join('')}</select></div>
<div><label>Aktif</label><select name="aktif"><option value="TRUE">Aktif</option><option value="FALSE">Nonaktif</option></select></div>
</div><div class="toolbar" style="margin-top:12px"><button type="submit">Simpan Pengguna</button></div></form></div>
<div class="card"><table><thead><tr><th>Email</th><th>Peran</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="muted">Belum ada pengguna.</td></tr>'}</tbody></table></div>`;
}

export function pengalihanPage(rows: Array<{ slug_lama: string; slug_baru: string }>): string {
  const body = rows
    .map((r) => `<tr><td>${escapeHtml(r.slug_lama)}</td><td>${escapeHtml(r.slug_baru)}</td></tr>`)
    .join('');
  return `<h1>Pengalihan Slug</h1>
<div class="card"><form method="post" action="/api/pengalihan"><div class="row">
<div><label>Slug lama</label><input type="text" name="slug_lama" required /></div>
<div><label>Slug baru</label><input type="text" name="slug_baru" required /></div>
</div><div class="toolbar" style="margin-top:12px"><button type="submit">Simpan Pengalihan</button></div></form></div>
<div class="card"><table><thead><tr><th>Dari</th><th>Ke</th></tr></thead><tbody>${body || '<tr><td colspan="2" class="muted">Belum ada pengalihan.</td></tr>'}</tbody></table></div>`;
}

export function reviewPage(items: Item[], results: StatusItemResult[]): string {
  const map = new Map(items.map((i) => [i.item_id, i]));
  const rows = results
    .filter((r) => r.status === 'PERLU_REVIEW' || r.status === 'BERMASALAH')
    .map(
      (r) => `<tr><td>${escapeHtml(r.item_id)}</td><td><a href="/items/${encodeURIComponent(r.item_id)}">${escapeHtml(map.get(r.item_id)?.jenis_informasi || r.item_id)}</a></td><td>${badge(r.status)}</td><td>${escapeHtml(r.alasan)}</td></tr>`
    )
    .join('');
  return `<h1>Antrean Review</h1><div class="card" style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Informasi</th><th>Status</th><th>Alasan</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="muted">Tidak ada item yang perlu direview.</td></tr>'}</tbody></table></div>`;
}

export function logPage(data: {
  audit: Record<string, string>[];
  runs: Record<string, string>[];
  temuan: Record<string, string>[];
}): string {
  const audit = data.audit
    .slice(-30)
    .reverse()
    .map((r) => `<tr><td>${escapeHtml(r.waktu)}</td><td>${escapeHtml(r.pengguna)}</td><td>${escapeHtml(r.aksi)}</td><td>${escapeHtml(r.tab)}</td><td>${escapeHtml(r.kunci)}</td></tr>`)
    .join('');
  const runs = data.runs
    .slice(-15)
    .reverse()
    .map((r) => `<tr><td>${escapeHtml(r.run_id)}</td><td>${escapeHtml(r.jenis)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(r.jumlah_temuan)}</td><td>${escapeHtml(r.mulai)}</td></tr>`)
    .join('');
  const temuan = data.temuan
    .slice(-30)
    .reverse()
    .map((r) => `<tr><td>${escapeHtml(r.run_id)}</td><td>${escapeHtml(r.item_id)}</td><td>${escapeHtml(r.jenis)}</td><td>${escapeHtml(r.pesan)}</td></tr>`)
    .join('');
  return `<h1>Log</h1>
<div class="card"><h2>Temuan patroli</h2><div style="overflow-x:auto"><table><thead><tr><th>Run</th><th>Item</th><th>Jenis</th><th>Pesan</th></tr></thead><tbody>${temuan || '<tr><td colspan="4" class="muted">Tidak ada temuan.</td></tr>'}</tbody></table></div></div>
<div class="card"><h2>Riwayat run</h2><table><thead><tr><th>Run</th><th>Jenis</th><th>Status</th><th>Temuan</th><th>Mulai</th></tr></thead><tbody>${runs || '<tr><td colspan="5" class="muted">Belum ada run.</td></tr>'}</tbody></table></div>
<div class="card"><h2>Audit</h2><table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Tab</th><th>Kunci</th></tr></thead><tbody>${audit || '<tr><td colspan="5" class="muted">Belum ada audit.</td></tr>'}</tbody></table></div>`;
}

export function monevExportPage(items: Item[], results: StatusItemResult[], pic: Pic[]): string {
  const map = new Map(results.map((r) => [r.item_id, r]));
  const picMap = new Map(pic.map((p) => [p.pic_id, p.nama]));
  const rows = items
    .map((i) => {
      const r = map.get(i.item_id);
      return `<tr><td>${escapeHtml(i.item_id)}</td><td>${escapeHtml(i.jenis_informasi)}</td><td>${escapeHtml(i.kategori_id)}</td><td>${escapeHtml(picMap.get(i.pic_id || '') || '—')}</td><td>${escapeHtml(r?.status || 'BELUM_ADA')}</td><td>${escapeHtml(r?.periode_terdeteksi || '-')}</td><td>${escapeHtml(r?.periode_wajib || '-')}</td><td>${escapeHtml(r?.alasan || '')}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Form Monev PPID</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #999;padding:4px;text-align:left}th{background:#eee}@media print{button{display:none}}</style></head>
<body><h1>Form Monev PPID — BBPOM di Mataram</h1><p>Diekspor ${escapeHtml(new Date().toISOString())}</p>
<button onclick="window.print()">Cetak / Simpan PDF</button>
<table><thead><tr><th>ID</th><th>Jenis Informasi</th><th>Kategori</th><th>PIC</th><th>Status</th><th>Terdeteksi</th><th>Wajib</th><th>Alasan</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}
