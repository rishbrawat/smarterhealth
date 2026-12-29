import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const SCAN_DIRS = ['app', 'features', 'shared'];
const ALLOWED_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);

const RULES = [
  {
    id: 'no-console-log',
    pattern: /\bconsole\.log\s*\(/g,
    message: 'Avoid console.log in application source code.',
  },
  {
    id: 'no-debugger',
    pattern: /\bdebugger\s*;?/g,
    message: 'Remove debugger statements.',
  },
  {
    id: 'no-hardcoded-api-key',
    pattern: /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[0-9A-Za-z]{20,})\b/g,
    message: 'Potential hardcoded API key or secret detected.',
  },
  {
    id: 'no-static-ai-exporters-import',
    pattern: /^\s*(?:import|export)\s+(?:[^;]*?\s+from\s+)?['"][^'"]*aiExporters(?:\.ts)?['"]/gm,
    message: 'aiExporters must be dynamically imported (import(...)) to keep the initial bundle small.',
  },
];

function collectFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (ALLOWED_EXTS.has(extname(entry))) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Replaces JS/TS comments with spaces while keeping newlines intact so line numbers stay accurate.
 */
function stripCommentsPreserveLines(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, (match) =>
    match.replace(/[^\n]/g, ' ')
  );
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

const files = SCAN_DIRS.flatMap((dir) => collectFiles(join(ROOT_DIR, dir)));
const violations = [];

for (const filePath of files) {
  const raw = readFileSync(filePath, 'utf8');
  const scrubbed = stripCommentsPreserveLines(raw);
  const relPath = relative(ROOT_DIR, filePath);

  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    let match;
    while ((match = rule.pattern.exec(scrubbed)) !== null) {
      violations.push({
        file: relPath,
        line: lineNumberAt(scrubbed, match.index),
        rule: rule.id,
        message: rule.message,
      });
    }
  }
}

if (violations.length > 0) {
  for (const v of violations) {
    console.error(`${v.file}:${v.line}: [${v.rule}] ${v.message}`);
  }
  console.error(`\nLint failed with ${violations.length} violation(s) across ${files.length} files.`);
  process.exit(1);
}

console.log(`Lint passed (${files.length} files checked, ${RULES.length} rules).`);
