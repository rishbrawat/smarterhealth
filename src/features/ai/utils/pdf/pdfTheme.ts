import type { jsPDF } from 'jspdf';

export type RgbColor = readonly [number, number, number];

export const PDF_COLORS = {
  brandDark: [18, 59, 44] as RgbColor,
  brandMid: [31, 111, 84] as RgbColor,
  brandLight: [232, 242, 237] as RgbColor,
  brandTintText: [210, 228, 220] as RgbColor,
  ink: [20, 28, 25] as RgbColor,
  inkSecondary: [52, 62, 58] as RgbColor,
  inkMuted: [104, 114, 110] as RgbColor,
  rule: [214, 222, 218] as RgbColor,
  canvas: [246, 248, 247] as RgbColor,
  white: [255, 255, 255] as RgbColor,
  negative: [180, 68, 68] as RgbColor,
} as const;

export const CHART_PALETTE: readonly RgbColor[] = [
  [31, 111, 84],
  [63, 124, 172],
  [201, 122, 43],
  [124, 92, 191],
  [180, 83, 83],
  [71, 85, 105],
  [20, 148, 134],
  [175, 138, 36],
];

export function slugifyPdfName(title: string | null | undefined): string {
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
 * Normalizes characters that jsPDF's built-in WinAnsi Helvetica font cannot render cleanly,
 * while preserving readable punctuation, line breaks, and Latin-1 characters.
 */
export function sanitizePdfText(value: unknown, singleLine = false): string {
  let text = String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[→⇒➔]/g, '->')
    .replace(/[←⇐]/g, '<-')
    .replace(/[✓✔]/g, '[OK]')
    .replace(/[✕✖✗]/g, '[X]')
    .replace(/[≥]/g, '>=')
    .replace(/[≤]/g, '<=')
    .replace(/[≠]/g, '!=');
  if (singleLine) {
    text = text.replace(/\s+/g, ' ').trim();
  }
  return text;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  if (Number.isInteger(value)) return value.toLocaleString();
  return value.toFixed(2).replace(/\.?0+$/, '');
}

export function setFill(doc: jsPDF, color: RgbColor): void {
  doc.setFillColor(color[0], color[1], color[2]);
}

export function setStroke(doc: jsPDF, color: RgbColor): void {
  doc.setDrawColor(color[0], color[1], color[2]);
}

export function setText(doc: jsPDF, color: RgbColor): void {
  doc.setTextColor(color[0], color[1], color[2]);
}

/** Tracks vertical flow and automatic page breaks cleanly across PDF modules. */
export class PdfCursor {
  public readonly doc: jsPDF;
  public readonly pageWidth: number;
  public readonly pageHeight: number;
  public readonly margin: number;
  public readonly contentWidth: number;
  public readonly bottomLimit: number;
  public y: number;

  constructor(doc: jsPDF, margin = 42, bottomMargin = 46) {
    this.doc = doc;
    this.pageWidth = doc.internal.pageSize.getWidth();
    this.pageHeight = doc.internal.pageSize.getHeight();
    this.margin = margin;
    this.contentWidth = this.pageWidth - margin * 2;
    this.bottomLimit = this.pageHeight - bottomMargin;
    this.y = margin;
  }

  public ensureSpace(needed: number): boolean {
    if (this.y + needed > this.bottomLimit) {
      this.doc.addPage();
      this.y = 46;
      return true;
    }
    return false;
  }

  public drawSectionTitle(title: string): void {
    this.ensureSpace(28);
    setFill(this.doc, PDF_COLORS.brandMid);
    this.doc.rect(this.margin, this.y - 9, 3, 12, 'F');
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(11.5);
    setText(this.doc, PDF_COLORS.ink);
    this.doc.text(sanitizePdfText(title, true), this.margin + 9, this.y);
    this.doc.setFont('helvetica', 'normal');
    this.y += 16;
  }
}

export function drawCoverBanner(cursor: PdfCursor, eyebrow: string, title: string): void {
  const { doc, pageWidth, margin, contentWidth } = cursor;
  const safeTitle = sanitizePdfText(title, true) || 'Scopilot Report';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  const titleLines = (doc.splitTextToSize(safeTitle, contentWidth) as string[]).slice(0, 3);
  const headerHeight = Math.max(76, 48 + titleLines.length * 20);

  setFill(doc, PDF_COLORS.brandDark);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');
  setFill(doc, PDF_COLORS.brandMid);
  doc.rect(0, headerHeight - 3, pageWidth, 3, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  setText(doc, PDF_COLORS.brandTintText);
  doc.text(eyebrow.toUpperCase(), margin, 26);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  setText(doc, PDF_COLORS.white);
  titleLines.forEach((line, idx) => {
    doc.text(line, margin, 50 + idx * 20);
  });

  doc.setFont('helvetica', 'normal');
  cursor.y = headerHeight + 20;
}

export function drawPageFooters(doc: jsPDF, title: string, margin = 42): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const safeTitle = sanitizePdfText(title, true).slice(0, 52);

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    setStroke(doc, PDF_COLORS.rule);
    doc.setLineWidth(0.5);
    doc.line(margin, pageHeight - 32, pageWidth - margin, pageHeight - 32);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text(`SmarterHealth Scopilot · ${safeTitle}`, margin, pageHeight - 20);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 20, { align: 'right' });
  }
}
