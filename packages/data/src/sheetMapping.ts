/** Utilitas pemetaan Google Sheet berbasis NAMA HEADER (PLAN §5.1). */

export function columnLetter(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let out = '';
  while (true) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
    if (n < 0) break;
  }
  return out;
}

export function rowsToObjects(rows: string[][]): Record<string, string>[] {
  if (!rows.length) return [];
  const headers = rows[0].map((h) => String(h ?? '').trim());
  return rows.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = row[i] === undefined || row[i] === null ? '' : String(row[i]);
    });
    return obj;
  });
}

export function cellValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

export function mapRowByHeaders(headers: string[], row: Record<string, unknown>): string[] {
  return headers.map((h) => cellValue(row[h]));
}
