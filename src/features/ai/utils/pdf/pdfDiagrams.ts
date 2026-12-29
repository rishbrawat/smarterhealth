import type { CopilotSlide } from '../../types';
import type { FlowchartNode, ParsedMermaidDiagram } from './mermaidParser';
import {
  PDF_COLORS,
  sanitizePdfText,
  setFill,
  setStroke,
  setText,
  type PdfCursor,
} from './pdfTheme';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  node: FlowchartNode;
}

function drawArrowhead(
  cursor: PdfCursor,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size = 5
): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const leftX = x2 - size * Math.cos(angle - Math.PI / 6);
  const leftY = y2 - size * Math.sin(angle - Math.PI / 6);
  const rightX = x2 - size * Math.cos(angle + Math.PI / 6);
  const rightY = y2 - size * Math.sin(angle + Math.PI / 6);
  setFill(cursor.doc, PDF_COLORS.brandMid);
  cursor.doc.triangle(x2, y2, leftX, leftY, rightX, rightY, 'F');
}

function drawFlowchartNode(cursor: PdfCursor, box: Box): void {
  const { doc } = cursor;
  const label = sanitizePdfText(box.node.label, true);
  doc.setFontSize(7.5);
  const maxTextW = box.node.shape === 'diamond' ? box.w * 0.62 : box.w - 10;
  const lines = (doc.splitTextToSize(label, Math.max(24, maxTextW)) as string[]).slice(0, 2);

  if (box.node.shape === 'diamond') {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    setFill(doc, PDF_COLORS.brandLight);
    setStroke(doc, PDF_COLORS.brandMid);
    doc.setLineWidth(0.9);
    doc.triangle(cx, box.y, box.x + box.w, cy, box.x, cy, 'F');
    doc.triangle(box.x, cy, box.x + box.w, cy, cx, box.y + box.h, 'F');
    doc.line(cx, box.y, box.x + box.w, cy);
    doc.line(box.x + box.w, cy, cx, box.y + box.h);
    doc.line(cx, box.y + box.h, box.x, cy);
    doc.line(box.x, cy, cx, box.y);
  } else {
    setFill(doc, box.node.shape === 'round' ? PDF_COLORS.brandLight : PDF_COLORS.canvas);
    setStroke(doc, box.node.shape === 'round' ? PDF_COLORS.brandMid : PDF_COLORS.rule);
    doc.setLineWidth(0.9);
    const radius = box.node.shape === 'round' ? box.h / 2.6 : 4;
    doc.roundedRect(box.x, box.y, box.w, box.h, radius, radius, 'FD');
  }

  setText(doc, PDF_COLORS.ink);
  const lineH = 8.5;
  const textStartY = box.y + box.h / 2 - ((lines.length - 1) * lineH) / 2 + 2.5;
  lines.forEach((line, idx) => {
    doc.text(line, box.x + box.w / 2, textStartY + idx * lineH, { align: 'center' });
  });
}

