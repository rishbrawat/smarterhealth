import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { escapeCsvCell } from '../../../../shared/utils/csvExport';
import { compareTableCells, parseCsv } from '../../utils/csvParser';

interface CsvTableRendererProps {
  /** Structured table data (preferred when available). */
  columns?: string[];
  rows?: string[][];
  /** Raw CSV/TSV/semicolon text (parsed when `columns` are not passed). */
  csvText?: string;
  delimiter?: string;
  title?: string;
  compact?: boolean;
  pageSize?: number;
  maxBodyHeightClass?: string;
  showDownload?: boolean;
  showCopy?: boolean;
  /** Shows a warning banner when input text was clipped before parsing (e.g. large attachment). */
  inputTruncated?: boolean;
}

type SortDirection = 'asc' | 'desc';

function slugifyFilename(title: string | undefined): string {
  return (
    String(title ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'table-data'
  );
}

function buildSafeCsv(columns: string[], rows: string[][]): string {
  const headerLine = columns.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) =>
    Array.from({ length: columns.length }, (_, ci) => escapeCsvCell(row[ci] ?? '')).join(',')
  );
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

export function CsvTableRenderer({
  columns: structuredColumns,
  rows: structuredRows,
  csvText,
  delimiter,
  title,
  compact = false,
  pageSize = 25,
  maxBodyHeightClass = 'max-h-72',
  showDownload = true,
  showCopy = true,
  inputTruncated = false,
}: CsvTableRendererProps) {
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(0);
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => {
    if (structuredColumns && structuredColumns.length > 0) {
      const colCount = structuredColumns.length;
      const normalizedRows = (structuredRows ?? []).map((r) =>
        Array.from({ length: colCount }, (_, ci) => String(r[ci] ?? ''))
      );
      return {
        columns: structuredColumns.map((c, idx) => String(c ?? '').trim() || `Column ${idx + 1}`),
        rows: normalizedRows,
        totalRows: normalizedRows.length,
        truncated: false,
      };
    }
    return parseCsv(csvText ?? '', { delimiter });
  }, [structuredColumns, structuredRows, csvText, delimiter]);

  const filteredAndSortedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? parsed.rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(q)))
      : parsed.rows;

    if (sortCol === null) return filtered;

    return [...filtered].sort((a, b) => {
      const cmp = compareTableCells(a[sortCol] ?? '', b[sortCol] ?? '');
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [parsed.rows, search, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = filteredAndSortedRows.slice(
    safePage * pageSize,
    safePage * pageSize + pageSize
  );

  function handleSort(colIndex: number) {
    setPage(0);
    if (sortCol !== colIndex) {
      setSortCol(colIndex);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
      setSortDir('asc');
    }
  }

  async function handleCopyCsv() {
    try {
      const csv = buildSafeCsv(parsed.columns, filteredAndSortedRows);
      await navigator.clipboard.writeText(csv.replace(/^\uFEFF/, ''));
      setCopied(true);
      toast.success('CSV copied to clipboard.');
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Unable to copy CSV.');
    }
  }

  function handleDownloadCsv() {
    try {
      const csv = buildSafeCsv(parsed.columns, filteredAndSortedRows);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${slugifyFilename(title)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('CSV downloaded.');
    } catch {
      toast.error('Failed to download CSV.');
    }
  }

  if (parsed.columns.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--rule)] bg-[var(--surface)] px-3.5 py-4 text-xs text-[var(--ink-muted)]">
        No tabular CSV data found to display.
      </div>
    );
  }

  const showToolbarSearch = parsed.rows.length > 5 || search.length > 0;

  return (
    <div className="rounded-lg border border-[var(--rule)] overflow-hidden bg-[var(--surface)]">
      {/* Header Bar */}
      <div className="px-3 py-2 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Table2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="text-[12px] font-semibold text-[var(--ink)] truncate">
            {title || 'Data Table'}
          </span>
          <span className="text-[10px] font-mono text-[var(--ink-muted)] shrink-0">
            {search.trim()
              ? `${filteredAndSortedRows.length}/${parsed.rows.length} rows`
              : `${parsed.totalRows} row${parsed.totalRows === 1 ? '' : 's'}`}
            {' · '}
            {parsed.columns.length} col{parsed.columns.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {showToolbarSearch && (
            <div className="relative">
              <Search className="w-3 h-3 text-[var(--ink-muted)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Filter…"
                aria-label="Filter table rows"
                className={`h-6 pl-6 pr-6 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)] ${
                  compact ? 'w-28' : 'w-36'
                }`}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(0);
                  }}
                  aria-label="Clear table filter"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {showCopy && (
            <button
              type="button"
              onClick={() => void handleCopyCsv()}
              title="Copy CSV"
              aria-label="Copy CSV"
              className="h-6 px-1.5 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[10.5px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              {!compact && <span>{copied ? 'Copied' : 'Copy'}</span>}
            </button>
          )}

          {showDownload && (
            <button
              type="button"
              onClick={handleDownloadCsv}
              title="Download CSV"
              aria-label="Download CSV"
              className="h-6 px-1.5 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[10.5px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
            >
              <Download className="w-3 h-3" />
              {!compact && <span>CSV</span>}
            </button>
          )}
        </div>
      </div>

      {(parsed.truncated || inputTruncated) && (
        <div className="px-3 py-1.5 border-b border-[var(--rule)] bg-amber-500/10 text-[10.5px] text-amber-700 dark:text-amber-300">
          {inputTruncated
            ? 'Showing a preview of the first 30,000 characters of this file.'
            : `Showing first ${parsed.rows.length.toLocaleString()} of ${parsed.totalRows.toLocaleString()} rows for performance.`}
        </div>
      )}

      {/* Table Body */}
      <div className={`overflow-x-auto overflow-y-auto ${maxBodyHeightClass}`}>
        <table className="w-full text-left text-[12px] border-collapse">
          <thead className="sticky top-0 z-[1] bg-[var(--canvas)] text-[var(--ink-muted)] border-b border-[var(--rule)]">
            <tr>
              {parsed.columns.map((col, ci) => {
                const isSorted = sortCol === ci;
                return (
                  <th key={ci} className="p-0 font-medium whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort(ci)}
                      className="w-full px-3 py-2 inline-flex items-center justify-between gap-1.5 text-left hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors"
                    >
                      <span>{col}</span>
                      {isSorted ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 text-[var(--accent)] shrink-0" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-[var(--accent)] shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rule)]">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={parsed.columns.length}
                  className="px-3 py-4 text-center text-[11.5px] text-[var(--ink-muted)]"
                >
                  {search.trim() ? 'No rows match your filter.' : 'No rows available.'}
                </td>
              </tr>
            ) : (
              visibleRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-[var(--surface-hover)]/60 transition-colors">
                  {parsed.columns.map((_, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-1.5 text-[var(--ink-secondary)] whitespace-nowrap"
                    >
                      {row[ci] ?? ''}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="px-3 py-1.5 border-t border-[var(--rule)] bg-[var(--canvas)]/60 flex items-center justify-between text-[10.5px] text-[var(--ink-muted)]">
          <span>
            Rows {safePage * pageSize + 1}–
            {Math.min((safePage + 1) * pageSize, filteredAndSortedRows.length)} of{' '}
            {filteredAndSortedRows.length}
          </span>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              aria-label="Previous page"
              className="p-0.5 rounded border border-[var(--rule)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 font-mono">
              {safePage + 1}/{totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              aria-label="Next page"
              className="p-0.5 rounded border border-[var(--rule)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
