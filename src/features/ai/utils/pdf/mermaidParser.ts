export type FlowchartDirection = 'TD' | 'LR';
export type FlowchartNodeShape = 'rect' | 'round' | 'diamond';

export interface FlowchartNode {
  id: string;
  label: string;
  shape: FlowchartNodeShape;
}

export interface FlowchartEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

export interface SequenceMessage {
  from: string;
  to: string;
  label: string;
  dashed?: boolean;
}

export type ParsedMermaidDiagram =
  | {
      kind: 'flowchart';
      direction: FlowchartDirection;
      nodes: FlowchartNode[];
      edges: FlowchartEdge[];
    }
  | {
      kind: 'sequence';
      participants: string[];
      messages: SequenceMessage[];
    };

function parseNodeToken(raw: string): FlowchartNode {
  const token = raw.trim();
  // Match id[label], id((label)), id(label), id{label}, or bare id
  const rectMatch = /^([A-Za-z0-9_-]+)\s*\[([^\]]+)\]$/.exec(token);
  if (rectMatch) {
    return { id: rectMatch[1], label: rectMatch[2].trim().replace(/^"|"$/g, ''), shape: 'rect' };
  }
  const circleMatch = /^([A-Za-z0-9_-]+)\s*\(\(([^)]+)\)\)$/.exec(token);
  if (circleMatch) {
    return { id: circleMatch[1], label: circleMatch[2].trim().replace(/^"|"$/g, ''), shape: 'round' };
  }
  const roundMatch = /^([A-Za-z0-9_-]+)\s*\(([^)]+)\)$/.exec(token);
  if (roundMatch) {
    return { id: roundMatch[1], label: roundMatch[2].trim().replace(/^"|"$/g, ''), shape: 'round' };
  }
  const diamondMatch = /^([A-Za-z0-9_-]+)\s*\{([^}]+)\}$/.exec(token);
  if (diamondMatch) {
    return { id: diamondMatch[1], label: diamondMatch[2].trim().replace(/^"|"$/g, ''), shape: 'diamond' };
  }
  const idMatch = /^([A-Za-z0-9_-]+)/.exec(token);
  const id = idMatch ? idMatch[1] : token;
  return { id, label: id, shape: 'rect' };
}

function upsertNode(map: Map<string, FlowchartNode>, order: string[], candidate: FlowchartNode): void {
  const existing = map.get(candidate.id);
  if (!existing) {
    map.set(candidate.id, candidate);
    order.push(candidate.id);
  } else if (existing.label === existing.id && candidate.label !== candidate.id) {
    map.set(candidate.id, candidate);
  }
}

function parseFlowchart(lines: string[]): ParsedMermaidDiagram | null {
  const header = /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i.exec(lines[0].trim());
  const rawDir = (header?.[1] ?? 'TD').toUpperCase();
  const direction: FlowchartDirection = rawDir === 'LR' || rawDir === 'RL' ? 'LR' : 'TD';

  const nodeMap = new Map<string, FlowchartNode>();
  const order: string[] = [];
  const edges: FlowchartEdge[] = [];

  const edgeRegex =
    /^(.+?)\s*(-->|-.->|==>|--\s*([^->]+?)\s*-->)\s*(?:\|([^|]+)\|\s*)?(.+)$/;

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%%') || /^(subgraph|end|classDef|class|style|linkStyle)\b/i.test(line)) {
      continue;
    }

    const edgeMatch = edgeRegex.exec(line);
    if (edgeMatch) {
      const fromNode = parseNodeToken(edgeMatch[1]);
      const arrow = edgeMatch[2];
      const inlineLabel = edgeMatch[3]?.trim();
      const pipeLabel = edgeMatch[4]?.trim();
      const toNode = parseNodeToken(edgeMatch[5]);

      upsertNode(nodeMap, order, fromNode);
      upsertNode(nodeMap, order, toNode);
      edges.push({
        from: fromNode.id,
        to: toNode.id,
        label: pipeLabel || inlineLabel || undefined,
        dashed: arrow.includes('-.'),
      });
      continue;
    }

    // Standalone node declaration
    if (/^[A-Za-z0-9_-]+\s*[[({]/.test(line)) {
      upsertNode(nodeMap, order, parseNodeToken(line));
    }
  }

  if (order.length === 0) return null;
  return {
    kind: 'flowchart',
    direction,
    nodes: order.map((id) => nodeMap.get(id)!),
    edges,
  };
}

function parseSequence(lines: string[]): ParsedMermaidDiagram | null {
  const participants: string[] = [];
  const seen = new Set<string>();
  const messages: SequenceMessage[] = [];

  const addParticipant = (name: string) => {
    const clean = name.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      participants.push(clean);
    }
  };

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%%')) continue;

    const partMatch = /^(?:participant|actor)\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (partMatch) {
      addParticipant(partMatch[1]);
      continue;
    }

    const msgMatch =
      /^([A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*)\s*:\s*(.*)$/.exec(
        line
      );
    if (msgMatch) {
      addParticipant(msgMatch[1]);
      addParticipant(msgMatch[3]);
      messages.push({
        from: msgMatch[1],
        to: msgMatch[3],
        label: msgMatch[4].trim(),
        dashed: msgMatch[2].startsWith('--'),
      });
    }
  }

  if (participants.length === 0 || messages.length === 0) return null;
  return { kind: 'sequence', participants, messages };
}

/**
 * Parses supported Mermaid diagrams (`flowchart`/`graph` and `sequenceDiagram`)
 * into a lightweight layout-ready AST for crisp vector PDF rendering.
 */
export function parseMermaidDiagram(source: string): ParsedMermaidDiagram | null {
  const lines = String(source ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return null;
  const first = lines[0];
  if (/^(?:flowchart|graph)\b/i.test(first)) {
    return parseFlowchart(lines);
  }
  if (/^sequenceDiagram\b/i.test(first)) {
    return parseSequence(lines);
  }
  return null;
}