function renderFlowchart(cursor: PdfCursor, diagram: Extract<ParsedMermaidDiagram, { kind: 'flowchart' }>): void {
  const { doc, margin, contentWidth } = cursor;
  const { nodes, edges, direction } = diagram;

  // Compute simple topological layer depth for clean non-overlapping rows/columns
  const incoming = new Map<string, string[]>();
  nodes.forEach((n) => incoming.set(n.id, []));
  for (const edge of edges) {
    incoming.get(edge.to)?.push(edge.from);
  }

  const levelMap = new Map<string, number>();
  nodes.forEach((n) => levelMap.set(n.id, 0));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const edge of edges) {
      const srcLvl = levelMap.get(edge.from) ?? 0;
      const dstLvl = levelMap.get(edge.to) ?? 0;
      if (srcLvl + 1 > dstLvl && srcLvl + 1 < nodes.length) {
        levelMap.set(edge.to, srcLvl + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const layers = new Map<number, FlowchartNode[]>();
  for (const n of nodes) {
    const lvl = levelMap.get(n.id) ?? 0;
    const bucket = layers.get(lvl) ?? [];
    bucket.push(n);
    layers.set(lvl, bucket);
  }
  const orderedLayers = Array.from(layers.keys())
    .sort((a, b) => a - b)
    .map((k) => layers.get(k)!);

  const isHorizontal = direction === 'LR' && orderedLayers.length <= 5;
  const maxNodesPerLayer = Math.max(1, ...orderedLayers.map((l) => l.length));
  const boxH = 34;
  const gapX = 16;
  const gapY = 24;

  const boxes = new Map<string, Box>();
  const startY = cursor.y + 8;
  let totalH: number;

  if (isHorizontal) {
    const colW = Math.min(118, (contentWidth - gapX * (orderedLayers.length - 1)) / Math.max(1, orderedLayers.length));
    const totalW = orderedLayers.length * colW + (orderedLayers.length - 1) * gapX;
    const offsetX = margin + (contentWidth - totalW) / 2;
    totalH = maxNodesPerLayer * boxH + (maxNodesPerLayer - 1) * gapY + 16;
    cursor.ensureSpace(totalH + 16);
    const baseY = cursor.y + 8;

    orderedLayers.forEach((layer, ci) => {
      const layerH = layer.length * boxH + (layer.length - 1) * gapY;
      const offsetY = baseY + (totalH - 16 - layerH) / 2;
      layer.forEach((node, ri) => {
        boxes.set(node.id, {
          x: offsetX + ci * (colW + gapX),
          y: offsetY + ri * (boxH + gapY),
          w: colW,
          h: boxH,
          node,
        });
      });
    });
    cursor.y = baseY + totalH;
  } else {
    const boxW = Math.min(130, (contentWidth - gapX * (maxNodesPerLayer - 1)) / Math.max(1, maxNodesPerLayer));
    totalH = orderedLayers.length * boxH + (orderedLayers.length - 1) * gapY + 16;
    cursor.ensureSpace(totalH + 16);
    const baseY = cursor.y + 8;

    orderedLayers.forEach((layer, ri) => {
      const rowW = layer.length * boxW + (layer.length - 1) * gapX;
      const offsetX = margin + (contentWidth - rowW) / 2;
      layer.forEach((node, ci) => {
        boxes.set(node.id, {
          x: offsetX + ci * (boxW + gapX),
          y: baseY + ri * (boxH + gapY),
          w: boxW,
          h: boxH,
          node,
        });
      });
    });
    cursor.y = baseY + totalH;
  }

  // Light enclosing diagram panel
  setFill(doc, PDF_COLORS.white);
  setStroke(doc, PDF_COLORS.rule);
  doc.setLineWidth(0.6);
  doc.roundedRect(margin, cursor.y - totalH - 4, contentWidth, totalH + 4, 4, 4, 'FD');

  // Edges first (under nodes)
  for (const edge of edges) {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) continue;

    let x1: number, y1: number, x2: number, y2: number;
    if (isHorizontal) {
      x1 = from.x + from.w;
      y1 = from.y + from.h / 2;
      x2 = to.x;
      y2 = to.y + to.h / 2;
    } else {
      x1 = from.x + from.w / 2;
      y1 = from.y + from.h;
      x2 = to.x + to.w / 2;
      y2 = to.y;
    }

    setStroke(doc, PDF_COLORS.brandMid);
    doc.setLineWidth(0.85);
    if (edge.dashed) {
      doc.setLineDashPattern([3, 2], 0);
    }
    doc.line(x1, y1, x2, y2);
    doc.setLineDashPattern([], 0);
    drawArrowhead(cursor, x1, y1, x2, y2, 4.5);

    if (edge.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      doc.setFontSize(6.5);
      const label = sanitizePdfText(edge.label, true).slice(0, 18);
      const lw = doc.getTextWidth(label) + 4;
      setFill(doc, PDF_COLORS.white);
      doc.rect(mx - lw / 2, my - 5, lw, 8, 'F');
      setText(doc, PDF_COLORS.inkMuted);
      doc.text(label, mx, my + 1, { align: 'center' });
    }
  }

  // Nodes on top
  for (const box of boxes.values()) {
    drawFlowchartNode(cursor, box);
  }
  // Ignore unused warning for startY readability
  void startY;
  cursor.y += 10;
}

function renderSequenceDiagram(cursor: PdfCursor, diagram: Extract<ParsedMermaidDiagram, { kind: 'sequence' }>): void {
  const { doc, margin, contentWidth } = cursor;
  const { participants, messages } = diagram;
  const colCount = participants.length;
  const slotW = contentWidth / Math.max(colCount, 1);
  const headerH = 24;
  const stepH = 24;
  const totalH = headerH + 14 + messages.length * stepH + 12;

  cursor.ensureSpace(Math.min(totalH + 12, 320));
  const baseY = cursor.y;

  setFill(doc, PDF_COLORS.white);
  setStroke(doc, PDF_COLORS.rule);
  doc.setLineWidth(0.6);
  doc.roundedRect(margin, baseY, contentWidth, totalH, 4, 4, 'FD');

  const centerOf = new Map<string, number>();
  participants.forEach((p, idx) => {
    const cx = margin + slotW * idx + slotW / 2;
    centerOf.set(p, cx);
    const boxW = Math.min(96, slotW - 10);
    setFill(doc, PDF_COLORS.brandLight);
    setStroke(doc, PDF_COLORS.brandMid);
    doc.setLineWidth(0.8);
    doc.roundedRect(cx - boxW / 2, baseY + 6, boxW, headerH, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setText(doc, PDF_COLORS.brandDark);
    doc.text(sanitizePdfText(p, true).slice(0, 16), cx, baseY + 20, { align: 'center' });
    doc.setFont('helvetica', 'normal');

    // Dashed lifeline
    setStroke(doc, PDF_COLORS.rule);
    doc.setLineWidth(0.65);
    doc.setLineDashPattern([3, 3], 0);
    doc.line(cx, baseY + 6 + headerH, cx, baseY + totalH - 6);
    doc.setLineDashPattern([], 0);
  });

  messages.forEach((msg, idx) => {
    const x1 = centerOf.get(msg.from);
    const x2 = centerOf.get(msg.to);
    if (x1 === undefined || x2 === undefined) return;
    const my = baseY + 6 + headerH + 18 + idx * stepH;

    setStroke(doc, PDF_COLORS.brandMid);
    doc.setLineWidth(0.85);
    if (msg.dashed) doc.setLineDashPattern([3, 2], 0);

    if (Math.abs(x1 - x2) < 1) {
      // Self message loop
      doc.line(x1, my - 4, x1 + 22, my - 4);
      doc.line(x1 + 22, my - 4, x1 + 22, my + 6);
      doc.line(x1 + 22, my + 6, x1, my + 6);
      doc.setLineDashPattern([], 0);
      drawArrowhead(cursor, x1 + 22, my + 6, x1, my + 6, 4);
    } else {
      doc.line(x1, my, x2, my);
      doc.setLineDashPattern([], 0);
      drawArrowhead(cursor, x1, my, x2, my, 4.5);
    }

    if (msg.label) {
      doc.setFontSize(7);
      setText(doc, PDF_COLORS.inkSecondary);
      const label = sanitizePdfText(msg.label, true).slice(0, 40);
      doc.text(label, Math.abs(x1 - x2) < 1 ? x1 + 26 : (x1 + x2) / 2, my - 4, {
        align: Math.abs(x1 - x2) < 1 ? 'left' : 'center',
      });
    }
  });

  cursor.y = baseY + totalH + 12;
}

/** Draws a vector Mermaid flowchart or sequence diagram inside the PDF. */
export function drawMermaidDiagram(cursor: PdfCursor, diagram: ParsedMermaidDiagram): void {
  if (diagram.kind === 'flowchart') {
    renderFlowchart(cursor, diagram);
  } else {
    renderSequenceDiagram(cursor, diagram);
  }
}

/** Draws structured slide outline cards with numbered emerald badges. */
export function drawSlideOutlineCards(cursor: PdfCursor, slides: CopilotSlide[]): void {
  const { doc, margin, contentWidth } = cursor;
  cursor.drawSectionTitle(`Presentation Outline (${slides.length} slides)`);

  slides.forEach((slide, idx) => {
    const bullets = Array.isArray(slide.bullets) ? slide.bullets : [];
    const bulletLines = bullets.flatMap((b) =>
      doc.splitTextToSize(`• ${sanitizePdfText(b, true)}`, contentWidth - 40) as string[]
    );
    const cardH = Math.max(36, 26 + bulletLines.length * 11.5);
    cursor.ensureSpace(cardH + 8);

    const topY = cursor.y;
    setFill(doc, PDF_COLORS.canvas);
    setStroke(doc, PDF_COLORS.rule);
    doc.setLineWidth(0.6);
    doc.roundedRect(margin, topY, contentWidth, cardH, 4, 4, 'FD');

    // Numbered pill badge
    setFill(doc, PDF_COLORS.brandDark);
    doc.roundedRect(margin + 9, topY + 8, 18, 14, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setText(doc, PDF_COLORS.white);
    doc.text(`${idx + 1}`, margin + 18, topY + 17.5, { align: 'center' });

    doc.setFontSize(9.5);
    setText(doc, PDF_COLORS.ink);
    doc.text(sanitizePdfText(slide.title || `Slide ${idx + 1}`, true).slice(0, 82), margin + 33, topY + 18);
    doc.setFont('helvetica', 'normal');

    doc.setFontSize(8.2);
    setText(doc, PDF_COLORS.inkSecondary);
    bulletLines.forEach((line, li) => {
      doc.text(line, margin + 33, topY + 31 + li * 11.5);
    });

    cursor.y = topY + cardH + 7;
  });
}
