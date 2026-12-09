import {
  Aturan,
  Dokumen,
  HasilAi,
  Item,
  Kategori,
  PengalihanSlug,
  Pengguna,
  Pic,
  StatusItemResult,
  Unit
} from '@ppid/shared';
import { SheetsClient } from './sheetsClient';

export interface DatabaseBundle {
  kategori: Kategori[];
  unit: Unit[];
  pic: Pic[];
  items: Item[];
  aturan: Aturan[];
  dokumen: Dokumen[];
  hasilAi: HasilAi[];
  pengalihan: PengalihanSlug[];
  pengguna: Pengguna[];
  config: Record<string, string>;
  /** Baris yang ditolak saat validasi; tidak menggagalkan seluruh proses. */
  warnings?: string[];
}

export interface DokumenDetectionUpdate {
  dokumen_id: string;
  drive_file_id: string;
  drive_modified_at?: string;
  versi_hash?: string;
  akses_publik_ok?: boolean;
  terakhir_dicek: string;
}

export interface AiJobRecord {
  job_id: string;
  dibuat_oleh: string;
  dibuat_pada: string;
  cakupan_jenis: string;
  cakupan_id: string;
  mode: string;
  status: string;
  est_permintaan: string;
  est_token: number;
  total: number;
  selesai: number;
  ragu: number;
  gagal: number;
  dilewati: number;
}

export interface PatrolRunRecord {
  run_id: string;
  mulai: string;
  selesai?: string;
  jenis: string;
  status: string;
  jumlah_unit: number;
  jumlah_temuan: number;
  catatan?: string;
}

export type WriteTab =
  | 'kategori'
  | 'unit'
  | 'pic'
  | 'item'
  | 'aturan'
  | 'dokumen'
  | 'hasil_ai'
  | 'ai_job'
  | 'pengalihan'
  | 'pengguna'
  | 'config';

export interface PpidRepository {
  loadAll(): Promise<DatabaseBundle>;
  saveStatusItems(rows: StatusItemResult[]): Promise<void>;
  upsertItem(item: Item): Promise<void>;
  upsertPic(pic: Pic): Promise<void>;
  upsertKategori(kategori: Kategori): Promise<void>;
  upsertAturan(aturan: Aturan): Promise<void>;
  upsertPengguna(pengguna: Pengguna): Promise<void>;
  upsertPengalihan(row: PengalihanSlug): Promise<void>;
  setConfig(kunci: string, nilai: string): Promise<void>;
  appendDokumen(docs: Dokumen[]): Promise<void>;
  updateDokumenDetection(rows: DokumenDetectionUpdate[]): Promise<void>;
  updateDokumenMetadata(
    dokumenId: string,
    data: { judul?: string; tahun?: number | null; periode_mulai?: string; periode_akhir?: string }
  ): Promise<void>;
  setDokumenStatus(dokumenId: string, status: Dokumen['status_publikasi'], actor: string, at: string): Promise<void>;
  saveHasilAi(rows: HasilAi[]): Promise<void>;
  upsertAiJob(job: AiJobRecord): Promise<void>;
  appendPatrolRun(run: PatrolRunRecord): Promise<void>;
  appendPatrolTemuan(rows: Array<{ run_id: string; item_id: string; jenis: string; pesan: string }>): Promise<void>;
  appendReminderLog(entry: {
    waktu: string;
    item_id: string;
    pic_id: string;
    dibuat_oleh: string;
    pesan: string;
  }): Promise<void>;
  appendAuditLog(entry: {
    waktu: string;
    pengguna: string;
    aksi: string;
    tab: string;
    kunci: string;
    sebelum: string;
    sesudah: string;
  }): Promise<void>;
  readLog(tab: 'audit_log' | 'patrol_run' | 'patrol_temuan' | 'reminder_log' | 'status_item'): Promise<Record<string, string>[]>;
}

const toBool = (v: string | undefined, def = false): boolean => {
  if (v === undefined || v === '') return def;
  return String(v).trim().toUpperCase() === 'TRUE';
};

const num = (v: string | undefined): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

