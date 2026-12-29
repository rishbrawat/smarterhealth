import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareTableCells,
  detectCsvDelimiter,
  looksLikeCsv,
  parseCsv,
} from '../features/ai/utils/csvParser.ts';
import {
  parseInlineTokens,
  parseMarkdownBlocks,
  sanitizeHref,
} from '../features/ai/utils/markdownParser.ts';
import { parseMermaidDiagram } from '../features/ai/utils/pdf/mermaidParser.ts';

describe('csvParser', () => {
  it('handles empty and whitespace-only input safely', () => {
    const empty = parseCsv('   \n  ');
    assert.deepEqual(empty.columns, []);
    assert.deepEqual(empty.rows, []);
    assert.equal(empty.totalRows, 0);
    assert.equal(empty.truncated, false);
  });

  it('parses BOM, CRLF, quoted commas, escaped quotes, and embedded newlines', () => {
    const raw =
      '\uFEFF"Patient Name","Notes","Balance"\r\n' +
      '"Doe, Jane","Prefers ""morning"" visits\nCall ahead","$1,250.50"\r\n' +
      '"Smith, Bob","OK","0"\r\n\r\n';
    const parsed = parseCsv(raw);
    assert.equal(parsed.delimiter, ',');
    assert.deepEqual(parsed.columns, ['Patient Name', 'Notes', 'Balance']);
    assert.equal(parsed.totalRows, 2);
    assert.deepEqual(parsed.rows[0], [
      'Doe, Jane',
      'Prefers "morning" visits\nCall ahead',
      '$1,250.50',
    ]);
    assert.deepEqual(parsed.rows[1], ['Smith, Bob', 'OK', '0']);
  });

  it('normalizes ragged rows and supports headerless mode', () => {
    const parsed = parseCsv('a,b,c\n1,2\n4,5,6,7', { hasHeader: false });
    assert.deepEqual(parsed.columns, ['Column 1', 'Column 2', 'Column 3', 'Column 4']);
    assert.equal(parsed.rows.length, 3);
    assert.deepEqual(parsed.rows[1], ['1', '2', '', '']);
    assert.deepEqual(parsed.rows[2], ['4', '5', '6', '7']);
  });

  it('auto-detects tab and semicolon delimiters without being fooled by quoted commas', () => {
    const tsv = 'Name\tSummary\tAmount\nAlice\t"a, b, c"\t10\nBob\t"d, e"\t20';
    assert.equal(detectCsvDelimiter(tsv), '\t');
    assert.deepEqual(parseCsv(tsv).columns, ['Name', 'Summary', 'Amount']);

    const semi = 'Dept;Notes;Count\nCardiology;"A, B, C";12\nICU;"D, E";4';
    assert.equal(detectCsvDelimiter(semi), ';');
    assert.deepEqual(parseCsv(semi).rows[0], ['Cardiology', 'A, B, C', '12']);
  });

  it('enforces maxRows cap and reports truncation', () => {
    const csv = ['id,name', '1,a', '2,b', '3,c', '4,d'].join('\n');
    const parsed = parseCsv(csv, { maxRows: 2 });
    assert.equal(parsed.totalRows, 4);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.truncated, true);
  });

  it('identifies CSV-like text and sorts numeric/currency/percent/string cells cleanly', () => {
    assert.equal(looksLikeCsv('Name,Role\nAlice,Doctor'), true);
    assert.equal(looksLikeCsv('Just a regular sentence'), false);

    assert.ok(compareTableCells('2', '10') < 0);
    assert.ok(compareTableCells('$900', '$1,200') < 0);
    assert.ok(compareTableCells('9.5%', '12%') < 0);
    assert.ok(compareTableCells('', 'abc') > 0);
    assert.ok(compareTableCells('Ward 2', 'Ward 10') < 0);
  });
});

