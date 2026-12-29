import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

interface CopilotMessageBodyProps {
  text: string;
  animate?: boolean;
  isStreaming?: boolean;
  onTypingProgress?: () => void;
  onTypingComplete?: () => void;
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, `code`, or *italic*
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded-[3px] bg-[var(--surface-subtle)] border border-[var(--rule)] font-mono text-[0.86em] text-[var(--ink)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

function renderMarkdownBlocks(markdown: string): React.ReactNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <div
          key={`code-${blockKey++}`}
          className="my-2 rounded-md border border-[var(--rule)] bg-[var(--canvas)] overflow-hidden"
        >
          {lang && (
            <div className="px-3 py-1 border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[10px] font-mono uppercase tracking-wide text-[var(--ink-muted)]">
              {lang}
            </div>
          )}
          <pre className="p-3 overflow-x-auto text-[12px] font-mono leading-relaxed text-[var(--ink-secondary)]">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="my-3 border-[var(--rule)]" />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].trim();
      const cls =
        level === 1
          ? 'text-[15px] font-semibold text-[var(--ink)] mt-3 mb-1'
          : level === 2
            ? 'text-[14px] font-semibold text-[var(--ink)] mt-2.5 mb-1'
            : 'text-[13px] font-semibold text-[var(--ink)] mt-2 mb-0.5';
      blocks.push(
        <div key={`h-${blockKey++}`} className={cls}>
          {renderInline(content, `h-${blockKey}`)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${blockKey++}`}
          className="my-2 pl-3 border-l-2 border-[var(--accent-border)] text-[var(--ink-secondary)] italic space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi}>{renderInline(ql, `bq-${blockKey}-${qi}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${blockKey++}`} className="my-1.5 space-y-1 pl-4 list-disc marker:text-[var(--ink-muted)]">
          {items.map((item, idx) => (
            <li key={idx} className="leading-[1.6] text-[var(--ink-secondary)]">
              {renderInline(item, `ul-${blockKey}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${blockKey++}`} className="my-1.5 space-y-1 pl-4 list-decimal marker:text-[var(--ink-muted)]">
          {items.map((item, idx) => (
            <li key={idx} className="leading-[1.6] text-[var(--ink-secondary)]">
              {renderInline(item, `ol-${blockKey}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (combine contiguous normal lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('> ') &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p key={`p-${blockKey++}`} className="leading-[1.65] text-[var(--ink)]">
        {paraLines.map((pl, pi) => (
          <Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `p-${blockKey}-${pi}`)}
          </Fragment>
        ))}
      </p>
    );
  }

  return blocks;
}

export function CopilotMessageBody({
  text,
  animate = false,
  isStreaming = false,
  onTypingProgress,
  onTypingComplete,
}: CopilotMessageBodyProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const shouldAnimate = !isStreaming && animate && !prefersReducedMotion && text.length > 0;
  const [visibleLength, setVisibleLength] = useState<number>(
    isStreaming ? text.length : shouldAnimate ? 0 : text.length
  );
  const completedRef = useRef(false);
  const progressRef = useRef(onTypingProgress);
  const completeRef = useRef(onTypingComplete);

  progressRef.current = onTypingProgress;
  completeRef.current = onTypingComplete;

  useEffect(() => {
    if (isStreaming) {
      completedRef.current = false;
      setVisibleLength(text.length);
      progressRef.current?.();
      return;
    }

    if (!shouldAnimate) {
      setVisibleLength(text.length);
      if (!completedRef.current) {
        completedRef.current = true;
        completeRef.current?.();
      }
      return;
    }

    completedRef.current = false;
    setVisibleLength(0);

    // Scale step size so short replies feel typed and long replies finish in ~1.8s
    const total = text.length;
    const targetTicks = Math.min(95, Math.max(24, Math.ceil(total / 6)));
    const charsPerTick = Math.max(2, Math.ceil(total / targetTicks));
    let cursor = 0;

    const timer = window.setInterval(() => {
      cursor += charsPerTick;
      // Snap forward to the end of the current word for smoother reading
      while (cursor < total && !/\s/.test(text[cursor]) && cursor - charsPerTick < total - 1) {
        cursor++;
        if (cursor % (charsPerTick + 6) === 0) break;
      }

      if (cursor >= total) {
        window.clearInterval(timer);
        setVisibleLength(total);
        if (!completedRef.current) {
          completedRef.current = true;
          completeRef.current?.();
        }
      } else {
        setVisibleLength(cursor);
        progressRef.current?.();
      }
    }, 20);

    return () => window.clearInterval(timer);
  }, [text, shouldAnimate, isStreaming]);

  const isTyping = isStreaming || (shouldAnimate && visibleLength < text.length);
  const displayed = isStreaming ? text : shouldAnimate && visibleLength < text.length ? text.slice(0, visibleLength) : text;
  const renderedBlocks = useMemo(() => renderMarkdownBlocks(displayed), [displayed]);

  return (
    <div className="space-y-2 text-[13.5px] sm:text-[14px] break-words">
      {renderedBlocks}
      {isTyping && (
        <span
          aria-hidden="true"
          className="inline-block w-[6px] h-[14px] ml-0.5 align-middle rounded-[1px] bg-[var(--accent)] animate-pulse"
        />
      )}
    </div>
  );
}