function itemToRow(item: Item): Record<string, unknown> {
  return {
    item_id: item.item_id,
    kategori_id: item.kategori_id,
    slug: item.slug,
    jenis_informasi: item.jenis_informasi,
    unit_id: item.unit_id,
    pic_nama: item.pic_nama,
    dokumen_wajib: item.dokumen_wajib,
    tipe_cek: item.tipe_cek,
    frekuensi: item.frekuensi,
    aturan_id: item.aturan_id,
    drive_folder_id: item.drive_folder_id,
    urutan: item.urutan,
    tampil_publik: item.tampil_publik,
    folder_terbatas: item.folder_terbatas,
    auto_terbit: item.auto_terbit,
    dari_form_monev: item.dari_form_monev,
    aktif: item.aktif,
    link_wajib: item.link_wajib
  };
}

function dokumenToRow(doc: Dokumen): Record<string, unknown> {
  return {
    dokumen_id: doc.dokumen_id,
    item_id: doc.item_id,
    drive_file_id: doc.drive_file_id,
    judul: doc.judul,
    tahun: doc.tahun ?? '',
    periode_mulai: doc.periode_mulai,
    periode_akhir: doc.periode_akhir,
    status_publikasi: doc.status_publikasi,
    drive_modified_at: doc.drive_modified_at,
    versi_hash: doc.versi_hash,
    akses_publik_ok: doc.akses_publik_ok,
    terakhir_dicek: doc.terakhir_dicek,
    terdeteksi_pada: doc.terdeteksi_pada,
    diterbitkan_oleh: doc.diterbitkan_oleh,
    diterbitkan_pada: doc.diterbitkan_pada,
    ukuran_bytes: doc.ukuran_bytes ?? '',
    mime_type: doc.mime_type || ''
  };
}

export class SheetsPpidRepository implements PpidRepository {
  constructor(private readonly sheets: SheetsClient) {}

