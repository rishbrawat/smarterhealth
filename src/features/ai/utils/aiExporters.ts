import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import { escapeCsvCell } from '../../../shared/utils/csvExport';
import type { CopilotResponse } from '../types';
import { createRichBulkDatasetPdfDoc } from './pdf/bulkDatasetPdfBuilder';
import { createRichCopilotPdfDoc } from './pdf/copilotPdfBuilder';

const EXCEL_MAX_CELL_LENGTH = 32767;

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

export function buildCopilotPdfBlob(res: CopilotResponse): { blob: Blob; filename: string } {
  const { doc, filename } = createRichCopilotPdfDoc(res);
  return { blob: doc.output('blob'), filename };
}

export function exportCopilotPdf(res: CopilotResponse): void {
  const { doc, filename } = createRichCopilotPdfDoc(res);
  doc.save(filename);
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

export function buildBulkDatasetPdfBlob(payload: BulkDatasetExportPayload): {
  blob: Blob;
  filename: string;
} {
  const { doc, filename } = createRichBulkDatasetPdfDoc(payload);
  return { blob: doc.output('blob'), filename };
}

export function exportBulkDatasetPdf(payload: BulkDatasetExportPayload): string {
  const { doc, filename } = createRichBulkDatasetPdfDoc(payload);
  doc.save(filename);
  return filename;
}
