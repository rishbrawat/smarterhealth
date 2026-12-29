export type TableAlign = 'left' | 'center' | 'right';

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'strike'; children: InlineToken[] }
  | { type: 'link'; href: string; children: InlineToken[] };

export interface ListItemNode {
  content: string;
  checked?: boolean;
  children: ListItemNode[];
  orderedChild?: boolean;
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'code'; lang: string; code: string; closed: boolean }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'table'; headers: string[]; alignments: TableAlign[]; rows: string[][] }
  | { type: 'list'; ordered: boolean; items: ListItemNode[] }
  | { type: 'paragraph'; lines: string[] };

const SAFE_URL_PROTOCOL = /^(?:https?:|mailto:)/i;
const SAFE_RELATIVE_URL = /^(?:\/|\.\/|\.\.\/|#)/;

/**
 * Allows only http:, https:, mailto:, and relative/hash links.
 * Rejects javascript:, data:, vbscript:, and protocol-relative URLs.
 */
export function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) return null;

  // Strip ASCII control characters used to obfuscate protocols (e.g. "java\tscript:")
  const scrubbed = trimmed.replace(/[\u0000-\u001F\u007F]+/g, '');
  if (SAFE_RELATIVE_URL.test(scrubbed)) {
    return trimmed;
  }
  if (SAFE_URL_PROTOCOL.test(scrubbed)) {
    return trimmed;
  }
  return null;
}

function splitTableRow(line: string): string[] {
  let content = line.trim();
  if (content.startsWith('|')) content = content.slice(1);
  if (content.endsWith('|') && !content.endsWith('\\|')) content = content.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === '\\' && content[i + 1] === '|') {
      current += '|';
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(line: string): TableAlign[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return null;

  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;

  const alignments: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) {
      alignments.push('center');
    } else if (cell.endsWith(':')) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index].trim();
  const separatorLine = lines[index + 1].trim();
  if (!headerLine.includes('|')) return false;
  const alignments = parseTableAlignments(separatorLine);
  if (!alignments) return false;
  const headers = splitTableRow(headerLine);
  return headers.length > 0 && headers.length === alignments.length;
}

function isHorizontalRule(trimmed: string): boolean {
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed);
}

function parseFenceOpen(trimmed: string): { char: '`' | '~'; length: number; lang: string } | null {
  const match = /^(`{3,}|~{3,})([^\s`~]*)?.*$/.exec(trimmed);
  if (!match) return null;
  const marker = match[1];
  const char = marker[0] as '`' | '~';
  return {
    char,
    length: marker.length,
    lang: (match[2] ?? '').trim().toLowerCase(),
  };
}

function isFenceClose(trimmed: string, fenceChar: '`' | '~', minLen: number): boolean {
  const regex = fenceChar === '`' ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
  const match = regex.exec(trimmed);
  return Boolean(match && match[1].length >= minLen);
}

const UNORDERED_ITEM_RE = /^(\s*)[-*•]\s+(.*)$/;
const ORDERED_ITEM_RE = /^(\s*)\d+[.)]\s+(.*)$/;
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/;

function matchListLine(line: string): { indent: number; ordered: boolean; text: string; checked?: boolean } | null {
  const ul = UNORDERED_ITEM_RE.exec(line);
  if (ul) {
    const rawText = ul[2];
    const task = TASK_PREFIX_RE.exec(rawText);
    return {
      indent: ul[1].replace(/\t/g, '  ').length,
      ordered: false,
      text: task ? task[2] : rawText,
      checked: task ? task[1].toLowerCase() === 'x' : undefined,
    };
  }
  const ol = ORDERED_ITEM_RE.exec(line);
  if (ol) {
    return {
      indent: ol[1].replace(/\t/g, '  ').length,
      ordered: true,
      text: ol[2],
    };
  }
  return null;
}

function parseListBlock(lines: string[], startIndex: number): { block: MarkdownBlock; nextIndex: number } {
  const first = matchListLine(lines[startIndex]);
  const rootOrdered = first ? first.ordered : false;
  const rootIndent = first ? first.indent : 0;
  const rootItems: ListItemNode[] = [];

  const stack: Array<{ indent: number; items: ListItemNode[] }> = [
    { indent: rootIndent, items: rootItems },
  ];

  let i = startIndex;
  while (i < lines.length) {
    const item = matchListLine(lines[i]);
    if (!item) break;

    const node: ListItemNode = {
      content: item.text,
      checked: item.checked,
      children: [],
    };

    if (item.indent > stack[stack.length - 1].indent) {
      const parentList = stack[stack.length - 1].items;
      const parentItem = parentList[parentList.length - 1];
      if (parentItem) {
        parentItem.orderedChild = item.ordered;
        stack.push({ indent: item.indent, items: parentItem.children });
      }
    } else {
      while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) {
        stack.pop();
      }
      // If we hit a sibling list with a different ordered type at root level, break so a new list starts
      if (stack.length === 1 && item.ordered !== rootOrdered) {
        break;
      }
    }

    stack[stack.length - 1].items.push(node);
    i++;
  }

  return {
    block: { type: 'list', ordered: rootOrdered, items: rootItems },
    nextIndex: i,
  };
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (parseFenceOpen(trimmed)) return true;
  if (isHorizontalRule(trimmed)) return true;
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^>(?:\s|$)/.test(trimmed)) return true;
  if (isTableStart(lines, index)) return true;
  if (matchListLine(line)) return true;
  return false;
}