  async loadAll(): Promise<DatabaseBundle> {
    const raw = await this.sheets.batchReadTabs([
      'kategori',
      'unit',
      'pic',
      'item',
      'aturan',
      'dokumen',
      'hasil_ai',
      'pengalihan',
      'pengguna',
      'config'
    ]);
    const warnings: string[] = [];

    const picList: Pic[] = (raw.pic || []).flatMap((r) => {
      if (!r.pic_id) {
        warnings.push('Baris PIC tanpa pic_id dilewati');
        return [];
      }
      return [{
        pic_id: r.pic_id,
        nama: r.nama || '',
        unit_id: r.unit_id || '',
        wa_e164: r.wa_e164 || '',
        email_google: r.email_google || '',
        aktif: toBool(r.aktif, true)
      }];
    });

    // Aplikasi TIDAK mempercayai rumus di tab item: selalu sambungkan ulang lewat pic_id / pic_nama
    const picById = new Map(picList.map((p) => [p.pic_id, p]));
    const picByName = new Map(picList.map((p) => [p.nama, p]));

    const items: Item[] = (raw.item || []).flatMap((r) => {
      if (!r.item_id || !r.kategori_id) {
        warnings.push(`Baris item tidak valid dilewati: ${r.item_id || '(tanpa id)'}`);
        return [];
      }
      const resolvedPic = (r.pic_id && picById.get(r.pic_id)) || (r.pic_nama && picByName.get(r.pic_nama)) || undefined;
      return [{
        item_id: r.item_id,
        kategori_id: r.kategori_id,
        slug: r.slug || r.item_id.toLowerCase(),
        jenis_informasi: r.jenis_informasi || r.item_id,
        unit_id: r.unit_id || '',
        pic_nama: resolvedPic?.nama || r.pic_nama,
        pic_id: resolvedPic?.pic_id || r.pic_id,
        wa_e164: resolvedPic?.wa_e164 || '',
        dokumen_wajib: r.dokumen_wajib,
        tipe_cek: (r.tipe_cek || 'statis') as Item['tipe_cek'],
        frekuensi: (r.frekuensi || 'tahunan') as Item['frekuensi'],
        aturan_id: r.aturan_id || 'statis_12bln',
        drive_folder_id: r.drive_folder_id || '',
        urutan: Number(r.urutan || 0),
        tampil_publik: toBool(r.tampil_publik, true),
        folder_terbatas: toBool(r.folder_terbatas, false),
        auto_terbit: toBool(r.auto_terbit, true),
        dari_form_monev: toBool(r.dari_form_monev, true),
        aktif: toBool(r.aktif, true),
        link_wajib: r.link_wajib
      }];
    });

    const dokumen: Dokumen[] = (raw.dokumen || []).flatMap((r) => {
      if (!r.dokumen_id || !r.item_id || !r.drive_file_id) {
        warnings.push(`Baris dokumen tidak valid dilewati: ${r.dokumen_id || '(tanpa id)'}`);
        return [];
      }
      return [{
        dokumen_id: r.dokumen_id,
        item_id: r.item_id,
        drive_file_id: r.drive_file_id,
        judul: r.judul || r.dokumen_id,
        tahun: num(r.tahun) ?? null,
        periode_mulai: r.periode_mulai,
        periode_akhir: r.periode_akhir,
        status_publikasi: (r.status_publikasi || 'draf') as Dokumen['status_publikasi'],
        drive_modified_at: r.drive_modified_at,
        versi_hash: r.versi_hash,
        akses_publik_ok: toBool(r.akses_publik_ok, false),
        terakhir_dicek: r.terakhir_dicek,
        terdeteksi_pada: r.terdeteksi_pada,
        diterbitkan_oleh: r.diterbitkan_oleh,
        diterbitkan_pada: r.diterbitkan_pada,
        ukuran_bytes: num(r.ukuran_bytes),
        mime_type: r.mime_type || undefined
      }];
    });

    const config: Record<string, string> = {};
    (raw.config || []).forEach((r) => {
      if (r.kunci) config[r.kunci] = r.nilai || '';
    });

    return {
      kategori: (raw.kategori || []).flatMap((r) =>
        r.id
          ? [{
              id: r.id,
              parent_id: r.parent_id || undefined,
              slug: r.slug || r.id,
              nama: r.nama || r.id,
              urutan: Number(r.urutan || 0),
              tampil: toBool(r.tampil, true)
            }]
          : []
      ),
      unit: (raw.unit || []).flatMap((r) => (r.id ? [{ id: r.id, nama: r.nama || r.id }] : [])),
      pic: picList,
      items,
      aturan: (raw.aturan || []).map((r) => ({
        aturan_id: r.aturan_id,
        jenis_periode: (r.jenis_periode || 'statis') as Aturan['jenis_periode'],
        tenggat_bulan: num(r.tenggat_bulan),
        tenggat_hari: num(r.tenggat_hari),
        grace_hari: Number(r.grace_hari || 0),
        tahun_wajib_offset: num(r.tahun_wajib_offset),
        batas_hari: num(r.batas_hari),
        keterangan: r.keterangan
      })),
      dokumen,
      hasilAi: (raw.hasil_ai || []).flatMap((r) =>
        r.dokumen_id
          ? [{
              dokumen_id: r.dokumen_id,
              versi_hash: r.versi_hash || '',
              jenis_dokumen: r.jenis_dokumen || '',
              item_id_dugaan: r.item_id_dugaan,
              tahun: num(r.tahun) ?? null,
              periode_mulai: r.periode_mulai,
              periode_akhir: r.periode_akhir,
              tanggal_dokumen: r.tanggal_dokumen,
              sesuai_kategori: toBool(r.sesuai_kategori, true),
              keyakinan: Number(r.keyakinan || 0),
              bukti_kutipan: r.bukti_kutipan || '',
              model: r.model || '',
              diproses_pada: r.diproses_pada || '',
              koreksi_tahun: r.koreksi_tahun ? num(r.koreksi_tahun) : undefined,
              koreksi_periode_mulai: r.koreksi_periode_mulai || undefined,
              koreksi_periode_akhir: r.koreksi_periode_akhir || undefined,
              dikoreksi_oleh: r.dikoreksi_oleh || undefined,
              dikoreksi_pada: r.dikoreksi_pada || undefined
            }]
          : []
      ),
      pengalihan: (raw.pengalihan || []).flatMap((r) =>
        r.slug_lama && r.slug_baru ? [{ slug_lama: r.slug_lama, slug_baru: r.slug_baru }] : []
      ),
      pengguna: (raw.pengguna || []).flatMap((r) =>
        r.email ? [{ email: r.email, peran: (r.peran || 'viewer') as Pengguna['peran'], aktif: toBool(r.aktif, true) }] : []
      ),
      config,
      warnings
    };
  }

