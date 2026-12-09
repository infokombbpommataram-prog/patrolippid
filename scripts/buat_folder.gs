/**
 * scripts/buat_folder.gs
 * Skrip bantu SEKALI PAKAI oleh akun pemilik Drive/Sheet (PLAN §4.5, BRIEF §10).
 * 1. Membuat pohon folder PPID/{unit}/{item_id}/ dan PPID-Terbatas/
 * 2. Menuliskan ID folder ke kolom drive_folder_id di tab `item`
 * 3. Membagikan folder unit ke email PIC sebagai Editor (dari tab `pic`)
 */

function buatPohonFolderPpid() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var itemSheet = ss.getSheetByName('item');
  var picSheet = ss.getSheetByName('pic');
  if (!itemSheet) throw new Error('Tab item tidak ditemukan.');

  var rootPpid = getOrCreateFolder_(DriveApp.getRootFolder(), 'PPID');
  rootPpid.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var rootTerbatas = getOrCreateFolder_(DriveApp.getRootFolder(), 'PPID-Terbatas');
  getOrCreateFolder_(rootTerbatas, 'LHKPN');
  getOrCreateFolder_(rootTerbatas, 'Dikecualikan');

  var data = itemSheet.getDataRange().getValues();
  var headers = data[0].map(function (h) { return String(h).trim(); });
  var colItemId = headers.indexOf('item_id') + 1;
  var colUnit = headers.indexOf('unit_id') + 1;
  var colFolder = headers.indexOf('drive_folder_id') + 1;
  var colTerbatas = headers.indexOf('folder_terbatas') + 1;

  var unitFolders = {};
  for (var r = 1; r < data.length; r++) {
    var itemId = String(data[r][colItemId - 1] || '').trim();
    var unitId = String(data[r][colUnit - 1] || 'TU').trim();
    var existingId = String(data[r][colFolder - 1] || '').trim();
    var isTerbatas = String(data[r][colTerbatas - 1] || '').toUpperCase() === 'TRUE';
    if (!itemId || existingId) continue;

    var folder;
    if (isTerbatas) {
      folder = getOrCreateFolder_(rootTerbatas, itemId);
    } else {
      if (!unitFolders[unitId]) {
        unitFolders[unitId] = getOrCreateFolder_(rootPpid, unitId);
      }
      folder = getOrCreateFolder_(unitFolders[unitId], itemId);
    }
    itemSheet.getRange(r + 1, colFolder).setValue(folder.getId());
  }

  // Bagikan Editor pada folder unit ke email_google PIC
  if (picSheet && picSheet.getLastRow() > 1) {
    var pData = picSheet.getDataRange().getValues();
    var pHeaders = pData[0].map(function (h) { return String(h).trim(); });
    var pUnit = pHeaders.indexOf('unit_id');
    var pEmail = pHeaders.indexOf('email_google');
    for (var i = 1; i < pData.length; i++) {
      var u = String(pData[i][pUnit] || '').trim();
      var em = String(pData[i][pEmail] || '').trim();
      if (u && em && unitFolders[u]) {
        try {
          unitFolders[u].addEditor(em);
        } catch (e) {
          Logger.log('Gagal tambah editor ' + em + ' pada ' + u + ': ' + e.message);
        }
      }
    }
  }
  Logger.log('Selesai membuat pohon folder PPID dan mengisi drive_folder_id.');
}

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
