import { jsPDF } from 'jspdf';
import type { CopilotChart } from '../../types';
import { drawKpiStrip, drawVectorChart } from './pdfCharts';
import { drawStyledPdfTable } from './pdfMarkdown';
import {
  drawCoverBanner,
  drawPageFooters,
  formatCompactNumber,
  PDF_COLORS,
  PdfCursor,
  sanitizePdfText,
  setText,
  slugifyPdfName,
} from './pdfTheme';

export interface BulkDatasetPdfPayload {
  dataset: string;
  exportedAtUtc: string;
  role: string;
  rowCount: number;
  columns: string[];
  rows: string[][];
}

const CATEGORICAL_HINT_RE =
  /(?:status|department|dept|role|gender|urgency|shift|provider|insurance|blood|type|country|state|category)/i;

function formatColumnHeader(col: string): string {
  return String(col ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

function formatSafeTimestamp(iso: string | null | undefined): string {
  if (!iso) return new Date().toLocaleString();
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? new Date().toLocaleString() : parsed.toLocaleString();
}

function buildAutoCharts(columns: string[], rows: string[][]): CopilotChart[] {
  if (rows.length === 0) return [];
  const charts: CopilotChart[] = [];

  // Pick up to 2 meaningful categorical columns (2..12 distinct values) for distribution charts
  const candidates = columns
    .map((col, idx) => ({ col, idx }))
    .filter(({ col }) => CATEGORICAL_HINT_RE.test(col));

  for (const { col, idx } of candidates) {
    if (charts.length >= 2) break;
    const counts = new Map<string, number>();
    for (const row of rows) {
      const raw = String(row[idx] ?? '').trim();
      const label = raw || 'Unspecified';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    if (counts.size < 2 || counts.size > 12) continue;

    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const pretty = formatColumnHeader(col);
    charts.push({
      title: `Breakdown by ${pretty}`,
      type: sorted.length <= 6 ? 'pie' : 'bar',
      subtitle: `${rows.length.toLocaleString()} records across ${sorted.length} categories`,
      labels: sorted.map(([k]) => k),
      values: sorted.map(([, v]) => v),
      unit: 'rows',
    });
  }

  return charts;
}

function buildDatasetKpis(payload: BulkDatasetPdfPayload): Array<{ label: string; value: string }> {
  const columns = Array.isArray(payload.columns) ? payload.columns : [];
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const total = Number.isFinite(payload.rowCount) ? payload.rowCount : rows.length;
  const kpis: Array<{ label: string; value: string }> = [
    { label: 'Total Records', value: formatCompactNumber(total) },
    { label: 'Columns', value: `${columns.length}` },
  ];

  // Add Active / Approved / Present count if such a column exists
  const activeIdx = columns.findIndex((c) => /^isactive$/i.test(c));
  const statusIdx = columns.findIndex((c) => /^status$/i.test(c));
  const deptIdx = columns.findIndex((c) => /department|dept/i.test(c));

  if (activeIdx >= 0 && rows.length > 0) {
    const activeCount = rows.filter((r) => String(r[activeIdx] ?? '').toLowerCase() === 'true').length;
    kpis.push({ label: 'Active', value: `${activeCount}/${rows.length}` });
  } else if (statusIdx >= 0 && rows.length > 0) {
    const distinct = new Set(rows.map((r) => String(r[statusIdx] ?? '').trim()).filter(Boolean));
    kpis.push({ label: 'Statuses', value: `${distinct.size}` });
  }

  if (deptIdx >= 0 && rows.length > 0) {
    const depts = new Set(rows.map((r) => String(r[deptIdx] ?? '').trim()).filter(Boolean));
    kpis.push({ label: 'Departments', value: `${depts.size}` });
  } else {
    kpis.push({ label: 'Exported Role', value: sanitizePdfText(payload.role || 'User', true) });
  }

  return kpis.slice(0, 4);
}

/**
 * Generates an executive-grade PDF export for bulk datasets with KPI summary cards,
 * auto-generated vector distribution charts (pie/donut & bar), repeating-header tables,
 * and Page X of Y footers.
 */
export function createRichBulkDatasetPdfDoc(payload: BulkDatasetPdfPayload): {
  doc: jsPDF;
  filename: string;
} {
  const columns = Array.isArray(payload.columns) ? payload.columns : [];
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const landscape = columns.length > 6;
  const doc = new jsPDF({
    orientation: landscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const cursor = new PdfCursor(doc, 36, 44);
  const datasetLabel = sanitizePdfText(formatColumnHeader(payload.dataset || 'Dataset'), true) || 'Dataset';
  const rowCountLabel = (Number.isFinite(payload.rowCount) ? payload.rowCount : rows.length).toLocaleString();
  const formattedTime = formatSafeTimestamp(payload.exportedAtUtc);
  const roleLabel = sanitizePdfText(payload.role || 'User', true);

  drawCoverBanner(cursor, 'SmarterHealth Analytics & Export', `${datasetLabel} (${rowCountLabel} records)`);

  doc.setFontSize(8.2);
  setText(doc, PDF_COLORS.inkMuted);
  doc.text(`Exported by ${roleLabel} · ${formattedTime}`, cursor.margin, cursor.y);
  cursor.y += 14;

  // KPI Overview Strip
  drawKpiStrip(cursor, buildDatasetKpis(payload));

  // Auto-generated distribution charts (donut/pie & bar)
  const autoCharts = buildAutoCharts(columns, rows);
  if (autoCharts.length > 0) {
    cursor.drawSectionTitle('Distribution Insights');
    for (const chart of autoCharts) {
      drawVectorChart(cursor, chart);
    }
  }

  // Full styled data table with repeating headers
  const visibleColCount = Math.min(columns.length, landscape ? 10 : 7);
  if (visibleColCount === 0) {
    cursor.drawSectionTitle('Records');
    doc.setFontSize(9);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text('No columns available for this export.', cursor.margin, cursor.y);
  } else {
    if (columns.length > visibleColCount) {
      cursor.ensureSpace(18);
      doc.setFontSize(7.8);
      setText(doc, PDF_COLORS.inkMuted);
      doc.text(
        `Showing first ${visibleColCount} of ${columns.length} columns for print readability. Export Excel (.xlsx) or CSV for all columns.`,
        cursor.margin,
        cursor.y
      );
      cursor.y += 12;
    }

    const headers = columns.slice(0, visibleColCount).map(formatColumnHeader);
    const trimmedRows = rows.map((r) => {
      const arr = Array.isArray(r) ? r : [];
      return Array.from({ length: visibleColCount }, (_, ci) => String(arr[ci] ?? ''));
    });

    drawStyledPdfTable(cursor, headers, trimmedRows, {
      title: `${datasetLabel} Records`,
      maxRows: 500,
    });
  }

  drawPageFooters(doc, `${datasetLabel} Export`, cursor.margin);

  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const filename = `${slugifyPdfName(payload.dataset || 'dataset')}-export-${stamp}.pdf`;
  return { doc, filename };
}