  async saveStatusItems(rows: StatusItemResult[]): Promise<void> {
    const headers = ['tanggal', 'item_id', 'status', 'alasan', 'dokumen_id', 'periode_terdeteksi', 'periode_wajib'];
    const values = rows.map((r) => [
      r.tanggal,
      r.item_id,
      r.status,
      r.alasan,
      r.dokumen_id || '',
      r.periode_terdeteksi,
      r.periode_wajib
    ]);
    await this.sheets.overwriteTab('status_item', headers, values);
  }

  async upsertItem(item: Item): Promise<void> {
    await this.sheets.upsertByKey('item', 'item_id', [itemToRow(item)]);
  }

  async upsertPic(pic: Pic): Promise<void> {
    await this.sheets.upsertByKey('pic', 'pic_id', [{ ...pic }]);
  }

  async upsertKategori(kategori: Kategori): Promise<void> {
    await this.sheets.upsertByKey('kategori', 'id', [{ ...kategori, parent_id: kategori.parent_id || '' }]);
  }

  async upsertAturan(aturan: Aturan): Promise<void> {
    await this.sheets.upsertByKey('aturan', 'aturan_id', [
      {
        aturan_id: aturan.aturan_id,
        jenis_periode: aturan.jenis_periode,
        tenggat_bulan: aturan.tenggat_bulan ?? '',
        tenggat_hari: aturan.tenggat_hari ?? '',
        grace_hari: aturan.grace_hari,
        tahun_wajib_offset: aturan.tahun_wajib_offset ?? '',
        batas_hari: aturan.batas_hari ?? '',
        keterangan: aturan.keterangan || ''
      }
    ]);
  }

  async upsertPengguna(pengguna: Pengguna): Promise<void> {
    await this.sheets.upsertByKey('pengguna', 'email', [{ ...pengguna }]);
  }

  async upsertPengalihan(row: PengalihanSlug): Promise<void> {
    await this.sheets.upsertByKey('pengalihan', 'slug_lama', [{ ...row }]);
  }

  async setConfig(kunci: string, nilai: string): Promise<void> {
    await this.sheets.upsertByKey('config', 'kunci', [{ kunci, nilai }]);
  }

  async appendDokumen(docs: Dokumen[]): Promise<void> {
    if (!docs.length) return;
    await this.sheets.appendObjects('dokumen', docs.map(dokumenToRow));
  }

  async updateDokumenDetection(rows: DokumenDetectionUpdate[]): Promise<void> {
    if (!rows.length) return;
    await this.sheets.upsertByKey(
      'dokumen',
      'dokumen_id',
      rows.map((r) => ({
        dokumen_id: r.dokumen_id,
        drive_modified_at: r.drive_modified_at,
        versi_hash: r.versi_hash,
        akses_publik_ok: r.akses_publik_ok,
        terakhir_dicek: r.terakhir_dicek
      }))
    );
  }

  async setDokumenStatus(
    dokumenId: string,
    status: Dokumen['status_publikasi'],
    actor: string,
    at: string
  ): Promise<void> {
    const row: Record<string, unknown> = { dokumen_id: dokumenId, status_publikasi: status };
    if (status === 'terbit') {
      row.diterbitkan_oleh = actor;
      row.diterbitkan_pada = at;
    }
    await this.sheets.upsertByKey('dokumen', 'dokumen_id', [row]);
  }

  async updateDokumenMetadata(
    dokumenId: string,
    data: { judul?: string; tahun?: number | null; periode_mulai?: string; periode_akhir?: string }
  ): Promise<void> {
    const row: Record<string, unknown> = { dokumen_id: dokumenId };
    if (data.judul !== undefined) row.judul = data.judul;
    if (data.tahun !== undefined) row.tahun = data.tahun ?? '';
    if (data.periode_mulai !== undefined) row.periode_mulai = data.periode_mulai;
    if (data.periode_akhir !== undefined) row.periode_akhir = data.periode_akhir;
    await this.sheets.upsertByKey('dokumen', 'dokumen_id', [row]);
  }

