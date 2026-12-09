import { getGoogleAccessToken, ServiceAccountCredentials } from './googleAuth';
import { cellValue, columnLetter, mapRowByHeaders, rowsToObjects } from './sheetMapping';

const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];
const MAX_ROWS = 5000;

export class SheetsClient {
  private readonly headerCache = new Map<string, string[]>();

  constructor(
    private readonly creds: ServiceAccountCredentials,
    private readonly spreadsheetId: string
  ) {}

  private async fetchWithRetry(url: string, init: RequestInit, retries = 3): Promise<Response> {
    const token = await getGoogleAccessToken(this.creds, SHEETS_SCOPES);
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const resp = await fetch(url, {
          ...init,
          headers: {
            ...(init.headers || {}),
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          }
        });
        if (resp.status !== 429 && resp.status < 500) {
          return resp;
        }
        lastError = new Error(`Sheets API HTTP ${resp.status}`);
      } catch (err) {
        lastError = err;
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
      }
    }
    throw new Error(`Sheets API gagal setelah ${retries + 1} percobaan: ${String(lastError)}`);
  }

  /**
   * Membaca beberapa tab sekaligus (batchGet) dan memetakan berdasarkan NAMA HEADER.
   */
  async batchReadTabs(tabNames: string[]): Promise<Record<string, Record<string, string>[]>> {
    const ranges = tabNames.map((t) => `ranges=${encodeURIComponent(`${t}!A1:AZ${MAX_ROWS}`)}`).join('&');
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values:batchGet?${ranges}`;
    const resp = await this.fetchWithRetry(url, { method: 'GET' });
    if (!resp.ok) {
      throw new Error(`Sheets batchGet error (${resp.status}): ${await resp.text()}`);
    }
    const json = (await resp.json()) as {
      valueRanges: Array<{ range: string; values?: string[][] }>;
    };

    const result: Record<string, Record<string, string>[]> = {};
    json.valueRanges.forEach((vr, idx) => {
      const tab = tabNames[idx];
      result[tab] = rowsToObjects(vr.values || []);
    });
    return result;
  }

  async readTab(tabName: string): Promise<{ headers: string[]; rows: string[][] }> {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${encodeURIComponent(
      `${tabName}!A1:AZ${MAX_ROWS}`
    )}`;
    const resp = await this.fetchWithRetry(url, { method: 'GET' });
    if (!resp.ok) {
      throw new Error(`Sheets read error (${resp.status}): ${await resp.text()}`);
    }
    const json = (await resp.json()) as { values?: string[][] };
    const values = json.values || [];
    const headers = (values[0] || []).map((h) => String(h ?? '').trim());
    return { headers, rows: values.slice(1) };
  }

  async getHeaders(tabName: string): Promise<string[]> {
    const cached = this.headerCache.get(tabName);
    if (cached) return cached;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${encodeURIComponent(
      `${tabName}!A1:AZ1`
    )}`;
    const resp = await this.fetchWithRetry(url, { method: 'GET' });
    if (!resp.ok) {
      throw new Error(`Sheets header error (${resp.status}): ${await resp.text()}`);
    }
    const json = (await resp.json()) as { values?: string[][] };
    const headers = (json.values?.[0] || []).map((h) => String(h ?? '').trim());
    this.headerCache.set(tabName, headers);
    return headers;
  }

  private async batchUpdate(data: Array<{ range: string; values: string[][] }>): Promise<void> {
    if (!data.length) return;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values:batchUpdate`;
    const resp = await this.fetchWithRetry(url, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data })
    });
    if (!resp.ok) {
      throw new Error(`Sheets batchUpdate error (${resp.status}): ${await resp.text()}`);
    }
  }

  /**
   * Upsert berdasarkan kolom kunci. Hanya menulis kolom yang diberikan,
   * sehingga kolom milik penulis lain tidak tertimpa (PLAN §5.2).
   */
  async upsertByKey(
    tabName: string,
    keyHeader: string,
    rows: Array<Record<string, unknown>>
  ): Promise<{ updated: number; appended: number }> {
    if (!rows.length) return { updated: 0, appended: 0 };
    const { headers, rows: dataRows } = await this.readTab(tabName);
    if (!headers.includes(keyHeader)) {
      throw new Error(`Kolom kunci "${keyHeader}" tidak ada di tab ${tabName}`);
    }
    const keyIndex = headers.indexOf(keyHeader);
    const rowNumberByKey = new Map<string, number>();
    dataRows.forEach((row, idx) => {
      const key = String(row[keyIndex] ?? '').trim();
      if (key) rowNumberByKey.set(key, idx + 2);
    });

    const updates: Array<{ range: string; values: string[][] }> = [];
    const toAppend: Array<Record<string, unknown>> = [];
    let updated = 0;

    for (const row of rows) {
      const key = cellValue(row[keyHeader]).trim();
      if (!key) continue;
      const rowNumber = rowNumberByKey.get(key);
      if (!rowNumber) {
        toAppend.push(row);
        continue;
      }
      for (const [field, value] of Object.entries(row)) {
        if (field === keyHeader || value === undefined) continue;
        const col = headers.indexOf(field);
        if (col < 0) continue;
        updates.push({
          range: `${tabName}!${columnLetter(col)}${rowNumber}`,
          values: [[cellValue(value)]]
        });
      }
      updated++;
    }

    await this.batchUpdate(updates);
    const appended = toAppend.length ? await this.appendObjects(tabName, toAppend, headers) : 0;
    return { updated, appended };
  }

  async appendObjects(
    tabName: string,
    rows: Array<Record<string, unknown>>,
    knownHeaders?: string[]
  ): Promise<number> {
    if (!rows.length) return 0;
    const headers = knownHeaders || (await this.getHeaders(tabName));
    const values = rows.map((row) => mapRowByHeaders(headers, row));
    await this.appendRows(tabName, values);
    return rows.length;
  }

  async appendRows(tabName: string, values: unknown[][]): Promise<void> {
    if (values.length === 0) return;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${encodeURIComponent(
      `${tabName}!A1`
    )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const resp = await this.fetchWithRetry(url, {
      method: 'POST',
      body: JSON.stringify({ values })
    });
    if (!resp.ok) {
      throw new Error(`Sheets append error (${resp.status}): ${await resp.text()}`);
    }
  }

  async overwriteTab(tabName: string, headers: string[], rows: unknown[][]): Promise<void> {
    const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${encodeURIComponent(
      `${tabName}!A1:AZ${MAX_ROWS}`
    )}:clear`;
    await this.fetchWithRetry(clearUrl, { method: 'POST', body: '{}' });

    const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${encodeURIComponent(
      `${tabName}!A1`
    )}?valueInputOption=USER_ENTERED`;
    const resp = await this.fetchWithRetry(updateUrl, {
      method: 'PUT',
      body: JSON.stringify({ values: [headers, ...rows] })
    });
    if (!resp.ok) {
      throw new Error(`Sheets overwrite error (${resp.status}): ${await resp.text()}`);
    }
  }
}
