export interface ParsedCsv {
  columns: string[];
  rows: string[][];
  delimiter: string;
  totalRows: number;
  truncated: boolean;
}

export interface ParseCsvOptions {
  delimiter?: string;
  hasHeader?: boolean;
  maxRows?: number;
}

const DEFAULT_MAX_ROWS = 5000;
const CANDIDATE_DELIMITERS = [',', '\t', ';'] as const;

/**
 * Splits a single sample line into unquoted delimiter counts so we can detect
 * comma vs tab vs semicolon CSVs without getting fooled by commas inside quotes.
 */
function countDelimiterOutsideQuotes(line: string, delimiter: string): number {
  let count = 0;
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      count++;
    }
  }
  return count;
}

export function detectCsvDelimiter(input: string): string {
  const cleaned = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const sampleLines = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 8);

  if (sampleLines.length === 0) return ',';

  let bestDelimiter = ',';
  let bestScore = -1;

  for (const delimiter of CANDIDATE_DELIMITERS) {
    const counts = sampleLines.map((line) => countDelimiterOutsideQuotes(line, delimiter));
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;

    const first = counts[0];
    const consistent = first > 0 && counts.every((c) => c === first);
    const total = counts.reduce((sum, c) => sum + c, 0);
    const score = (consistent ? 1000 : 0) + nonZero.length * 10 + total;

    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delimiter;
    }
  }

  return bestDelimiter;
}

/**
 * Parses RFC-4180 CSV/TSV/semicolon-delimited text into normalized header + row arrays.
 * Handles UTF-8 BOM, quoted fields, escaped quotes (""), embedded newlines, and ragged rows.
 */
export function parseCsv(input: string, options: ParseCsvOptions = {}): ParsedCsv {
  const raw = String(input ?? '').replace(/^\uFEFF/, '');
  if (!raw.trim()) {
    return {
      columns: [],
      rows: [],
      delimiter: options.delimiter ?? ',',
      totalRows: 0,
      truncated: false,
    };
  }

  const delimiter = options.delimiter || detectCsvDelimiter(raw);
  const hasHeader = options.hasHeader ?? true;
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;

  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const pushField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };

  const pushRow = () => {
    // Ignore completely blank trailing/spacer records
    if (row.length === 1 && row[0].trim() === '' && !fieldStarted) {
      row = [];
      return;
    }
    records.push(row);
    row = [];
  };

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldStarted && field.length === 0) {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }

    if (ch === delimiter) {
      pushField();
      continue;
    }

    if (ch === '\r') {
      pushField();
      pushRow();
      if (raw[i + 1] === '\n') i++;
      continue;
    }

    if (ch === '\n') {
      pushField();
      pushRow();
      continue;
    }

    field += ch;
    fieldStarted = true;
  }

  if (field.length > 0 || fieldStarted || row.length > 0) {
    pushField();
    pushRow();
  }

  // Filter out empty trailing records that had whitespace-only single cells
  const nonEmptyRecords = records.filter(
    (rec) => !(rec.length === 1 && rec[0].trim() === '')
  );

  if (nonEmptyRecords.length === 0) {
    return {
      columns: [],
      rows: [],
      delimiter,
      totalRows: 0,
      truncated: false,
    };
  }

  let colCount = 0;
  for (const rec of nonEmptyRecords) {
    if (rec.length > colCount) colCount = rec.length;
  }

  let columns: string[];
  let bodySource: string[][];

  if (hasHeader) {
    const headerRow = nonEmptyRecords[0];
    columns = Array.from({ length: colCount }, (_, idx) => {
      const value = (headerRow[idx] ?? '').trim();
      return value || `Column ${idx + 1}`;
    });
    bodySource = nonEmptyRecords.slice(1);
  } else {
    columns = Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);
    bodySource = nonEmptyRecords;
  }

  const totalRows = bodySource.length;
  const truncated = totalRows > maxRows;
  const limited = truncated ? bodySource.slice(0, maxRows) : bodySource;
  const rows = limited.map((rec) =>
    Array.from({ length: colCount }, (_, idx) => rec[idx] ?? '')
  );

  return {
    columns,
    rows,
    delimiter,
    totalRows,
    truncated,
  };
}

/**
 * Heuristic check for whether a raw text block looks like valid tabular CSV/TSV data.
 */
export function looksLikeCsv(text: string): boolean {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return false;
  const parsed = parseCsv(trimmed, { maxRows: 10 });
  return parsed.columns.length >= 2 && parsed.rows.length >= 1;
}

/**
 * Compares two table cell values numerically when both look like numbers or formatted currency/percents.
 */
export function compareTableCells(a: string, b: string): number {
  const normA = a.trim();
  const normB = b.trim();
  if (normA === normB) return 0;
  if (!normA) return 1;
  if (!normB) return -1;

  const numPattern = /^[$€£¥+\-\s]*\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$/;
  const cleanNum = (v: string) =>
    Number(v.replace(/[$€£¥,\s%]/g, ''));

  const aIsNum = (numPattern.test(normA) || /^[+-]?\d+(?:\.\d+)?$/.test(normA)) && !Number.isNaN(cleanNum(normA));
  const bIsNum = (numPattern.test(normB) || /^[+-]?\d+(?:\.\d+)?$/.test(normB)) && !Number.isNaN(cleanNum(normB));

  if (aIsNum && bIsNum) {
    return cleanNum(normA) - cleanNum(normB);
  }

  return normA.localeCompare(normB, undefined, { numeric: true, sensitivity: 'base' });
}