  async saveHasilAi(rows: HasilAi[]): Promise<void> {
    if (!rows.length) return;
    await this.sheets.appendObjects(
      'hasil_ai',
      rows.map((r) => ({
        dokumen_id: r.dokumen_id,
        versi_hash: r.versi_hash,
        jenis_dokumen: r.jenis_dokumen,
        item_id_dugaan: r.item_id_dugaan,
        tahun: r.tahun ?? '',
        periode_mulai: r.periode_mulai,
        periode_akhir: r.periode_akhir,
        tanggal_dokumen: r.tanggal_dokumen,
        sesuai_kategori: r.sesuai_kategori,
        keyakinan: r.keyakinan,
        bukti_kutipan: r.bukti_kutipan,
        model: r.model,
        diproses_pada: r.diproses_pada,
        koreksi_tahun: r.koreksi_tahun ?? '',
        koreksi_periode_mulai: r.koreksi_periode_mulai || '',
        koreksi_periode_akhir: r.koreksi_periode_akhir || '',
        dikoreksi_oleh: r.dikoreksi_oleh || '',
        dikoreksi_pada: r.dikoreksi_pada || ''
      }))
    );
  }

  async upsertAiJob(job: AiJobRecord): Promise<void> {
    await this.sheets.upsertByKey('ai_job', 'job_id', [{ ...job }]);
  }

  async appendPatrolRun(run: PatrolRunRecord): Promise<void> {
    await this.sheets.appendObjects('patrol_run', [{ ...run }]);
  }

  async appendPatrolTemuan(rows: Array<{ run_id: string; item_id: string; jenis: string; pesan: string }>): Promise<void> {
    if (!rows.length) return;
    await this.sheets.appendObjects('patrol_temuan', rows);
  }

  async appendReminderLog(entry: {
    waktu: string;
    item_id: string;
    pic_id: string;
    dibuat_oleh: string;
    pesan: string;
  }): Promise<void> {
    await this.sheets.appendRows('reminder_log', [
      [entry.waktu, entry.item_id, entry.pic_id, entry.dibuat_oleh, entry.pesan]
    ]);
  }

  async appendAuditLog(entry: {
    waktu: string;
    pengguna: string;
    aksi: string;
    tab: string;
    kunci: string;
    sebelum: string;
    sesudah: string;
  }): Promise<void> {
    await this.sheets.appendRows('audit_log', [
      [entry.waktu, entry.pengguna, entry.aksi, entry.tab, entry.kunci, entry.sebelum, entry.sesudah]
    ]);
  }

  async readLog(
    tab: 'audit_log' | 'patrol_run' | 'patrol_temuan' | 'reminder_log' | 'status_item'
  ): Promise<Record<string, string>[]> {
    const { headers, rows } = await this.sheets.readTab(tab);
    return rows.map((row) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        if (h) obj[h] = row[i] ?? '';
      });
      return obj;
    });
  }
}

export class InMemoryPpidRepository implements PpidRepository {
  public statusItems: StatusItemResult[] = [];
  public reminderLogs: unknown[] = [];
  public auditLogs: unknown[] = [];
  public patrolRuns: unknown[] = [];
  public patrolTemuan: unknown[] = [];
  public hasilAiRows: HasilAi[] = [];

  constructor(private readonly bundle: DatabaseBundle) {}

  async loadAll(): Promise<DatabaseBundle> {
    return this.bundle;
  }

  async saveStatusItems(rows: StatusItemResult[]): Promise<void> {
    this.statusItems = rows;
  }

  private upsert<T>(list: T[], key: keyof T, row: T): void {
    const idx = list.findIndex((x) => x[key] === row[key]);
    if (idx >= 0) list[idx] = { ...list[idx], ...row };
    else list.push(row);
  }

  async upsertItem(item: Item): Promise<void> {
    this.upsert(this.bundle.items, 'item_id', item);
  }

