/**
 * scripts/init_sheet_template.gs
 * Skrip bantu sekali pakai untuk membuat seluruh 16 tab Google Sheet `PPID-DB`
 * sesuai PLAN v3.1 §5.1 + Rancangan_Pemeriksaan_AI.md §9.
 */

function initPpidDbTemplate() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var schemas = {
    kategori: ['id', 'parent_id', 'slug', 'nama', 'urutan', 'tampil'],
    unit: ['id', 'nama'],
    pic: ['pic_id', 'nama', 'unit_id', 'wa_e164', 'email_google', 'aktif'],
    item: [
      'item_id', 'kategori_id', 'slug', 'jenis_informasi', 'unit_id',
      'pic_nama', 'pic_id', 'wa_e164', 'dokumen_wajib', 'tipe_cek',
      'frekuensi', 'aturan_id', 'drive_folder_id', 'urutan',
      'tampil_publik', 'folder_terbatas', 'auto_terbit',
      'dari_form_monev', 'aktif', 'ai_cek', 'ai_maks_dok', 'link_wajib'
    ],
    aturan: ['aturan_id', 'jenis_periode', 'tenggat_bulan', 'tenggat_hari', 'grace_hari', 'tahun_wajib_offset', 'batas_hari', 'keterangan'],
    dokumen: [
      'dokumen_id', 'item_id', 'drive_file_id', 'judul', 'tahun',
      'periode_mulai', 'periode_akhir', 'status_publikasi', 'drive_modified_at',
      'versi_hash', 'akses_publik_ok', 'terakhir_dicek', 'terdeteksi_pada',
      'diterbitkan_oleh', 'diterbitkan_pada', 'ukuran_bytes', 'mime_type'
    ],
    hasil_ai: [
      'dokumen_id', 'versi_hash', 'unit_kerja_tahap', 'jenis_dokumen', 'item_id_dugaan',
      'tahun', 'periode_mulai', 'periode_akhir', 'tanggal_dokumen', 'sesuai_kategori',
      'keyakinan', 'bukti_kutipan', 'kutipan_terverifikasi', 'prompt_version', 'mode_baca',
      'token_masuk', 'token_keluar', 'alasan_ragu', 'koreksi_tahun', 'koreksi_periode_mulai',
      'koreksi_periode_akhir', 'dikoreksi_oleh', 'dikoreksi_pada', 'model', 'diproses_pada'
    ],
    ai_job: [
      'job_id', 'dibuat_oleh', 'dibuat_pada', 'cakupan_jenis', 'cakupan_id',
      'mode', 'status', 'est_permintaan', 'est_token', 'total', 'selesai',
      'ragu', 'gagal', 'dilewati'
    ],
    status_item: ['tanggal', 'item_id', 'status', 'alasan', 'dokumen_id', 'periode_terdeteksi', 'periode_wajib'],
    patrol_run: ['run_id', 'mulai', 'selesai', 'jenis', 'status', 'jumlah_unit', 'jumlah_temuan', 'catatan'],
    patrol_temuan: ['run_id', 'waktu', 'item_id', 'jenis', 'pesan'],
    reminder_log: ['waktu', 'item_id', 'pic_id', 'dibuat_oleh', 'pesan'],
    audit_log: ['waktu', 'pengguna', 'aksi', 'tab', 'kunci', 'sebelum', 'sesudah'],
    pengguna: ['email', 'peran', 'aktif'],
    pengalihan: ['slug_lama', 'slug_baru'],
    config: ['kunci', 'nilai', 'keterangan']
  };

  Object.keys(schemas).forEach(function (name) {
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      var hdr = schemas[name];
      sheet.getRange(1, 1, 1, hdr.length).setValues([hdr]).setFontWeight('bold').setBackground('#0f172a').setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
  });

  var cfgSheet = ss.getSheetByName('config');
  if (cfgSheet.getLastRow() <= 1) {
    cfgSheet.getRange(2, 1, 13, 3).setValues([
      ['ai_model', 'gemini-3.5-flash-lite', 'Model Gemini API'],
      ['ai_prompt_version', 'v1', 'Versi prompt ekstraksi'],
      ['ai_rpm_limit', '15', 'Batas RPM paket'],
      ['ai_tpm_limit', '250000', 'Batas TPM paket'],
      ['ai_rpd_limit', '500', 'Batas RPD paket'],
      ['ai_safety_factor', '0.8', 'Faktor aman (12 RPM / 200k TPM / 400 RPD)'],
      ['ai_zona_reset_kuota', 'America/Los_Angeles', 'Zona reset kuota harian'],
      ['ai_chunk_token_max', '12000', 'Anggaran token per chunk'],
      ['ai_halaman_sampul', '5', 'Jumlah halaman sampul awal'],
      ['ai_maks_dok_per_item', '3', 'Maks dokumen terbaru per item'],
      ['ai_maks_permintaan_per_dokumen', '5', 'Batas tegas permintaan per dokumen'],
      ['ai_ambang_keyakinan', '0.7', 'Di bawah ambang masuk PERLU_REVIEW'],
      ['ai_otomatis', 'FALSE', 'Tidak ada pemeriksaan AI otomatis']
    ]);
  }
}
