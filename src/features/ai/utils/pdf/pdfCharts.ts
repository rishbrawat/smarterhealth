import type { CopilotChart } from '../../types';
import {
  CHART_PALETTE,
  formatCompactNumber,
  PDF_COLORS,
  sanitizePdfText,
  setFill,
  setStroke,
  setText,
  type PdfCursor,
} from './pdfTheme';

interface NormalizedSeries {
  labels: string[];
  values: number[];
  unit: string;
}

function normalizeChartData(chart: CopilotChart): NormalizedSeries {
  const rawLabels = Array.isArray(chart.labels) ? chart.labels : [];
  const rawValues = Array.isArray(chart.values) ? chart.values : [];
  const count = Math.min(rawLabels.length, rawValues.length);
  return {
    labels: rawLabels.slice(0, count).map((l) => sanitizePdfText(l, true)),
    values: rawValues.slice(0, count).map((v) => (Number.isFinite(v) ? v : 0)),
    unit: chart.unit ? ` ${sanitizePdfText(chart.unit, true)}` : '',
  };
}

function drawChartHeader(cursor: PdfCursor, chart: CopilotChart): void {
  const { doc, margin, contentWidth } = cursor;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  setText(doc, PDF_COLORS.ink);
  const titleLines = doc.splitTextToSize(sanitizePdfText(chart.title || 'Chart', true), contentWidth) as string[];
  for (const line of titleLines) {
    doc.text(line, margin, cursor.y);
    cursor.y += 13;
  }
  doc.setFont('helvetica', 'normal');
  if (chart.subtitle) {
    doc.setFontSize(8.2);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text(sanitizePdfText(chart.subtitle, true), margin, cursor.y);
    cursor.y += 11;
  }
}

function drawHorizontalBars(cursor: PdfCursor, series: NormalizedSeries): void {
  const { doc, margin, contentWidth } = cursor;
  const maxAbs = Math.max(1, ...series.values.map((v) => Math.abs(v)));
  const labelColW = 128;
  const formatted = series.values.map((v) => `${formatCompactNumber(v)}${series.unit}`);
  doc.setFontSize(8.2);
  const widestVal = formatted.reduce((m, t) => Math.max(m, doc.getTextWidth(t)), 44);
  const valColW = Math.min(120, widestVal + 10);
  const maxBarW = Math.max(50, contentWidth - labelColW - valColW - 8);

  for (let i = 0; i < series.labels.length; i++) {
    cursor.ensureSpace(19);
    const val = series.values[i];
    const barW = Math.abs(val) > 0 ? Math.max(4, (Math.abs(val) / maxAbs) * maxBarW) : 0;
    const y = cursor.y;

    // Subtle track behind bar
    setFill(doc, PDF_COLORS.canvas);
    doc.roundedRect(margin + labelColW, y - 8.5, maxBarW, 11, 2, 2, 'F');

    doc.setFontSize(8.2);
    setText(doc, PDF_COLORS.inkSecondary);
    doc.text(series.labels[i].slice(0, 24), margin, y);

    if (barW > 0) {
      setFill(doc, val < 0 ? PDF_COLORS.negative : CHART_PALETTE[i % CHART_PALETTE.length]);
      doc.roundedRect(margin + labelColW, y - 8.5, barW, 11, 2, 2, 'F');
    }

    setText(doc, PDF_COLORS.ink);
    const valX = Math.min(
      margin + labelColW + barW + 6,
      margin + contentWidth - doc.getTextWidth(formatted[i])
    );
    doc.text(formatted[i], valX, y);
    cursor.y += 17;
  }
}

