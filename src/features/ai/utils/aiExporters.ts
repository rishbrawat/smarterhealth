import { jsPDF } from 'jspdf';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import type { CopilotResponse } from '../types';

const EXCEL_MAX_CELL_LENGTH = 32767;
const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PLAIN_NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;

function slugify(title: string | null | undefined): string {
  return (
    String(title ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/g, '') || 'smarterhealth-report'
  );
}

/**
 * Normalizes characters that jsPDF's built-in Helvetica (WinAnsi) font cannot render cleanly,
 * while preserving readable punctuation, line breaks, and standard Latin-1 characters.
 */
function sanitizePdfText(value: unknown, singleLine = false): string {
  let text = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[→⇒➔]/g, '->')
    .replace(/[←⇐]/g, '<-')
    .replace(/[✓✔]/g, '[OK]')
    .replace(/[✕✖✗]/g, '[X]')
    .replace(/₹/g, 'INR ')
    .replace(/[≥]/g, '>=')
    .replace(/[≤]/g, '<=')
    .replace(/[≠]/g, '!=');
  if (singleLine) {
    text = text.replace(/\s+/g, ' ').trim();
  }
  return text;
}

function truncateExcelCell(value: unknown): string | number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value ?? '');
  return text.length > EXCEL_MAX_CELL_LENGTH
    ? `${text.slice(0, EXCEL_MAX_CELL_LENGTH - 1)}…`
    : text;
}

