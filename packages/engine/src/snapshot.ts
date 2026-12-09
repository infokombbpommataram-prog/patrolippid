import {
  Dokumen,
  Item,
  Kategori,
  PengalihanSlug,
  PublicSnapshot,
  PublicSnapshotItem
} from '@ppid/shared';

export interface BuildSnapshotInput {
  version: number;
  generatedAt: string;
  lastVerifiedAt: string;
  kategori: Kategori[];
  items: Item[];
  dokumen: Dokumen[];
  pengalihan: PengalihanSlug[];
}

/**
 * Membangun snapshot publik dengan ALLOWLIST ketat (PLAN §7.4).
 * - Hanya item aktif, tampil_publik=true, dan folder_terbatas=false
 * - Hanya dokumen berstatus 'terbit'
 * - Tidak pernah menyertakan nomor WA, email PIC, status internal, atau hasil AI
 */
export function buildPublicSnapshot(input: BuildSnapshotInput): PublicSnapshot {
  const visibleKategori = input.kategori
    .filter((k) => k.tampil)
    .sort((a, b) => a.urutan - b.urutan)
    .map((k) => ({
      id: k.id,
      parent_id: k.parent_id,
      slug: k.slug,
      nama: k.nama,
      urutan: k.urutan,
      tampil: true
    }));

  const docsByItem = new Map<string, Dokumen[]>();
  const slugById = new Map(input.kategori.map((k) => [k.id, k.slug]));
  const visibleIds = new Set(visibleKategori.map((k) => k.id));
  for (const d of input.dokumen) {
    if (d.status_publikasi !== 'terbit') continue;
    const arr = docsByItem.get(d.item_id) || [];
    arr.push(d);
    docsByItem.set(d.item_id, arr);
  }

  const publicItems: PublicSnapshotItem[] = input.items
    .filter((it) => it.aktif && it.tampil_publik && !it.folder_terbatas && visibleIds.has(it.kategori_id))
    .sort((a, b) => a.urutan - b.urutan)
    .map((it) => {
      const docs = (docsByItem.get(it.item_id) || [])
        .sort((a, b) => (b.tahun || 0) - (a.tahun || 0))
        .map((d) => ({
          dokumen_id: d.dokumen_id,
          judul: d.judul,
          tahun: d.tahun ?? null,
          drive_file_id: d.drive_file_id,
          diperbarui_pada: d.drive_modified_at || d.diterbitkan_pada || input.generatedAt
        }));

      return {
        item_id: it.item_id,
        kategori_slug: slugById.get(it.kategori_id) || it.kategori_id,
        slug: it.slug,
        jenis_informasi: it.jenis_informasi,
        dokumen_wajib: it.dokumen_wajib || '',
        link_luar: it.tipe_cek === 'link' ? it.link_wajib : undefined,
        diperbarui_pada: docs[0]?.diperbarui_pada || input.generatedAt,
        dokumen: docs
      };
    });

  return {
    version: input.version,
    generated_at: input.generatedAt,
    last_verified_at: input.lastVerifiedAt,
    kategori: visibleKategori,
    items: publicItems,
    pengalihan: input.pengalihan
  };
}
