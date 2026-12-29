import { parseCsv } from '../csvParser';
import { parseInlineTokens, parseMarkdownBlocks, type InlineToken, type ListItemNode, type TableAlign } from '../markdownParser';
import { parseMermaidDiagram } from './mermaidParser';
import { drawMermaidDiagram } from './pdfDiagrams';
import {
  PDF_COLORS,
  sanitizePdfText,
  setFill,
  setStroke,
  setText,
  type PdfCursor,
} from './pdfTheme';

function flattenInlineTokens(tokens: InlineToken[]): string {
  return tokens
    .map((tok) => {
      switch (tok.type) {
        case 'text':
        case 'code':
          return tok.value;
        case 'link':
          return flattenInlineTokens(tok.children);
        case 'bold':
        case 'italic':
        case 'strike':
          return flattenInlineTokens(tok.children);
      }
    })
    .join('');
}

function inlinePlain(raw: string): string {
  return sanitizePdfText(flattenInlineTokens(parseInlineTokens(raw)), true);
}

/** Draws a styled table with zebra striping, alignment, and repeating headers across page breaks. */
export function drawStyledPdfTable(
  cursor: PdfCursor,
  headers: string[],
  rows: string[][],
  options: { title?: string; alignments?: TableAlign[]; maxRows?: number } = {}
): void {
  const { doc, margin, contentWidth } = cursor;
  const colCount = headers.length;
  if (colCount === 0) return;

  const maxRows = options.maxRows ?? 120;
  const colWidth = contentWidth / colCount;
  const maxChars = Math.max(5, Math.floor((colWidth - 8) / 4.2));
  const alignments = options.alignments ?? headers.map(() => 'left' as TableAlign);

  if (options.title) {
    cursor.drawSectionTitle(options.title);
  }

  const drawHeader = () => {
    setFill(doc, PDF_COLORS.brandDark);
    doc.rect(margin, cursor.y - 10, contentWidth, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    setText(doc, PDF_COLORS.white);
    headers.forEach((h, ci) => {
      const txt = sanitizePdfText(inlinePlain(h), true).slice(0, maxChars);
      const align = alignments[ci] ?? 'left';
      const x =
        align === 'right'
          ? margin + (ci + 1) * colWidth - 4
          : align === 'center'
            ? margin + ci * colWidth + colWidth / 2
            : margin + ci * colWidth + 4;
      doc.text(txt, x, cursor.y + 1.5, { align });
    });
    doc.setFont('helvetica', 'normal');
    cursor.y += 16;
  };

  cursor.ensureSpace(44);
  drawHeader();

  if (rows.length === 0) {
    doc.setFontSize(8);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text('No rows available.', margin + 4, cursor.y);
    cursor.y += 14;
    return;
  }

  const slice = rows.slice(0, maxRows);
  for (let ri = 0; ri < slice.length; ri++) {
    if (cursor.ensureSpace(15)) {
      drawHeader();
    }
    if (ri % 2 === 1) {
      setFill(doc, PDF_COLORS.canvas);
      doc.rect(margin, cursor.y - 9, contentWidth, 14, 'F');
    }
    setStroke(doc, PDF_COLORS.rule);
    doc.setLineWidth(0.35);
    doc.line(margin, cursor.y + 5, margin + contentWidth, cursor.y + 5);

    doc.setFontSize(7.4);
    setText(doc, PDF_COLORS.inkSecondary);
    const row = Array.isArray(slice[ri]) ? slice[ri] : [];
    for (let ci = 0; ci < colCount; ci++) {
      const txt = sanitizePdfText(inlinePlain(String(row[ci] ?? '')), true).slice(0, maxChars);
      const align = alignments[ci] ?? 'left';
      const x =
        align === 'right'
          ? margin + (ci + 1) * colWidth - 4
          : align === 'center'
            ? margin + ci * colWidth + colWidth / 2
            : margin + ci * colWidth + 4;
      doc.text(txt, x, cursor.y, { align });
    }
    cursor.y += 14;
  }

  if (rows.length > maxRows) {
    cursor.ensureSpace(16);
    doc.setFontSize(7.5);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text(
      `Showing first ${maxRows} of ${rows.length} rows. Export Excel (.xlsx) or CSV for all rows.`,
      margin,
      cursor.y + 2
    );
    cursor.y += 14;
  }
  cursor.y += 6;
}

function drawListNodes(cursor: PdfCursor, items: ListItemNode[], ordered: boolean, depth = 0): void {
  const { doc, margin, contentWidth } = cursor;
  const indent = 12 + depth * 12;
  doc.setFontSize(9.2);

  items.forEach((item, idx) => {
    const marker =
      item.checked !== undefined
        ? item.checked
          ? '[x]'
          : '[ ]'
        : ordered
          ? `${idx + 1}.`
          : '•';
    const text = `${marker} ${inlinePlain(item.content)}`;
    const lines = doc.splitTextToSize(text, Math.max(80, contentWidth - indent)) as string[];
    setText(doc, item.checked ? PDF_COLORS.inkMuted : PDF_COLORS.inkSecondary);
    lines.forEach((line) => {
      cursor.ensureSpace(13);
      doc.text(line, margin + indent, cursor.y);
      cursor.y += 12.5;
    });
    if (item.children.length > 0) {
      drawListNodes(cursor, item.children, Boolean(item.orderedChild), depth + 1);
    }
  });
}

/** Renders full Markdown (including GFM tables, Mermaid diagrams, and CSV tables) into jsPDF. */
export function drawMarkdownToPdf(cursor: PdfCursor, markdown: string): void {
  const blocks = parseMarkdownBlocks(markdown);
  const { doc, margin, contentWidth } = cursor;

  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        cursor.ensureSpace(24);
        const size = block.level === 1 ? 13 : block.level === 2 ? 11.5 : 10;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(size);
        setText(doc, PDF_COLORS.ink);
        const lines = doc.splitTextToSize(inlinePlain(block.text), contentWidth) as string[];
        lines.forEach((line) => {
          doc.text(line, margin, cursor.y);
          cursor.y += size + 3;
        });
        doc.setFont('helvetica', 'normal');
        break;
      }

      case 'hr':
        cursor.ensureSpace(12);
        setStroke(doc, PDF_COLORS.rule);
        doc.setLineWidth(0.6);
        doc.line(margin, cursor.y, margin + contentWidth, cursor.y);
        cursor.y += 10;
        break;

      case 'blockquote': {
        const lines = block.lines.flatMap((ql) =>
          ql.trim()
            ? (doc.splitTextToSize(inlinePlain(ql), contentWidth - 16) as string[])
            : ['']
        );
        const h = Math.max(16, lines.length * 12.5 + 6);
        cursor.ensureSpace(h + 6);
        setFill(doc, PDF_COLORS.brandMid);
        doc.rect(margin + 2, cursor.y - 8, 2.5, h - 4, 'F');
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(9);
        setText(doc, PDF_COLORS.inkSecondary);
        lines.forEach((l) => {
          doc.text(l, margin + 12, cursor.y);
          cursor.y += 12.5;
        });
        doc.setFont('helvetica', 'normal');
        cursor.y += 4;
        break;
      }

      case 'code': {
        if (block.lang === 'mermaid') {
          const parsed = parseMermaidDiagram(block.code);
          if (parsed) {
            drawMermaidDiagram(cursor, parsed);
            break;
          }
        }
        if (block.lang === 'csv' || block.lang === 'tsv') {
          const parsed = parseCsv(block.code, { delimiter: block.lang === 'tsv' ? '\t' : undefined });
          if (parsed.columns.length > 0) {
            drawStyledPdfTable(cursor, parsed.columns, parsed.rows, { maxRows: 80 });
            break;
          }
        }
        const codeLines = sanitizePdfText(block.code).split('\n').slice(0, 60);
        const boxH = codeLines.length * 10.5 + 14;
        cursor.ensureSpace(Math.min(boxH + 8, 260));
        setFill(doc, PDF_COLORS.canvas);
        setStroke(doc, PDF_COLORS.rule);
        doc.setLineWidth(0.5);
        doc.roundedRect(margin, cursor.y - 8, contentWidth, boxH, 3, 3, 'FD');
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.6);
        setText(doc, PDF_COLORS.inkSecondary);
        codeLines.forEach((cl) => {
          if (cursor.ensureSpace(11)) {
            doc.setFont('courier', 'normal');
            doc.setFontSize(7.6);
          }
          doc.text(cl.slice(0, 100), margin + 8, cursor.y + 1);
          cursor.y += 10.5;
        });
        doc.setFont('helvetica', 'normal');
        cursor.y += 10;
        break;
      }

      case 'table':
        drawStyledPdfTable(cursor, block.headers, block.rows, {
          alignments: block.alignments,
          maxRows: 100,
        });
        break;

      case 'list':
        drawListNodes(cursor, block.items, block.ordered);
        cursor.y += 4;
        break;

      case 'paragraph': {
        doc.setFontSize(9.4);
        setText(doc, PDF_COLORS.inkSecondary);
        const text = block.lines.map((l) => inlinePlain(l)).join(' ');
        const lines = doc.splitTextToSize(text, contentWidth) as string[];
        lines.forEach((line) => {
          cursor.ensureSpace(13);
          doc.text(line, margin, cursor.y);
          cursor.y += 13;
        });
        cursor.y += 4;
        break;
      }
    }
  }
}