function uniqueSheetName(raw: string | null | undefined, fallback: string, used: Set<string>): string {
  const cleaned = String(raw ?? '')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^'+|'+$/g, '')
    .trim();
  const base = (cleaned || fallback).slice(0, 31).replace(/'+$/g, '').trim() || fallback;

  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    candidate = `${base.slice(0, Math.max(1, 31 - tag.length)).trimEnd()}${tag}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (
    typeof value !== 'number' &&
    CSV_FORMULA_PREFIX.test(text) &&
    !PLAIN_NUMBER_PATTERN.test(text.trim())
  ) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function maxFinite(values: number[]): number {
  let max = 1;
  for (const v of values) {
    if (Number.isFinite(v) && v > max) {
      max = v;
    }
  }
  return max;
}

function formatSafeTimestamp(iso: string | null | undefined): string {
  if (!iso) return new Date().toLocaleString();
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? new Date().toLocaleString() : parsed.toLocaleString();
}

export function exportCopilotPdf(res: CopilotResponse): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;
  const sources = Array.isArray(res.sources) ? res.sources : [];
  const charts = Array.isArray(res.charts) ? res.charts : [];
  const slides = Array.isArray(res.slides) ? res.slides : [];
  const titleText = sanitizePdfText(res.reportTitle || 'Scopilot Report', true) || 'Scopilot Report';

  // Header banner sized cleanly for wrapped long titles
  doc.setFontSize(17);
  const wrappedTitle = (doc.splitTextToSize(titleText, contentWidth) as string[]).slice(0, 3);
  const headerHeight = Math.max(74, 48 + wrappedTitle.length * 20);
  doc.setFillColor(18, 59, 44);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');
  doc.setTextColor(210, 228, 220);
  doc.setFontSize(10);
  doc.text('SMARTERHEALTH SCOPILOT REPORT', margin, 28);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  wrappedTitle.forEach((line, idx) => {
    doc.text(line, margin, 52 + idx * 20);
  });

  let y = headerHeight + 24;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 44) {
      doc.addPage();
      y = 48;
    }
  };

  // Sources line (wrapped for long lists)
  doc.setTextColor(80, 90, 86);
  doc.setFontSize(9);
  const sourcesRaw =
    sources.length > 0
      ? `Sources: ${sources.map((s) => `${sanitizePdfText(s.label, true)} (${s.count})`).join(' · ')}`
      : `Generated ${new Date().toLocaleDateString()}`;
  const sourceLines = doc.splitTextToSize(sourcesRaw, contentWidth) as string[];
  for (const line of sourceLines) {
    ensureSpace(12);
    doc.text(line, margin, y);
    y += 12;
  }
  y += 10;

  // Executive Summary
  ensureSpace(32);
  doc.setTextColor(20, 28, 25);
  doc.setFontSize(12);
  doc.text('Summary', margin, y);
  y += 16;

  doc.setFontSize(10);
  doc.setTextColor(45, 52, 49);
  const summaryBody = sanitizePdfText(res.reply).trim() || 'No summary text provided.';
  const replyLines = doc.splitTextToSize(summaryBody, contentWidth) as string[];
  for (const line of replyLines) {
    ensureSpace(14);
    doc.text(line, margin, y);
    y += 14;
  }
  y += 12;

  // Charts as structured numeric bars inside PDF
  for (const chart of charts) {
    ensureSpace(56);
    doc.setTextColor(20, 28, 25);
    doc.setFontSize(11);
    const chartTitleLines = doc.splitTextToSize(
      sanitizePdfText(chart.title || 'Chart', true),
      contentWidth
    ) as string[];
    for (const line of chartTitleLines) {
      ensureSpace(14);
      doc.text(line, margin, y);
      y += 14;
    }

    const labels = Array.isArray(chart.labels) ? chart.labels : [];
    const values = Array.isArray(chart.values) ? chart.values : [];
    const count = Math.min(labels.length, values.length);
    if (count === 0) {
      ensureSpace(16);
      doc.setFontSize(9);
      doc.setTextColor(100, 110, 106);
      doc.text('No data points available.', margin, y);
      y += 20;
      continue;
    }

    const numericValues = values.slice(0, count).map((v) => (Number.isFinite(v) ? v : 0));
    const maxVal = maxFinite(numericValues);
    const maxBarWidth = Math.max(40, contentWidth - 210);
    doc.setFontSize(9);
    for (let i = 0; i < count; i++) {
      ensureSpace(18);
      const label = sanitizePdfText(labels[i], true).slice(0, 26);
      const val = numericValues[i];
      const barWidth = val > 0 ? Math.max(4, (val / maxVal) * maxBarWidth) : 0;
      doc.setTextColor(60, 70, 66);
      doc.text(label, margin, y);
      if (barWidth > 0) {
        doc.setFillColor(31, 111, 84);
        doc.rect(margin + 140, y - 8, barWidth, 10, 'F');
      }
      doc.setTextColor(20, 28, 25);
      const valueText = `${val}${chart.unit ? ` ${sanitizePdfText(chart.unit, true)}` : ''}`;
      doc.text(valueText, margin + 146 + barWidth, y);
      y += 16;
    }
    y += 10;
  }

  // Table
  if (res.table && Array.isArray(res.table.columns) && res.table.columns.length > 0) {
    ensureSpace(60);
    doc.setTextColor(20, 28, 25);
    doc.setFontSize(11);
    const tableTitleLines = doc.splitTextToSize(
      sanitizePdfText(res.table.title || 'Data Table', true),
      contentWidth
    ) as string[];
    for (const line of tableTitleLines) {
      ensureSpace(14);
      doc.text(line, margin, y);
      y += 14;
    }
    y += 2;

    const columns = res.table.columns;
    const rows = Array.isArray(res.table.rows) ? res.table.rows : [];
    const colCount = columns.length;
    const colWidth = contentWidth / colCount;
    const maxChars = Math.max(6, Math.floor((colWidth - 8) / 4.4));

    doc.setFillColor(235, 240, 237);
    doc.rect(margin, y - 10, contentWidth, 18, 'F');
    doc.setFontSize(8.5);
    doc.setTextColor(20, 28, 25);
    columns.forEach((col, i) => {
      doc.text(sanitizePdfText(col, true).slice(0, maxChars), margin + i * colWidth + 4, y + 2);
    });
    y += 16;

    if (rows.length === 0) {
      ensureSpace(16);
      doc.setFontSize(8.5);
      doc.setTextColor(100, 110, 106);
      doc.text('No rows available.', margin + 4, y);
      y += 16;
    } else {
      const maxPdfRows = 30;
      for (const rawRow of rows.slice(0, maxPdfRows)) {
        ensureSpace(16);
        const row = Array.isArray(rawRow) ? rawRow : [];
        doc.setTextColor(50, 58, 55);
        for (let i = 0; i < colCount; i++) {
          doc.text(
            sanitizePdfText(row[i], true).slice(0, maxChars),
            margin + i * colWidth + 4,
            y
          );
        }
        y += 14;
      }
      if (rows.length > maxPdfRows) {
        ensureSpace(16);
        doc.setFontSize(8);
        doc.setTextColor(100, 110, 106);
        doc.text(
          `Showing first ${maxPdfRows} of ${rows.length} rows. Export Excel (.xlsx) or CSV for all rows.`,
          margin,
          y
        );
        y += 14;
      }
    }
    y += 10;
  }

  // Slide highlights
  if (slides.length > 0) {
    ensureSpace(50);
    doc.setTextColor(20, 28, 25);
    doc.setFontSize(11);
    doc.text('Key Highlights', margin, y);
    y += 16;
    doc.setFontSize(9.5);
    doc.setTextColor(45, 52, 49);
    for (const slide of slides) {
      ensureSpace(28);
      const slideTitleLines = doc.splitTextToSize(
        sanitizePdfText(slide.title || 'Slide', true),
        contentWidth
      ) as string[];
      for (const line of slideTitleLines) {
        ensureSpace(13);
        doc.text(line, margin, y);
        y += 13;
      }
      const bullets = Array.isArray(slide.bullets) ? slide.bullets : [];
      for (const b of bullets) {
        const lines = doc.splitTextToSize(
          `• ${sanitizePdfText(b, true)}`,
          contentWidth - 16
        ) as string[];
        for (const l of lines) {
          ensureSpace(12);
          doc.text(l, margin + 10, y);
          y += 12;
        }
      }
      y += 6;
    }
  }

  doc.save(`${slugify(res.reportTitle)}.pdf`);
}

export async function exportCopilotPptx(res: CopilotResponse): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'SmarterHealth Scopilot';
  const titleText = (res.reportTitle || 'Scopilot Briefing').trim() || 'Scopilot Briefing';
  pptx.title = titleText;

  const sources = Array.isArray(res.sources) ? res.sources : [];
  const slides = Array.isArray(res.slides) ? res.slides : [];
  const charts = Array.isArray(res.charts) ? res.charts : [];

  // Cover slide
  const cover = pptx.addSlide();
  cover.background = { color: '123B2C' };
  cover.addText('SMARTERHEALTH SCOPILOT', {
    x: 0.7,
    y: 1.7,
    w: 11.5,
    h: 0.5,
    fontSize: 13,
    color: 'A8C4B8',
    bold: true,
  });
  cover.addText(titleText.length > 140 ? `${titleText.slice(0, 137).trimEnd()}…` : titleText, {
    x: 0.7,
    y: 2.3,
    w: 11.5,
    h: 1.8,
    fontSize: titleText.length > 65 ? 26 : 34,
    color: 'FFFFFF',
    bold: true,
    valign: 'top',
  });
  cover.addText(
    sources.length > 0
      ? `Sources: ${sources.map((s) => `${s.label} (${s.count})`).join(' · ')}`
      : `Generated ${new Date().toLocaleDateString()}`,
    {
      x: 0.7,
      y: 4.35,
      w: 11.5,
      h: 0.7,
      fontSize: 13,
      color: 'D9EAE2',
      valign: 'top',
    }
  );

  // Executive summary slide
  const summary = pptx.addSlide();
  summary.background = { color: 'F6F5F0' };
  summary.addText('Executive Summary', {
    x: 0.7,
    y: 0.5,
    w: 11.5,
    h: 0.6,
    fontSize: 24,
    color: '123B2C',
    bold: true,
  });
  const replyRaw = String(res.reply ?? '').trim() || 'No summary text provided.';
  const replyBody = replyRaw.length > 1600 ? `${replyRaw.slice(0, 1597).trimEnd()}…` : replyRaw;
  summary.addText(replyBody, {
    x: 0.7,
    y: 1.3,
    w: 11.8,
    h: 5.2,
    fontSize: replyBody.length > 900 ? 12 : 14,
    color: '1F2933',
    valign: 'top',
  });

  // Content slides from AI
  for (const s of slides) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F5F0' };
    slide.addText(String(s.title || 'Slide').slice(0, 120), {
      x: 0.7,
      y: 0.5,
      w: 11.5,
      h: 0.7,
      fontSize: String(s.title || '').length > 60 ? 20 : 24,
      color: '123B2C',
      bold: true,
    });
    const bulletItems = (Array.isArray(s.bullets) ? s.bullets : [])
      .map((b) => String(b ?? '').trim())
      .filter(Boolean)
      .map((b) => ({
        text: b,
        options: { bullet: true, fontSize: 16, color: '1F2933', breakLine: true },
      }));
    if (bulletItems.length > 0) {
      slide.addText(bulletItems, {
        x: 0.8,
        y: 1.4,
        w: 11.6,
        h: 4.8,
        valign: 'top',
      });
    } else {
      slide.addText('No bullet points provided.', {
        x: 0.8,
        y: 1.6,
        w: 11.6,
        h: 0.8,
        fontSize: 14,
        italic: true,
        color: '6B7280',
      });
    }
    if (s.note) {
      slide.addNotes(String(s.note));
    }
  }

  // Native chart slides
  for (const chart of charts.slice(0, 2)) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F5F0' };
    slide.addText(String(chart.title || 'Chart').slice(0, 120), {
      x: 0.7,
      y: 0.45,
      w: 11.5,
      h: 0.6,
      fontSize: 22,
      color: '123B2C',
      bold: true,
    });
    const labels = Array.isArray(chart.labels) ? chart.labels : [];
    const values = Array.isArray(chart.values) ? chart.values : [];
    const count = Math.min(labels.length, values.length);
    const cleanValues = values.slice(0, count).map((v) => (Number.isFinite(v) ? v : 0));
    const cleanLabels = labels.slice(0, count).map((l) => String(l ?? ''));

    if (count === 0) {
      slide.addText('No data points available for this chart.', {
        x: 0.8,
        y: 2.0,
        w: 11.6,
        h: 0.8,
        fontSize: 14,
        italic: true,
        color: '6B7280',
      });
      continue;
    }

    const hasNegative = cleanValues.some((v) => v < 0);
    const allZero = cleanValues.every((v) => v <= 0);
    const pptType =
      chart.type === 'pie' && !hasNegative && !allZero
        ? pptx.ChartType.pie
        : chart.type === 'line'
          ? pptx.ChartType.line
          : pptx.ChartType.bar;
    slide.addChart(
      pptType,
      [
        {
          name: String(chart.title || 'Series').slice(0, 64),
          labels: cleanLabels,
          values: cleanValues,
        },
      ],
      {
        x: 0.8,
        y: 1.25,
        w: 11.6,
        h: 5.2,
        showLegend: true,
        chartColors: ['1F6F54', '3F7CAC', 'C97A2B', '8B5CF6', 'B45353', '475569'],
      }
    );
  }

  // Table slide
  if (res.table && Array.isArray(res.table.columns) && res.table.columns.length > 0) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F5F0' };
    slide.addText(String(res.table.title || 'Data Table').slice(0, 120), {
      x: 0.7,
      y: 0.45,
      w: 11.5,
      h: 0.6,
      fontSize: 22,
      color: '123B2C',
      bold: true,
    });
    const columns = res.table.columns;
    const rawRows = Array.isArray(res.table.rows) ? res.table.rows : [];
    const colCount = columns.length;
    const bodyRows =
      rawRows.length > 0
        ? rawRows.slice(0, 12).map((r) => {
            const arr = Array.isArray(r) ? r : [];
            return Array.from({ length: colCount }, (_, ci) => ({
              text: String(arr[ci] ?? ''),
            }));
          })
        : [
            Array.from({ length: colCount }, (_, ci) => ({
              text: ci === 0 ? 'No rows available.' : '',
              options: { italic: true, color: '6B7280' },
            })),
          ];
    const rows = [
      columns.map((c) => ({
        text: String(c ?? ''),
        options: { bold: true, fill: { color: '123B2C' }, color: 'FFFFFF' },
      })),
      ...bodyRows,
    ];
    slide.addTable(rows, {
      x: 0.7,
      y: 1.25,
      w: 11.8,
      fontSize: colCount > 8 ? 9 : 11,
      border: { type: 'solid', color: 'D1D5DB', pt: 1 },
    });
  }

  await pptx.writeFile({ fileName: `${slugify(res.reportTitle)}.pptx` });
}

export function exportCopilotXlsx(res: CopilotResponse): void {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  const summaryRows = [
    ['Report Title', truncateExcelCell(res.reportTitle || 'Scopilot Report')],
    ['Generated At', new Date().toISOString()],
    ['Summary', truncateExcelCell(res.reply || 'No summary text provided.')],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 18 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(
    wb,
    summarySheet,
    uniqueSheetName('Summary', 'Summary', usedNames)
  );

  if (res.table && Array.isArray(res.table.columns) && res.table.columns.length > 0) {
    const headers = res.table.columns.map((c) => truncateExcelCell(c));
    const rows = Array.isArray(res.table.rows) ? res.table.rows : [];
    const dataRows = rows.map((r) => {
      const arr = Array.isArray(r) ? r : [];
      return Array.from({ length: headers.length }, (_, ci) => truncateExcelCell(arr[ci]));
    });
    const tableSheet = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    XLSX.utils.book_append_sheet(
      wb,
      tableSheet,
      uniqueSheetName(res.table.title, 'Data', usedNames)
    );
  }

  const charts = Array.isArray(res.charts) ? res.charts : [];
  charts.forEach((chart, idx) => {
    const labels = Array.isArray(chart.labels) ? chart.labels : [];
    const values = Array.isArray(chart.values) ? chart.values : [];
    const count = Math.min(labels.length, values.length);
    const rows: (string | number)[][] = [
      ['Label', `Value${chart.unit ? ` (${chart.unit})` : ''}`],
    ];
    if (count === 0) {
      rows.push(['No data points available.', '']);
    } else {
      for (let i = 0; i < count; i++) {
        rows.push([
          truncateExcelCell(labels[i]),
          Number.isFinite(values[i]) ? values[i] : 0,
        ]);
      }
    }
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(rows),
      uniqueSheetName(`Chart ${idx + 1}`, `Chart ${idx + 1}`, usedNames)
    );
  });

  const sources = Array.isArray(res.sources) ? res.sources : [];
  if (sources.length > 0) {
    const sourceRows: (string | number)[][] = [
      ['Source Kind', 'Label', 'Record Count'],
      ...sources.map((s) => [
        truncateExcelCell(s.kind),
        truncateExcelCell(s.label),
        Number.isFinite(s.count) ? s.count : 0,
      ]),
    ];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(sourceRows),
      uniqueSheetName('Sources', 'Sources', usedNames)
    );
  }

  XLSX.writeFile(wb, `${slugify(res.reportTitle)}.xlsx`);
}

export function exportCopilotCsv(res: CopilotResponse): void {
  const hasTable = Boolean(res.table && Array.isArray(res.table.columns) && res.table.columns.length > 0);
  const validCharts = (Array.isArray(res.charts) ? res.charts : []).filter(
    (c) =>
      Array.isArray(c.labels) &&
      Array.isArray(c.values) &&
      Math.min(c.labels.length, c.values.length) > 0
  );

  let rows: unknown[][];
  if (hasTable && res.table) {
    const colCount = res.table.columns.length;
    const rawRows = Array.isArray(res.table.rows) ? res.table.rows : [];
    rows = [
      res.table.columns,
      ...rawRows.map((r) => {
        const arr = Array.isArray(r) ? r : [];
        return Array.from({ length: colCount }, (_, ci) => arr[ci] ?? '');
      }),
    ];
  } else if (validCharts.length === 1) {
    const chart = validCharts[0];
    const count = Math.min(chart.labels.length, chart.values.length);
    rows = [
      ['Label', `Value${chart.unit ? ` (${chart.unit})` : ''}`],
      ...Array.from({ length: count }, (_, i) => [
        chart.labels[i] ?? '',
        Number.isFinite(chart.values[i]) ? chart.values[i] : 0,
      ]),
    ];
  } else if (validCharts.length > 1) {
    rows = [['Chart', 'Label', 'Value', 'Unit']];
    for (const chart of validCharts) {
      const count = Math.min(chart.labels.length, chart.values.length);
      for (let i = 0; i < count; i++) {
        rows.push([
          chart.title || 'Chart',
          chart.labels[i] ?? '',
          Number.isFinite(chart.values[i]) ? chart.values[i] : 0,
          chart.unit ?? '',
        ]);
      }
    }
  } else {
    rows = [
      ['Field', 'Value'],
      ['Report Title', res.reportTitle || 'Scopilot Report'],
      ['Generated At', new Date().toISOString()],
      ['Summary', res.reply || 'No summary text provided.'],
    ];
  }

  const csv = `\uFEFF${rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugify(res.reportTitle)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface BulkDatasetExportPayload {
  dataset: string;
  exportedAtUtc: string;
  role: string;
  rowCount: number;
  columns: string[];
  rows: string[][];
}

function formatBulkHeader(col: string): string {
  return String(col ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

export function exportBulkDatasetXlsx(payload: BulkDatasetExportPayload): string {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const columns = Array.isArray(payload.columns) ? payload.columns : [];
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const headers =
    columns.length > 0 ? columns.map((c) => truncateExcelCell(formatBulkHeader(c))) : ['Message'];
  const normalizedRows =
    columns.length > 0
      ? rows.map((r) => {
          const arr = Array.isArray(r) ? r : [];
          return Array.from({ length: columns.length }, (_, ci) => truncateExcelCell(arr[ci]));
        })
      : [['No columns available for this export.']];

  const dataSheet = XLSX.utils.aoa_to_sheet([headers, ...normalizedRows]);
  dataSheet['!cols'] = headers.map((header, ci) => {
    const maxLen = Math.max(
      String(header).length || 8,
      ...normalizedRows.slice(0, 100).map((r) => String(r[ci] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxLen + 2, 12), 42) };
  });

  const sheetName = uniqueSheetName(formatBulkHeader(payload.dataset), 'Data', usedNames);
  XLSX.utils.book_append_sheet(wb, dataSheet, sheetName);

  const metaSheet = XLSX.utils.aoa_to_sheet([
    ['Dataset', truncateExcelCell(payload.dataset || 'dataset')],
    ['Exported At (UTC)', truncateExcelCell(payload.exportedAtUtc || new Date().toISOString())],
    ['Role', truncateExcelCell(payload.role || 'User')],
    ['Row Count', Number.isFinite(payload.rowCount) ? payload.rowCount : rows.length],
  ]);
  metaSheet['!cols'] = [{ wch: 20 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(
    wb,
    metaSheet,
    uniqueSheetName('Metadata', 'Metadata', usedNames)
  );

  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const filename = `${slugify(payload.dataset || 'dataset')}-export-${stamp}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function exportBulkDatasetPdf(payload: BulkDatasetExportPayload): string {
  const columns = Array.isArray(payload.columns) ? payload.columns : [];
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const landscape = columns.length > 6;
  const doc = new jsPDF({
    orientation: landscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 32;
  const contentWidth = pageWidth - margin * 2;
  const visibleCols = Math.min(columns.length, landscape ? 10 : 7);
  const headers = columns.slice(0, visibleCols).map((c) => sanitizePdfText(formatBulkHeader(c), true));
  const colWidth = contentWidth / Math.max(visibleCols, 1);
  const datasetLabel = sanitizePdfText(formatBulkHeader(payload.dataset || 'Dataset'), true) || 'Dataset';
  const rowCountLabel = (Number.isFinite(payload.rowCount) ? payload.rowCount : rows.length).toLocaleString();
  const formattedTime = formatSafeTimestamp(payload.exportedAtUtc);
  const roleLabel = sanitizePdfText(payload.role || 'User', true);

  const drawHeader = (pageNum: number) => {
    doc.setFillColor(18, 59, 44);
    doc.rect(0, 0, pageWidth, 56, 'F');
    doc.setTextColor(210, 228, 220);
    doc.setFontSize(9);
    doc.text('SMARTERHEALTH BULK EXPORT', margin, 22);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    const titleMaxChars = landscape ? 56 : 34;
    const rawHeading = `${datasetLabel} (${rowCountLabel} rows)`;
    const heading =
      rawHeading.length > titleMaxChars ? `${rawHeading.slice(0, titleMaxChars - 1)}…` : rawHeading;
    doc.text(heading, margin, 42);
    doc.setFontSize(8.5);
    doc.setTextColor(210, 228, 220);
    doc.text(`Page ${pageNum} · ${roleLabel} · ${formattedTime}`, pageWidth - margin, 42, {
      align: 'right',
    });
  };

  const drawTableHeader = (yPos: number) => {
    doc.setFillColor(232, 239, 235);
    doc.rect(margin, yPos - 10, contentWidth, 18, 'F');
    doc.setTextColor(18, 59, 44);
    doc.setFontSize(8);
    const maxChars = Math.max(6, Math.floor((colWidth - 8) / 4.4));
    headers.forEach((h, ci) => {
      doc.text(h.slice(0, maxChars), margin + ci * colWidth + 4, yPos + 2);
    });
    return yPos + 18;
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = 78;

  if (visibleCols === 0) {
    doc.setTextColor(100, 110, 106);
    doc.setFontSize(10);
    doc.text('No columns available for this export.', margin, y);
  } else {
    if (columns.length > visibleCols) {
      doc.setTextColor(100, 110, 106);
      doc.setFontSize(8);
      doc.text(
        `Showing first ${visibleCols} of ${columns.length} columns for print readability. Use Excel (.xlsx) or CSV for all columns.`,
        margin,
        y
      );
      y += 14;
    }
    y = drawTableHeader(y);

    if (rows.length === 0) {
      doc.setTextColor(100, 110, 106);
      doc.setFontSize(9);
      doc.text('No records found for this dataset.', margin + 4, y + 4);
    } else {
      doc.setFontSize(7.5);
      const maxRows = Math.min(rows.length, 500);
      const maxChars = Math.max(6, Math.floor((colWidth - 8) / 4.2));
      for (let ri = 0; ri < maxRows; ri++) {
        if (y > pageHeight - 36) {
          doc.addPage();
          pageNum += 1;
          drawHeader(pageNum);
          y = drawTableHeader(78);
          doc.setFontSize(7.5);
        }

        if (ri % 2 === 1) {
          doc.setFillColor(246, 248, 247);
          doc.rect(margin, y - 9, contentWidth, 14, 'F');
        }

        doc.setTextColor(40, 48, 45);
        const row = Array.isArray(rows[ri]) ? rows[ri] : [];
        for (let ci = 0; ci < visibleCols; ci++) {
          const cell = sanitizePdfText(row[ci], true).slice(0, maxChars);
          doc.text(cell, margin + ci * colWidth + 4, y);
        }
        y += 14;
      }

      if (rows.length > maxRows) {
        if (y > pageHeight - 36) {
          doc.addPage();
          pageNum += 1;
          drawHeader(pageNum);
          y = 78;
        }
        doc.setTextColor(90, 100, 96);
        doc.setFontSize(8.5);
        doc.text(
          `... ${rows.length - maxRows} additional rows omitted from PDF preview. Download .xlsx or .csv for the complete dataset.`,
          margin,
          y + 8
        );
      }
    }
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const filename = `${slugify(payload.dataset || 'dataset')}-export-${stamp}.pdf`;
  doc.save(filename);
  return filename;
}
