export const APPS_SCRIPT_CODE_GS = `/**
 * Google Apps Script Web App — Fun Run Ramadhan 2027
 * Mendukung auto-sync real-time (JSON) & auto check-in dari server/browser.
 *
 * Cara Deploy:
 * 1. Klik Deploy -> New deployment (atau Manage deployments -> Edit -> New version)
 * 2. Select type: Web app
 * 3. Execute as: Me
 * 4. Who has access: Anyone  <-- WAJIB agar bisa konek otomatis tanpa login Google
 * 5. Salin URL /exec lalu tempel ke menu Koneksi (atau env APPS_SCRIPT_URL)
 */

const SHEET_NAME = 'Peserta'; // Sesuaikan dengan nama tab Sheet data peserta

function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || 'getparticipants').toLowerCase().trim();
  const callback = params.callback ? String(params.callback).replace(/[^a-zA-Z0-9_.$]/g, '') : '';

  try {
    let result;
    if (action === 'checkin') {
      result = handleCheckIn(params.bib || '');
    } else if (action === 'ping') {
      result = { success: true, status: 'ok', serverTime: new Date().toISOString() };
    } else {
      result = { success: true, participants: getParticipants(), updatedAt: new Date().toISOString() };
    }
    return buildResponse(result, callback);
  } catch (err) {
    return buildResponse({ success: false, message: String(err && err.message || err) }, callback);
  }
}

function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    const action = String(body.action || '').toLowerCase().trim();
    if (action === 'checkin') {
      return buildResponse(handleCheckIn(body.bib || ''), '');
    }
    return buildResponse({ success: true, participants: getParticipants() }, '');
  } catch (err) {
    return buildResponse({ success: false, message: String(err && err.message || err) }, '');
  }
}

function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
}

function findColumnIndex(headers, keywords) {
  const normalized = headers.map(h => String(h || '').toLowerCase().trim());
  for (let k of keywords) {
    const idx = normalized.findIndex(h => h.indexOf(k) !== -1);
    if (idx !== -1) return idx;
  }
  return -1;
}

function getParticipants() {
  const sheet = getSheet();
  const rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];

  const headers = rows[0];
  const idxBib = findColumnIndex(headers, ['bib', 'no bib', 'nomor']);
  const idxNama = findColumnIndex(headers, ['nama', 'name']);
  const idxNip = findColumnIndex(headers, ['nip', 'id pegawai', 'nik']);
  const idxDarurat = findColumnIndex(headers, ['darurat', 'emergency', 'kontak']);
  const idxMedis = findColumnIndex(headers, ['medis', 'kesehatan', 'riwayat']);
  const idxStatus = findColumnIndex(headers, ['status check', 'status', 'kehadiran']);
  const idxWaktu = findColumnIndex(headers, ['waktu check', 'waktu', 'jam', 'timestamp']);
  const idxKategori = findColumnIndex(headers, ['kategori', 'jarak']);
  const idxJersey = findColumnIndex(headers, ['jersey', 'ukuran', 'size']);

  const list = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const bib = idxBib >= 0 ? String(r[idxBib] || '').trim() : '';
    if (!bib) continue;
    list.push({
      bib: bib,
      nama: idxNama >= 0 ? String(r[idxNama] || '').trim() : '-',
      nip: idxNip >= 0 ? String(r[idxNip] || '').trim() : '-',
      darurat: idxDarurat >= 0 ? String(r[idxDarurat] || '').trim() : '-',
      medis: idxMedis >= 0 ? String(r[idxMedis] || '').trim() : 'Tidak ada',
      statusCheckIn: idxStatus >= 0 ? String(r[idxStatus] || 'Belum Check-in').trim() : 'Belum Check-in',
      waktuCheckIn: idxWaktu >= 0 ? formatCellTime(r[idxWaktu]) : '',
      kategori: idxKategori >= 0 ? String(r[idxKategori] || '').trim() : '',
      ukuranJersey: idxJersey >= 0 ? String(r[idxJersey] || '').trim() : ''
    });
  }
  return list;
}

function handleCheckIn(rawBib) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cleanBib = String(rawBib || '').trim().toUpperCase();
    if (!cleanBib) {
      return { success: false, message: 'Nomor BIB kosong.' };
    }

    const sheet = getSheet();
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) {
      return { success: false, message: 'Sheet peserta kosong.' };
    }

    const headers = rows[0];
    const idxBib = findColumnIndex(headers, ['bib', 'no bib', 'nomor']);
    const idxNama = findColumnIndex(headers, ['nama', 'name']);
    const idxNip = findColumnIndex(headers, ['nip', 'id pegawai', 'nik']);
    const idxDarurat = findColumnIndex(headers, ['darurat', 'emergency', 'kontak']);
    const idxMedis = findColumnIndex(headers, ['medis', 'kesehatan', 'riwayat']);
    const idxStatus = findColumnIndex(headers, ['status check', 'status', 'kehadiran']);
    const idxWaktu = findColumnIndex(headers, ['waktu check', 'waktu', 'jam', 'timestamp']);

    for (let i = 1; i < rows.length; i++) {
      const rowBib = idxBib >= 0 ? String(rows[i][idxBib] || '').trim().toUpperCase() : '';
      if (rowBib === cleanBib) {
        const currentStatus = idxStatus >= 0 ? String(rows[i][idxStatus] || '') : '';
        const alreadyCheckedIn = currentStatus.toLowerCase().indexOf('sudah') !== -1;
        let waktu = idxWaktu >= 0 ? formatCellTime(rows[i][idxWaktu]) : '';

        if (!alreadyCheckedIn) {
          waktu = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'dd/MM/yyyy HH:mm:ss');
          if (idxStatus >= 0) sheet.getRange(i + 1, idxStatus + 1).setValue('Sudah Check-in');
          if (idxWaktu >= 0) sheet.getRange(i + 1, idxWaktu + 1).setValue(waktu);
          SpreadsheetApp.flush();
        }

        return {
          success: true,
          alreadyCheckedIn: alreadyCheckedIn,
          participant: {
            bib: String(rows[i][idxBib] || cleanBib).trim(),
            nama: idxNama >= 0 ? String(rows[i][idxNama] || '-').trim() : '-',
            nip: idxNip >= 0 ? String(rows[i][idxNip] || '-').trim() : '-',
            darurat: idxDarurat >= 0 ? String(rows[i][idxDarurat] || '-').trim() : '-',
            medis: idxMedis >= 0 ? String(rows[i][idxMedis] || 'Tidak ada').trim() : 'Tidak ada',
            statusCheckIn: 'Sudah Check-in',
            waktuCheckIn: waktu
          }
        };
      }
    }

    return { success: false, notFound: true, message: 'BIB ' + cleanBib + ' tidak ditemukan di Spreadsheet.' };
  } finally {
    lock.releaseLock();
  }
}

function formatCellTime(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone() || 'Asia/Jakarta', 'dd/MM/yyyy HH:mm:ss');
  }
  return String(val).trim();
}

function buildResponse(obj, callback) {
  const json = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}`;
