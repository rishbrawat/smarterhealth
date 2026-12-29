import { jsPDF } from 'jspdf';
import type { CopilotResponse } from '../../types';
import { drawKpiStrip, drawVectorChart } from './pdfCharts';
import { drawSlideOutlineCards } from './pdfDiagrams';
import { drawMarkdownToPdf, drawStyledPdfTable } from './pdfMarkdown';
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

function buildSummaryKpis(res: CopilotResponse): Array<{ label: string; value: string }> {
  const kpis: Array<{ label: string; value: string }> = [];
  const charts = Array.isArray(res.charts) ? res.charts : [];
  if (charts.length > 0 && Array.isArray(charts[0].values) && charts[0].values.length > 0) {
    const first = charts[0];
    const nums = first.values.filter((v) => Number.isFinite(v));
    if (nums.length > 0) {
      const total = nums.reduce((s, v) => s + v, 0);
      const peak = Math.max(...nums);
      const avg = total / nums.length;
      const unit = first.unit ? ` ${sanitizePdfText(first.unit, true)}` : '';
      kpis.push({ label: 'Total', value: `${formatCompactNumber(total)}${unit}` });
      kpis.push({ label: 'Average', value: `${formatCompactNumber(avg)}${unit}` });
      kpis.push({ label: 'Peak', value: `${formatCompactNumber(peak)}${unit}` });
      kpis.push({ label: 'Data Points', value: `${nums.length}` });
    }
  } else if (res.table && Array.isArray(res.table.rows)) {
    kpis.push({ label: 'Table Rows', value: `${res.table.rows.length}` });
    kpis.push({ label: 'Columns', value: `${res.table.columns?.length ?? 0}` });
    if (Array.isArray(res.sources) && res.sources.length > 0) {
      kpis.push({ label: 'Sources', value: `${res.sources.length}` });
    }
  }
  return kpis.slice(0, 4);
}

/**
 * Generates a rich, multi-page PDF report with vector bar/line/area/pie/donut charts,
 * Mermaid flow & sequence diagrams, styled Markdown, repeating-header tables, and footers.
 */
export function createRichCopilotPdfDoc(res: CopilotResponse): { doc: jsPDF; filename: string } {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const cursor = new PdfCursor(doc, 42, 46);
  const title = res.reportTitle || 'Scopilot Report';
  const sources = Array.isArray(res.sources) ? res.sources : [];
  const charts = Array.isArray(res.charts) ? res.charts : [];
  const slides = Array.isArray(res.slides) ? res.slides : [];

  drawCoverBanner(cursor, 'SmarterHealth Scopilot Report', title);

  // Sources / metadata strip
  doc.setFontSize(8.3);
  setText(doc, PDF_COLORS.inkMuted);
  const sourcesRaw =
    sources.length > 0
      ? `Sources: ${sources.map((s) => `${sanitizePdfText(s.label, true)} (${s.count})`).join(' · ')} · Generated ${new Date().toLocaleDateString()}`
      : `Generated ${new Date().toLocaleString()}`;
  const sourceLines = doc.splitTextToSize(sourcesRaw, cursor.contentWidth) as string[];
  sourceLines.forEach((line) => {
    doc.text(line, cursor.margin, cursor.y);
    cursor.y += 11;
  });
  cursor.y += 10;

  // Quick KPI strip when charts or structured tables are present
  drawKpiStrip(cursor, buildSummaryKpis(res));

  // Executive Summary (full Markdown + embedded Mermaid diagrams + GFM tables)
  cursor.drawSectionTitle('Summary');
  const summaryText = String(res.reply ?? '').trim() || 'No summary text provided.';
  drawMarkdownToPdf(cursor, summaryText);
  cursor.y += 8;

  // Vector Charts (vertical bar, horizontal bar, line/area, pie/donut)
  if (charts.length > 0) {
    cursor.drawSectionTitle('Visual Analytics');
    for (const chart of charts) {
      drawVectorChart(cursor, chart);
    }
  }

  // Structured Data Table with repeating header across pages
  if (res.table && Array.isArray(res.table.columns) && res.table.columns.length > 0) {
    drawStyledPdfTable(cursor, res.table.columns, Array.isArray(res.table.rows) ? res.table.rows : [], {
      title: res.table.title || 'Data Table',
      maxRows: 150,
    });
  }

  // Presentation Outline Cards
  if (slides.length > 0) {
    drawSlideOutlineCards(cursor, slides);
  }

  // Numbered footers on every page
  drawPageFooters(doc, title, cursor.margin);

  return { doc, filename: `${slugifyPdfName(title)}.pdf` };
}