function drawVerticalBarChart(cursor: PdfCursor, series: NormalizedSeries): void {
  const { doc, margin, contentWidth } = cursor;
  const plotLeft = margin + 46;
  const plotTop = cursor.y + 8;
  const plotW = contentWidth - 56;
  const plotH = 128;

  const minVal = Math.min(0, ...series.values);
  const maxVal = Math.max(0, ...series.values);
  const span = maxVal - minVal || 1;
  const toY = (v: number) => plotTop + plotH - ((v - minVal) / span) * plotH;
  const baselineY = toY(0);

  // Background & horizontal gridlines
  setFill(doc, PDF_COLORS.canvas);
  doc.rect(plotLeft, plotTop, plotW, plotH, 'F');
  doc.setFontSize(7.2);
  const steps = 4;
  for (let s = 0; s <= steps; s++) {
    const val = minVal + (span * s) / steps;
    const gy = toY(val);
    setStroke(doc, s === 0 ? PDF_COLORS.inkMuted : PDF_COLORS.rule);
    doc.setLineWidth(s === 0 ? 0.7 : 0.45);
    doc.line(plotLeft, gy, plotLeft + plotW, gy);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text(formatCompactNumber(val), plotLeft - 6, gy + 2.5, { align: 'right' });
  }

  // Zero baseline when negatives exist
  if (minVal < 0) {
    setStroke(doc, PDF_COLORS.inkSecondary);
    doc.setLineWidth(0.8);
    doc.line(plotLeft, baselineY, plotLeft + plotW, baselineY);
  }

  const slotW = plotW / Math.max(series.labels.length, 1);
  const barW = Math.min(42, Math.max(12, slotW * 0.62));
  const maxLabelChars = Math.max(6, Math.floor(slotW / 4.2));

  for (let i = 0; i < series.labels.length; i++) {
    const val = series.values[i];
    const cx = plotLeft + slotW * i + slotW / 2;
    const topY = Math.min(toY(val), baselineY);
    const barH = Math.max(1.5, Math.abs(toY(val) - baselineY));

    setFill(doc, val < 0 ? PDF_COLORS.negative : CHART_PALETTE[i % CHART_PALETTE.length]);
    doc.rect(cx - barW / 2, topY, barW, barH, 'F');

    // Value label
    doc.setFontSize(7.2);
    setText(doc, PDF_COLORS.ink);
    const valLabel = `${formatCompactNumber(val)}${series.unit}`;
    const labelY = val >= 0 ? Math.max(plotTop + 8, topY - 4) : Math.min(plotTop + plotH + 10, topY + barH + 9);
    doc.text(valLabel, cx, labelY, { align: 'center' });

    // X-axis category label
    setText(doc, PDF_COLORS.inkSecondary);
    const cat = series.labels[i].length > maxLabelChars
      ? `${series.labels[i].slice(0, maxLabelChars - 1)}…`
      : series.labels[i];
    doc.text(cat, cx, plotTop + plotH + 12, { align: 'center' });
  }

  cursor.y = plotTop + plotH + 26;
}

function drawLineAreaChart(cursor: PdfCursor, series: NormalizedSeries): void {
  const { doc, margin, contentWidth } = cursor;
  const plotLeft = margin + 46;
  const plotTop = cursor.y + 8;
  const plotW = contentWidth - 60;
  const plotH = 128;

  const minVal = Math.min(0, ...series.values);
  const maxVal = Math.max(0, ...series.values);
  const span = maxVal - minVal || 1;
  const toY = (v: number) => plotTop + plotH - ((v - minVal) / span) * plotH;
  const toX = (i: number) =>
    series.values.length <= 1 ? plotLeft + plotW / 2 : plotLeft + (i / (series.values.length - 1)) * plotW;

  setFill(doc, PDF_COLORS.canvas);
  doc.rect(plotLeft, plotTop, plotW, plotH, 'F');
  doc.setFontSize(7.2);

  for (let s = 0; s <= 4; s++) {
    const val = minVal + (span * s) / 4;
    const gy = toY(val);
    setStroke(doc, s === 0 ? PDF_COLORS.inkMuted : PDF_COLORS.rule);
    doc.setLineWidth(s === 0 ? 0.7 : 0.45);
    doc.line(plotLeft, gy, plotLeft + plotW, gy);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text(formatCompactNumber(val), plotLeft - 6, gy + 2.5, { align: 'right' });
  }

  const baselineY = toY(0);
  // Area fill using subtle light brand tint polygon strips
  setFill(doc, PDF_COLORS.brandLight);
  for (let i = 0; i < series.values.length - 1; i++) {
    const x1 = toX(i);
    const y1 = toY(series.values[i]);
    const x2 = toX(i + 1);
    const y2 = toY(series.values[i + 1]);
    doc.triangle(x1, baselineY, x1, y1, x2, y2, 'F');
    doc.triangle(x1, baselineY, x2, y2, x2, baselineY, 'F');
  }

  // Trend line
  setStroke(doc, PDF_COLORS.brandMid);
  doc.setLineWidth(1.8);
  for (let i = 0; i < series.values.length - 1; i++) {
    doc.line(toX(i), toY(series.values[i]), toX(i + 1), toY(series.values[i + 1]));
  }

  // Data point circles & labels (thin out X labels if > 10 points)
  const labelStride = Math.max(1, Math.ceil(series.labels.length / 8));
  for (let i = 0; i < series.values.length; i++) {
    const px = toX(i);
    const py = toY(series.values[i]);
    setFill(doc, PDF_COLORS.white);
    setStroke(doc, PDF_COLORS.brandDark);
    doc.setLineWidth(1.2);
    doc.circle(px, py, 2.8, 'FD');

    if (series.values.length <= 10 || i === 0 || i === series.values.length - 1 || i % labelStride === 0) {
      doc.setFontSize(7);
      setText(doc, PDF_COLORS.ink);
      doc.text(`${formatCompactNumber(series.values[i])}`, px, Math.max(plotTop + 8, py - 6), {
        align: 'center',
      });
      setText(doc, PDF_COLORS.inkSecondary);
      doc.text(series.labels[i].slice(0, 12), px, plotTop + plotH + 12, { align: 'center' });
    }
  }

  cursor.y = plotTop + plotH + 26;
}

