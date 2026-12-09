import {
  Aturan,
  Dokumen,
  HasilAi,
  Item,
  StatusItemResult
} from '@ppid/shared';

export interface EvaluateInput {
  item: Item;
  aturan?: Aturan | null;
  dokumen: Dokumen[];
  hasilAiMap: Record<string, HasilAi>;
  referenceDate: Date;
  ambangKeyakinanAi?: number;
  blackboxVisible?: boolean;
  linkHttpStatus?: number | null;
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  const copy = new Date(d.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function effectiveYear(ai?: HasilAi): number | null {
  if (!ai) return null;
  if (ai.koreksi_tahun !== undefined && ai.koreksi_tahun !== null) return ai.koreksi_tahun;
  return ai.tahun ?? null;
}

function isCorrected(ai?: HasilAi): boolean {
  return !!ai?.dikoreksi_oleh;
}

export function computeRequiredYear(aturan: Aturan | null | undefined, refDate: Date): number {
  const refYear = refDate.getUTCFullYear();
  if (!aturan) return refYear;

  if (aturan.aturan_id === 'tahun_berjalan' || aturan.tahun_wajib_offset === 0) {
    const graceEnd = new Date(Date.UTC(refYear, 0, 1 + (aturan.grace_hari || 0)));
    return refDate < graceEnd ? refYear - 1 : refYear;
  }

  if (aturan.jenis_periode === 'tahunan') {
    const month = (aturan.tenggat_bulan || 3) - 1;
    const day = aturan.tenggat_hari || 31;
    const deadlineWithGrace = addDays(new Date(Date.UTC(refYear, month, day)), aturan.grace_hari || 0);
    // Setelah tenggat -> wajib T-1, sebelum tenggat -> wajib T-2
    return refDate >= deadlineWithGrace ? refYear - 1 : refYear - 2;
  }

  return refYear;
}

export function evaluateItemStatus(input: EvaluateInput): StatusItemResult {
  const {
    item,
    aturan,
    dokumen,
    hasilAiMap,
    referenceDate,
    ambangKeyakinanAi = 0.7,
    blackboxVisible = true,
    linkHttpStatus
  } = input;

  const tanggal = toIsoDate(referenceDate);
  const reqYear = computeRequiredYear(aturan, referenceDate);
  const reqLabel =
    item.tipe_cek === 'link'
      ? 'Link Aktif HTTP 200'
      : aturan?.jenis_periode === 'statis'
        ? 'Mutakhir (< 12 bulan)'
        : aturan?.jenis_periode === 'event'
          ? `Maks. ${aturan.batas_hari || 30} hari`
          : `Tahun ${reqYear}`;

  // Tipe LINK: cek HTTP status tautan eksternal
  if (item.tipe_cek === 'link') {
    if (!item.link_wajib) {
      return {
        tanggal,
        item_id: item.item_id,
        status: 'BELUM_ADA',
        alasan: 'Tautan wajib belum diisi',
        periode_terdeteksi: '-',
        periode_wajib: reqLabel
      };
    }
    if (linkHttpStatus !== undefined && linkHttpStatus !== null && (linkHttpStatus < 200 || linkHttpStatus >= 400)) {
      return {
        tanggal,
        item_id: item.item_id,
        status: 'BERMASALAH',
        alasan: `Tautan eksternal gagal diakses (HTTP ${linkHttpStatus})`,
        periode_terdeteksi: `HTTP ${linkHttpStatus}`,
        periode_wajib: reqLabel
      };
    }
    return {
      tanggal,
      item_id: item.item_id,
      status: 'LENGKAP',
      alasan: 'Tautan aktif dan dapat diakses',
      periode_terdeteksi: 'Aktif',
      periode_wajib: reqLabel
    };
  }

  // Filter dokumen terbit untuk item ini
  const published = dokumen.filter((d) => d.item_id === item.item_id && d.status_publikasi === 'terbit');
  if (published.length === 0) {
    return {
      tanggal,
      item_id: item.item_id,
      status: 'BELUM_ADA',
      alasan: 'Belum ada dokumen berstatus terbit',
      periode_terdeteksi: '-',
      periode_wajib: reqLabel
    };
  }

  // Cek black-box: terbit di Sheet tapi tidak tampil di situs publik (hanya untuk item tampil_publik)
  if (item.tampil_publik && !item.folder_terbatas && !blackboxVisible) {
    return {
      tanggal,
      item_id: item.item_id,
      status: 'BERMASALAH',
      alasan: 'Dokumen berstatus terbit di Sheet tetapi tidak tampil di situs publik (black-box)',
      dokumen_id: published[0].dokumen_id,
      periode_terdeteksi: String(published[0].tahun || '-'),
      periode_wajib: reqLabel
    };
  }

  // Evaluasi akses & kesesuaian kategori AI
  const validCandidates: Array<{ doc: Dokumen; ai?: HasilAi }> = [];
  for (const doc of published) {
    if (!doc.akses_publik_ok) continue;
    const ai = doc.versi_hash ? hasilAiMap[`${doc.dokumen_id}|${doc.versi_hash}`] : undefined;
    if (ai && !isCorrected(ai) && !ai.sesuai_kategori && ai.keyakinan >= ambangKeyakinanAi) {
      continue;
    }
    validCandidates.push({ doc, ai });
  }

  if (validCandidates.length === 0) {
    return {
      tanggal,
      item_id: item.item_id,
      status: 'BERMASALAH',
      alasan: 'Dokumen terbit tidak dapat diakses publik atau isi tidak sesuai kategori',
      dokumen_id: published[0].dokumen_id,
      periode_terdeteksi: String(published[0].tahun || '-'),
      periode_wajib: reqLabel
    };
  }

  // Urutkan kandidat terbaik berdasarkan tahun terbaru lalu drive_modified_at terbaru
  validCandidates.sort((a, b) => {
    const yA = effectiveYear(a.ai) ?? a.doc.tahun ?? 0;
    const yB = effectiveYear(b.ai) ?? b.doc.tahun ?? 0;
    if (yB !== yA) return yB - yA;
    return String(b.doc.drive_modified_at || '').localeCompare(String(a.doc.drive_modified_at || ''));
  });

  const best = validCandidates[0];
  const bestYear = effectiveYear(best.ai) ?? best.doc.tahun ?? null;

  // Koreksi manual menang: hasil yang sudah dikoreksi/diterima tidak memicu review keyakinan.
  if (best.ai && !isCorrected(best.ai) && (best.ai.keyakinan < ambangKeyakinanAi || !best.ai.bukti_kutipan)) {
    return {
      tanggal,
      item_id: item.item_id,
      status: 'PERLU_REVIEW',
      alasan: `Keyakinan AI rendah (${best.ai.keyakinan}) atau bukti kutipan kosong`,
      dokumen_id: best.doc.dokumen_id,
      periode_terdeteksi: bestYear ? String(bestYear) : 'Tidak terbaca',
      periode_wajib: reqLabel
    };
  }

  // Tipe EVENT: dokumen terakhir tidak lebih lama dari N hari
  if (item.tipe_cek === 'event') {
    const maxDays = aturan?.batas_hari || 30;
    const modStr = best.ai?.koreksi_periode_akhir || best.ai?.tanggal_dokumen || best.doc.drive_modified_at;
    if (!modStr) {
      return {
        tanggal,
        item_id: item.item_id,
        status: 'PERLU_REVIEW',
        alasan: 'Tanggal dokumen event tidak terbaca',
        dokumen_id: best.doc.dokumen_id,
        periode_terdeteksi: 'Tidak terbaca',
        periode_wajib: reqLabel
      };
    }
    const modDate = new Date(modStr);
    const diffDays = Math.floor((referenceDate.getTime() - modDate.getTime()) / 86400000);
    if (diffDays > maxDays) {
      return {
        tanggal,
        item_id: item.item_id,
        status: 'PERLU_UPDATE',
        alasan: `Dokumen terakhir berumur ${diffDays} hari (melebihi batas ${maxDays} hari)`,
        dokumen_id: best.doc.dokumen_id,
        periode_terdeteksi: modStr.slice(0, 10),
        periode_wajib: reqLabel
      };
    }
    return {
      tanggal,
      item_id: item.item_id,
      status: 'LENGKAP',
      alasan: `Dokumen event mutakhir (${diffDays} hari lalu)`,
      dokumen_id: best.doc.dokumen_id,
      periode_terdeteksi: modStr.slice(0, 10),
      periode_wajib: reqLabel
    };
  }

  // Tipe STATIS
  if (item.tipe_cek === 'statis') {
    if (aturan?.aturan_id === 'statis_tanpa_batas') {
      return {
        tanggal,
        item_id: item.item_id,
        status: 'LENGKAP',
        alasan: 'Dokumen tersedia dan dapat diakses publik',
        dokumen_id: best.doc.dokumen_id,
        periode_terdeteksi: bestYear ? String(bestYear) : 'Ada',
        periode_wajib: 'Tersedia'
      };
    }
    const modStr = best.doc.drive_modified_at;
    if (modStr) {
      const diffDays = Math.floor((referenceDate.getTime() - new Date(modStr).getTime()) / 86400000);
      if (diffDays > 365 && (!bestYear || bestYear < referenceDate.getUTCFullYear())) {
        return {
          tanggal,
          item_id: item.item_id,
          status: 'PERLU_UPDATE',
          alasan: `Dokumen statis berumur ${diffDays} hari (> 12 bulan)`,
          dokumen_id: best.doc.dokumen_id,
          periode_terdeteksi: modStr.slice(0, 10),
          periode_wajib: reqLabel
        };
      }
    }
    return {
      tanggal,
      item_id: item.item_id,
      status: 'LENGKAP',
      alasan: 'Dokumen statis mutakhir',
      dokumen_id: best.doc.dokumen_id,
      periode_terdeteksi: bestYear ? String(bestYear) : 'Ada',
      periode_wajib: reqLabel
    };
  }

  // Tipe PERIODE / JUMLAH
  if (!bestYear) {
    return {
      tanggal,
      item_id: item.item_id,
      status: 'PERLU_REVIEW',
      alasan: 'Periode/tahun dokumen tidak terbaca',
      dokumen_id: best.doc.dokumen_id,
      periode_terdeteksi: 'Tidak terbaca',
      periode_wajib: reqLabel
    };
  }

  if (bestYear < reqYear) {
    return {
      tanggal,
      item_id: item.item_id,
      status: 'PERLU_UPDATE',
      alasan: `Periode dokumen (${bestYear}) lebih lama dari periode wajib (${reqYear})`,
      dokumen_id: best.doc.dokumen_id,
      periode_terdeteksi: String(bestYear),
      periode_wajib: reqLabel
    };
  }

  return {
    tanggal,
    item_id: item.item_id,
    status: 'LENGKAP',
    alasan: `Dokumen memenuhi periode wajib (${bestYear})`,
    dokumen_id: best.doc.dokumen_id,
    periode_terdeteksi: String(bestYear),
    periode_wajib: reqLabel
  };
}
