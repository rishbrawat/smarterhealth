import { jsPDF } from 'jspdf';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import type { CopilotResponse } from '../types';

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'smarterhealth-report'
  );
}

export function exportCopilotPdf(res: CopilotResponse): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 44) {
      doc.addPage();
      y = 48;
    }
  };

  // Header banner
  doc.setFillColor(18, 59, 44);
  doc.rect(0, 0, pageWidth, 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text('SMARTERHEALTH REPORT', margin, 30);
  doc.setFontSize(18);
  doc.text(res.reportTitle || 'AI Analytics Report', margin, 54);
  y = 98;

  // Sources line
  doc.setTextColor(80, 90, 86);
  doc.setFontSize(9);
  const sourcesText =
    res.sources.length > 0
      ? `Sources: ${res.sources.map((s) => `${s.label} (${s.count})`).join(' · ')}`
      : `Generated ${new Date().toLocaleDateString()}`;
  doc.text(sourcesText, margin, y);
  y += 22;

  // Executive Summary
  doc.setTextColor(20, 28, 25);
  doc.setFontSize(12);
  doc.text('Summary', margin, y);
  y += 16;

  doc.setFontSize(10);
  doc.setTextColor(45, 52, 49);
  const replyLines = doc.splitTextToSize(res.reply, contentWidth) as string[];
  for (const line of replyLines) {
    ensureSpace(14);
    doc.text(line, margin, y);
    y += 14;
  }
  y += 12;

  // Charts as structured numeric bars inside PDF
  for (const chart of res.charts) {
    ensureSpace(90);
    doc.setTextColor(20, 28, 25);
    doc.setFontSize(11);
    doc.text(chart.title, margin, y);
    y += 14;

    const maxVal = Math.max(...chart.values, 1);
    doc.setFontSize(9);
    for (let i = 0; i < Math.min(chart.labels.length, chart.values.length); i++) {
      ensureSpace(18);
      const label = chart.labels[i].slice(0, 26);
      const val = chart.values[i];
      const barWidth = Math.max(4, (Math.max(0, val) / maxVal) * (contentWidth - 200));
      doc.setTextColor(60, 70, 66);
      doc.text(label, margin, y);
      doc.setFillColor(31, 111, 84);
      doc.rect(margin + 140, y - 8, barWidth, 10, 'F');
      doc.setTextColor(20, 28, 25);
      doc.text(String(val), margin + 146 + barWidth, y);
      y += 16;
    }
    y += 10;
  }

  // Table
  if (res.table && res.table.columns.length > 0) {
    ensureSpace(60);
    doc.setTextColor(20, 28, 25);
    doc.setFontSize(11);
    doc.text(res.table.title, margin, y);
    y += 16;

    const colWidth = contentWidth / res.table.columns.length;
    doc.setFillColor(235, 240, 237);
    doc.rect(margin, y - 10, contentWidth, 18, 'F');
    doc.setFontSize(8.5);
    doc.setTextColor(20, 28, 25);
    res.table.columns.forEach((col, i) => {
      doc.text(String(col).slice(0, 18), margin + i * colWidth + 4, y + 2);
    });
    y += 16;

    for (const row of res.table.rows.slice(0, 30)) {
      ensureSpace(16);
      doc.setTextColor(50, 58, 55);
      row.forEach((cell, i) => {
        doc.text(String(cell ?? '').slice(0, 20), margin + i * colWidth + 4, y);
      });
      y += 14;
    }
    y += 10;
  }

  // Slide highlights
  if (res.slides.length > 0) {
    ensureSpace(50);
    doc.setTextColor(20, 28, 25);
    doc.setFontSize(11);
    doc.text('Key Highlights', margin, y);
    y += 16;
    doc.setFontSize(9.5);
    doc.setTextColor(45, 52, 49);
    for (const slide of res.slides) {
      ensureSpace(32);
      doc.text(slide.title, margin, y);
      y += 13;
      for (const b of slide.bullets) {
        ensureSpace(13);
        const lines = doc.splitTextToSize(`• ${b}`, contentWidth - 16) as string[];
        for (const l of lines) {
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
  pptx.author = 'SmarterHealth AI Copilot';
  pptx.title = res.reportTitle || 'SmarterHealth Presentation';

  // Cover slide
  const cover = pptx.addSlide();
  cover.background = { color: '123B2C' };
  cover.addText('SMARTERHEALTH', {
    x: 0.7,
    y: 1.8,
    w: 11.5,
    h: 0.5,
    fontSize: 13,
    color: 'A8C4B8',
    bold: true,
  });
  cover.addText(res.reportTitle || 'AI Analytics Briefing', {
    x: 0.7,
    y: 2.4,
    w: 11.5,
    h: 1.4,
    fontSize: 36,
    color: 'FFFFFF',
    bold: true,
  });
  cover.addText(
    res.sources.length > 0
      ? `Sources: ${res.sources.map((s) => `${s.label} (${s.count})`).join(' · ')}`
      : `Generated ${new Date().toLocaleDateString()}`,
    {
      x: 0.7,
      y: 4.1,
      w: 11.5,
      h: 0.6,
      fontSize: 14,
      color: 'D9EAE2',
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
  summary.addText(res.reply.slice(0, 1400), {
    x: 0.7,
    y: 1.3,
    w: 11.8,
    h: 5.2,
    fontSize: 14,
    color: '1F2933',
    valign: 'top',
  });

  // Content slides from AI
  for (const s of res.slides) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F5F0' };
    slide.addText(s.title, {
      x: 0.7,
      y: 0.5,
      w: 11.5,
      h: 0.6,
      fontSize: 24,
      color: '123B2C',
      bold: true,
    });
    const bulletItems = s.bullets.map((b) => ({
      text: b,
      options: { bullet: true, fontSize: 16, color: '1F2933', breakLine: true },
    }));
    slide.addText(bulletItems, {
      x: 0.8,
      y: 1.4,
      w: 11.6,
      h: 4.8,
      valign: 'top',
    });
    if (s.note) {
      slide.addNotes(s.note);
    }
  }

  // Native chart slides
  for (const chart of res.charts.slice(0, 2)) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F5F0' };
    slide.addText(chart.title, {
      x: 0.7,
      y: 0.45,
      w: 11.5,
      h: 0.6,
      fontSize: 22,
      color: '123B2C',
      bold: true,
    });
    const pptType =
      chart.type === 'pie'
        ? pptx.ChartType.pie
        : chart.type === 'line'
          ? pptx.ChartType.line
          : pptx.ChartType.bar;
    slide.addChart(
      pptType,
      [
        {
          name: chart.title,
          labels: chart.labels,
          values: chart.values,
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
  if (res.table && res.table.columns.length > 0) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F5F0' };
    slide.addText(res.table.title, {
      x: 0.7,
      y: 0.45,
      w: 11.5,
      h: 0.6,
      fontSize: 22,
      color: '123B2C',
      bold: true,
    });
    const rows = [
      res.table.columns.map((c) => ({
        text: c,
        options: { bold: true, fill: { color: '123B2C' }, color: 'FFFFFF' },
      })),
      ...res.table.rows.slice(0, 12).map((r) => r.map((cell) => ({ text: String(cell ?? '') }))),
    ];
    slide.addTable(rows, {
      x: 0.7,
      y: 1.25,
      w: 11.8,
      fontSize: 11,
      border: { type: 'solid', color: 'D1D5DB', pt: 1 },
    });
  }

  await pptx.writeFile({ fileName: `${slugify(res.reportTitle)}.pptx` });
}

export function exportCopilotXlsx(res: CopilotResponse): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['Report Title', res.reportTitle],
    ['Generated At', new Date().toISOString()],
    ['Summary', res.reply],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Summary');

  if (res.table && res.table.columns.length > 0) {
    const tableData = [res.table.columns, ...res.table.rows];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(tableData),
      (res.table.title || 'Data').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Data'
    );
  }

  res.charts.forEach((chart, idx) => {
    const rows: (string | number)[][] = [['Label', `Value${chart.unit ? ` (${chart.unit})` : ''}`]];
    const count = Math.min(chart.labels.length, chart.values.length);
    for (let i = 0; i < count; i++) {
      rows.push([chart.labels[i], chart.values[i]]);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), `Chart ${idx + 1}`);
  });

  if (res.sources.length > 0) {
    const sourceRows: (string | number)[][] = [
      ['Source Kind', 'Label', 'Record Count'],
      ...res.sources.map((s) => [s.kind, s.label, s.count]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sourceRows), 'Sources');
  }

  XLSX.writeFile(wb, `${slugify(res.reportTitle)}.xlsx`);
}

export function exportCopilotCsv(res: CopilotResponse): void {
  const rows: string[][] = res.table
    ? [res.table.columns, ...res.table.rows]
    : res.charts[0]
      ? [
          ['Label', 'Value'],
          ...res.charts[0].labels.map((label, i) => [label, String(res.charts[0].values[i] ?? 0)]),
        ]
      : [['Report', res.reportTitle], ['Summary', res.reply]];

  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugify(res.reportTitle)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