function drawPieDonutChart(cursor: PdfCursor, series: NormalizedSeries): void {
  const { doc, margin, contentWidth } = cursor;
  const positive = series.values.map((v) => Math.max(0, v));
  const total = positive.reduce((s, v) => s + v, 0);
  if (total <= 0) {
    drawHorizontalBars(cursor, series);
    return;
  }

  const radius = 58;
  const cx = margin + radius + 16;
  const cy = cursor.y + radius + 8;

  let startAngle = -Math.PI / 2;
  for (let i = 0; i < positive.length; i++) {
    const val = positive[i];
    if (val <= 0) continue;
    const sweep = (val / total) * Math.PI * 2;
    const endAngle = startAngle + sweep;
    const steps = Math.max(4, Math.ceil((sweep / (Math.PI * 2)) * 72));
    setFill(doc, CHART_PALETTE[i % CHART_PALETTE.length]);
    for (let s = 0; s < steps; s++) {
      const a1 = startAngle + (sweep * s) / steps;
      const a2 = startAngle + (sweep * (s + 1)) / steps;
      doc.triangle(
        cx,
        cy,
        cx + Math.cos(a1) * radius,
        cy + Math.sin(a1) * radius,
        cx + Math.cos(a2) * radius,
        cy + Math.sin(a2) * radius,
        'F'
      );
    }
    startAngle = endAngle;
  }

  // White donut cutout with centered total
  setFill(doc, PDF_COLORS.white);
  doc.circle(cx, cy, radius * 0.52, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, PDF_COLORS.ink);
  doc.text(formatCompactNumber(total), cx, cy + 1, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  setText(doc, PDF_COLORS.inkMuted);
  doc.text('TOTAL', cx, cy + 10, { align: 'center' });

  // Legend to the right
  const legendX = cx + radius + 28;
  const legendW = Math.max(100, contentWidth - (legendX - margin));
  let ly = cursor.y + 18;
  doc.setFontSize(8.2);
  for (let i = 0; i < series.labels.length; i++) {
    const val = positive[i];
    const pct = ((val / total) * 100).toFixed(1);
    setFill(doc, CHART_PALETTE[i % CHART_PALETTE.length]);
    doc.roundedRect(legendX, ly - 7, 8, 8, 1.5, 1.5, 'F');

    setText(doc, PDF_COLORS.ink);
    doc.text(series.labels[i].slice(0, 26), legendX + 13, ly);

    setText(doc, PDF_COLORS.inkMuted);
    doc.text(`${formatCompactNumber(val)}${series.unit} (${pct}%)`, legendX + legendW, ly, {
      align: 'right',
    });
    ly += 15;
  }

  cursor.y = Math.max(cy + radius + 16, ly + 8);
}

/** Draws a concise KPI summary strip above charts when numeric series are present. */
export function drawKpiStrip(
  cursor: PdfCursor,
  items: Array<{ label: string; value: string }>
): void {
  if (items.length === 0) return;
  const { doc, margin, contentWidth } = cursor;
  cursor.ensureSpace(50);

  const gap = 8;
  const cardW = (contentWidth - gap * (items.length - 1)) / items.length;
  const cardH = 40;

  items.forEach((item, idx) => {
    const x = margin + idx * (cardW + gap);
    setFill(doc, PDF_COLORS.canvas);
    setStroke(doc, PDF_COLORS.rule);
    doc.setLineWidth(0.6);
    doc.roundedRect(x, cursor.y, cardW, cardH, 4, 4, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text(sanitizePdfText(item.label, true).toUpperCase(), x + 9, cursor.y + 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setText(doc, PDF_COLORS.brandDark);
    doc.text(sanitizePdfText(item.value, true).slice(0, 18), x + 9, cursor.y + 30);
    doc.setFont('helvetica', 'normal');
  });

  cursor.y += cardH + 14;
}

/** Renders bar, horizontal bar, line/area, or pie/donut vector charts inside jsPDF. */
export function drawVectorChart(cursor: PdfCursor, chart: CopilotChart): void {
  const series = normalizeChartData(chart);
  const estimatedH =
    chart.type === 'pie'
      ? Math.max(150, 40 + series.labels.length * 16)
      : chart.type === 'line'
        ? 185
        : series.labels.length > 7 || series.labels.some((l) => l.length > 14)
          ? 44 + series.labels.length * 17
          : 185;

  cursor.ensureSpace(Math.min(estimatedH, 260));
  drawChartHeader(cursor, chart);

  if (series.labels.length === 0) {
    cursor.doc.setFontSize(8.5);
    setText(cursor.doc, PDF_COLORS.inkMuted);
    cursor.doc.text('No data points available.', cursor.margin, cursor.y);
    cursor.y += 16;
    return;
  }

  if (chart.type === 'pie') {
    drawPieDonutChart(cursor, series);
  } else if (chart.type === 'line') {
    drawLineAreaChart(cursor, series);
  } else if (series.labels.length > 7 || series.labels.some((l) => l.length > 14)) {
    drawHorizontalBars(cursor, series);
  } else {
    drawVerticalBarChart(cursor, series);
  }
  cursor.y += 6;
}