/**
 * Parses markdown into a structured array of block AST nodes.
 * Safe for partially streamed markdown (unterminated code fences stay open without throwing).
 */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fence = parseFenceOpen(trimmed);
    if (fence) {
      const codeLines: string[] = [];
      let closed = false;
      i++;
      while (i < lines.length) {
        if (isFenceClose(lines[i].trim(), fence.char, fence.length)) {
          closed = true;
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      blocks.push({
        type: 'code',
        lang: fence.lang,
        code: codeLines.join('\n'),
        closed,
      });
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Headings H1-H6 (only strip trailing closing hashes when preceded by whitespace per CommonMark)
    const headingMatch = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Blockquote
    if (/^>(?:\s|$)/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>(?:\s|$)/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // GFM Table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]);
      const alignments = parseTableAlignments(lines[i + 1]) ?? headers.map(() => 'left' as TableAlign);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowTrimmed = lines[i].trim();
        if (!rowTrimmed || !rowTrimmed.includes('|')) break;
        if (parseFenceOpen(rowTrimmed) || isHorizontalRule(rowTrimmed) || /^#{1,6}\s+/.test(rowTrimmed)) {
          break;
        }
        const cells = splitTableRow(lines[i]);
        rows.push(Array.from({ length: headers.length }, (_, ci) => cells[ci] ?? ''));
        i++;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Ordered / unordered / task lists (with nesting)
    if (matchListLine(line)) {
      const parsed = parseListBlock(lines, i);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraLines });
    } else {
      // Defensive fallback so parser can never infinite-loop on an unexpected line
      blocks.push({ type: 'paragraph', lines: [trimmed] });
      i++;
    }
  }

  return blocks;
}

const INLINE_PATTERN_SOURCE =
  '(`[^`]+`|\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)|\\*\\*([^*\\n]+(?:\\*(?!\\*)[^*\\n]+)*\\*?)\\*\\*(?!\\*)|__([^_\\n]+)__|~~([^~\\n]+)~~|\\*([^*\\n]+)\\*|_([^_\\s][^_\\n]*[^_\\s]|[^_\\s])_)';

/**
 * Parses inline markdown formatting recursively while avoiding word-internal underscore false positives.
 */
export function parseInlineTokens(text: string, depth = 0): InlineToken[] {
  if (!text || depth > 4) {
    return text ? [{ type: 'text', value: text }] : [];
  }

  // Use a local RegExp instance so recursive calls never clobber the parent call's lastIndex.
  const pattern = new RegExp(INLINE_PATTERN_SOURCE, 'g');
  const tokens: InlineToken[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    // Avoid treating snake_case identifiers as italics
    const full = match[0];
    if (full.startsWith('_') && !full.startsWith('__')) {
      const prevChar = match.index > 0 ? text[match.index - 1] : '';
      const nextChar = text[match.index + full.length] ?? '';
      if (/[A-Za-z0-9]/.test(prevChar) || /[A-Za-z0-9]/.test(nextChar)) {
        continue;
      }
    }

    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }

    if (full.startsWith('`') && full.endsWith('`')) {
      tokens.push({ type: 'code', value: full.slice(1, -1) });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const safeUrl = sanitizeHref(match[3]);
      if (safeUrl) {
        tokens.push({
          type: 'link',
          href: safeUrl,
          children: parseInlineTokens(match[2], depth + 1),
        });
      } else {
        tokens.push({ type: 'text', value: match[2] });
      }
    } else if (match[4] !== undefined || match[5] !== undefined) {
      const inner = match[4] ?? match[5];
      tokens.push({ type: 'bold', children: parseInlineTokens(inner, depth + 1) });
    } else if (match[6] !== undefined) {
      tokens.push({ type: 'strike', children: parseInlineTokens(match[6], depth + 1) });
    } else if (match[7] !== undefined || match[8] !== undefined) {
      const inner = match[7] ?? match[8];
      tokens.push({ type: 'italic', children: parseInlineTokens(inner, depth + 1) });
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}