describe('markdownParser', () => {
  it('parses H1-H6 headings while preserving trailing hash in names like C#', () => {
    const blocks = parseMarkdownBlocks('# Title\n#### Sub C#\n###### Label ##');
    assert.deepEqual(blocks, [
      { type: 'heading', level: 1, text: 'Title' },
      { type: 'heading', level: 4, text: 'Sub C#' },
      { type: 'heading', level: 6, text: 'Label' },
    ]);
  });

  it('parses closed and unterminated streaming fenced code blocks', () => {
    const blocks = parseMarkdownBlocks('```csv\na,b\n1,2\n```\n\n~~~json\n{"ok":');
    assert.equal(blocks.length, 2);
    assert.deepEqual(blocks[0], {
      type: 'code',
      lang: 'csv',
      code: 'a,b\n1,2',
      closed: true,
    });
    assert.deepEqual(blocks[1], {
      type: 'code',
      lang: 'json',
      code: '{"ok":',
      closed: false,
    });
  });

  it('parses GFM tables with alignments, escaped pipes, and missing trailing cells', () => {
    const md = [
      '| Dept | Status | Budget |',
      '| :--- | :---: | ---: |',
      '| ICU \\| West | Active | $10,000 |',
      '| ER | Pending |',
    ].join('\n');
    const blocks = parseMarkdownBlocks(md);
    assert.equal(blocks.length, 1);
    assert.deepEqual(blocks[0], {
      type: 'table',
      headers: ['Dept', 'Status', 'Budget'],
      alignments: ['left', 'center', 'right'],
      rows: [
        ['ICU | West', 'Active', '$10,000'],
        ['ER', 'Pending', ''],
      ],
    });
  });

  it('parses task lists, nested lists, blockquotes with blank lines, and hr', () => {
    const md = [
      '> Line 1',
      '>',
      '> Line 2',
      '',
      '---',
      '',
      '- [x] Reviewed labs',
      '  - Follow up scheduled',
      '- [ ] Sign discharge note',
    ].join('\n');
    const blocks = parseMarkdownBlocks(md);
    assert.equal(blocks.length, 3);
    assert.deepEqual(blocks[0], { type: 'blockquote', lines: ['Line 1', '', 'Line 2'] });
    assert.deepEqual(blocks[1], { type: 'hr' });
    assert.equal(blocks[2].type, 'list');
    assert.equal(blocks[2].items.length, 2);
    assert.equal(blocks[2].items[0].checked, true);
    assert.equal(blocks[2].items[0].children.length, 1);
    assert.equal(blocks[2].items[1].checked, false);
  });

  it('parses inline formatting recursively and ignores snake_case underscores', () => {
    const tokens = parseInlineTokens(
      'Check `patient_id` with **bold *item***, ~~old~~, and [Docs](https://example.com).'
    );
    assert.equal(tokens[1].type, 'code');
    assert.equal(tokens[1].value, 'patient_id');
    assert.equal(tokens[3].type, 'bold');
    assert.equal(tokens[3].children[1].type, 'italic');
    assert.equal(tokens[5].type, 'strike');
    assert.deepEqual(tokens[7], {
      type: 'link',
      href: 'https://example.com',
      children: [{ type: 'text', value: 'Docs' }],
    });

    const snake = parseInlineTokens('use total_claim_count here');
    assert.deepEqual(snake, [{ type: 'text', value: 'use total_claim_count here' }]);
  });

  it('blocks unsafe link protocols and allows safe ones', () => {
    assert.equal(sanitizeHref('https://smarterhealth.org/help'), 'https://smarterhealth.org/help');
    assert.equal(sanitizeHref('http://localhost:5173/docs'), 'http://localhost:5173/docs');
    assert.equal(sanitizeHref('mailto:support@smarterhealth.org'), 'mailto:support@smarterhealth.org');
    assert.equal(sanitizeHref('/patients/123'), '/patients/123');
    assert.equal(sanitizeHref('#summary'), '#summary');

    assert.equal(sanitizeHref('javascript:alert(1)'), null);
    assert.equal(sanitizeHref('java\tscript:alert(1)'), null);
    assert.equal(sanitizeHref('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(sanitizeHref('vbscript:msgbox(1)'), null);
    assert.equal(sanitizeHref('//evil.example.com/phish'), null);
  });
});

describe('mermaidParser', () => {
  it('parses flowchart nodes, shapes, directions, and labeled/dashed edges', () => {
    const diagram = parseMermaidDiagram([
      'flowchart LR',
      '  A(Intake) --> B{Approved?}',
      '  B -->|Yes| C[Schedule]',
      '  B -.->|No| D[Review]',
    ].join('\n'));
    assert.ok(diagram && diagram.kind === 'flowchart');
    assert.equal(diagram.direction, 'LR');
    assert.equal(diagram.nodes.length, 4);
    assert.deepEqual(diagram.nodes[0], { id: 'A', label: 'Intake', shape: 'round' });
    assert.deepEqual(diagram.nodes[1], { id: 'B', label: 'Approved?', shape: 'diamond' });
    assert.deepEqual(diagram.nodes[2], { id: 'C', label: 'Schedule', shape: 'rect' });
    assert.equal(diagram.edges.length, 3);
    assert.equal(diagram.edges[1].label, 'Yes');
    assert.equal(diagram.edges[2].dashed, true);
  });

  it('parses sequenceDiagram participants and messages', () => {
    const diagram = parseMermaidDiagram([
      'sequenceDiagram',
      '  participant User',
      '  participant API',
      '  User->>API: Submit pre-auth',
      '  API-->>User: Confirmation ID',
    ].join('\n'));
    assert.ok(diagram && diagram.kind === 'sequence');
    assert.deepEqual(diagram.participants, ['User', 'API']);
    assert.equal(diagram.messages.length, 2);
    assert.equal(diagram.messages[0].dashed, false);
    assert.equal(diagram.messages[1].dashed, true);
  });

  it('returns null for unsupported or empty mermaid sources', () => {
    assert.equal(parseMermaidDiagram(''), null);
    assert.equal(parseMermaidDiagram('pie\n  "A" : 10'), null);
  });
});