  async upsertPic(pic: Pic): Promise<void> {
    this.upsert(this.bundle.pic, 'pic_id', pic);
  }

  async upsertKategori(kategori: Kategori): Promise<void> {
    this.upsert(this.bundle.kategori, 'id', kategori);
  }

  async upsertAturan(aturan: Aturan): Promise<void> {
    this.upsert(this.bundle.aturan, 'aturan_id', aturan);
  }

  async upsertPengguna(pengguna: Pengguna): Promise<void> {
    this.upsert(this.bundle.pengguna, 'email', pengguna);
  }

  async upsertPengalihan(row: PengalihanSlug): Promise<void> {
    this.upsert(this.bundle.pengalihan, 'slug_lama', row);
  }

  async setConfig(kunci: string, nilai: string): Promise<void> {
    this.bundle.config[kunci] = nilai;
  }

  async appendDokumen(docs: Dokumen[]): Promise<void> {
    this.bundle.dokumen.push(...docs);
  }

  async updateDokumenDetection(rows: DokumenDetectionUpdate[]): Promise<void> {
    for (const r of rows) {
      const doc = this.bundle.dokumen.find((d) => d.dokumen_id === r.dokumen_id);
      if (!doc) continue;
      if (r.drive_modified_at !== undefined) doc.drive_modified_at = r.drive_modified_at;
      if (r.versi_hash !== undefined) doc.versi_hash = r.versi_hash;
      if (r.akses_publik_ok !== undefined) doc.akses_publik_ok = r.akses_publik_ok;
      doc.terakhir_dicek = r.terakhir_dicek;
    }
  }

  async setDokumenStatus(
    dokumenId: string,
    status: Dokumen['status_publikasi'],
    actor: string,
    at: string
  ): Promise<void> {
    const doc = this.bundle.dokumen.find((d) => d.dokumen_id === dokumenId);
    if (!doc) return;
    doc.status_publikasi = status;
    if (status === 'terbit') {
      doc.diterbitkan_oleh = actor;
      doc.diterbitkan_pada = at;
    }
  }

  async updateDokumenMetadata(
    dokumenId: string,
    data: { judul?: string; tahun?: number | null; periode_mulai?: string; periode_akhir?: string }
  ): Promise<void> {
    const doc = this.bundle.dokumen.find((d) => d.dokumen_id === dokumenId);
    if (!doc) return;
    if (data.judul !== undefined) doc.judul = data.judul;
    if (data.tahun !== undefined) doc.tahun = data.tahun;
    if (data.periode_mulai !== undefined) doc.periode_mulai = data.periode_mulai;
    if (data.periode_akhir !== undefined) doc.periode_akhir = data.periode_akhir;
  }

  async saveHasilAi(rows: HasilAi[]): Promise<void> {
    this.hasilAiRows.push(...rows);
    this.bundle.hasilAi.push(...rows);
  }

  async upsertAiJob(): Promise<void> {
    /* tidak menyimpan ai_job di memori */
  }

  async appendPatrolRun(run: PatrolRunRecord): Promise<void> {
    this.patrolRuns.push(run);
  }

  async appendPatrolTemuan(rows: Array<{ run_id: string; item_id: string; jenis: string; pesan: string }>): Promise<void> {
    this.patrolTemuan.push(...rows);
  }

  async appendReminderLog(entry: unknown): Promise<void> {
    this.reminderLogs.push(entry);
  }

  async appendAuditLog(entry: unknown): Promise<void> {
    this.auditLogs.push(entry);
  }

  async readLog(
    tab: 'audit_log' | 'patrol_run' | 'patrol_temuan' | 'reminder_log' | 'status_item'
  ): Promise<Record<string, string>[]> {
    const source =
      tab === 'audit_log'
        ? this.auditLogs
        : tab === 'patrol_run'
          ? this.patrolRuns
          : tab === 'patrol_temuan'
            ? this.patrolTemuan
            : tab === 'reminder_log'
              ? this.reminderLogs
              : this.statusItems;
    return source.map((row) => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(row as Record<string, unknown>)) out[k] = String(v ?? '');
      return out;
    });
  }
}
