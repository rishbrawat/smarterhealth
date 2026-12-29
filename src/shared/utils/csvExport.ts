export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escapes a single CSV cell with formula-injection protection and RFC 4180 quoting.
 * - `null` / `undefined` and non-finite numbers become `''`.
 * - Valid `Date` values serialize as ISO-8601 strings; invalid dates become `''`.
 * - Booleans serialize as `'true'` / `'false'`.
 * - Finite numbers (including negatives) serialize verbatim to preserve spreadsheet numeric types.
 * - String values beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`.
 * - Values containing `"`, `,`, `\r`, or `\n` are wrapped in double quotes with internal quotes doubled.
 */
export function escapeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? '' : raw.toISOString();
  }
  if (typeof raw === 'boolean') {
    return raw ? 'true' : 'false';
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : '';
  }

  let text = String(raw);
  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function downloadCsv<T>(filenamePrefix: string, columns: CsvColumn<T>[], rows: T[]): void {
  const headerLine = columns.map((col) => escapeCsvCell(col.header)).join(',');
  const bodyLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(col.value(row))).join(',')
  );

  const csvContent = `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function fetchAllPages<T>(
  fetchPage: (pageNumber: number) => Promise<{ items: T[]; totalPages: number }>
): Promise<T[]> {
  const first = await fetchPage(1);
  if (first.totalPages <= 1) return first.items;

  const rest = await Promise.all(
    Array.from({ length: first.totalPages - 1 }, (_, i) => fetchPage(i + 2))
  );
  return [first, ...rest].flatMap((page) => page.items);
}
