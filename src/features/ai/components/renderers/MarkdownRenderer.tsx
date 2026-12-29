import { Fragment, useMemo } from 'react';
import {
  parseInlineTokens,
  parseMarkdownBlocks,
  type InlineToken,
  type ListItemNode,
  type TableAlign,
} from '../../utils/markdownParser';
import { CodeBlockCard } from './CodeBlockCard';

interface MarkdownRendererProps {
  markdown: string;
  compact?: boolean;
  /** Disables nested markdown preview toggles (prevents infinite nesting). */
  allowNestedPreview?: boolean;
}

const ALIGN_CLASS: Record<TableAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

const HEADING_CLASS: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: 'text-[15.5px] font-semibold text-[var(--ink)] mt-3.5 mb-1',
  2: 'text-[14.5px] font-semibold text-[var(--ink)] mt-3 mb-1',
  3: 'text-[13.5px] font-semibold text-[var(--ink)] mt-2.5 mb-0.5',
  4: 'text-[13px] font-semibold text-[var(--ink)] mt-2 mb-0.5',
  5: 'text-[12.5px] font-semibold text-[var(--ink-secondary)] mt-2 mb-0.5',
  6: 'text-[12px] font-semibold uppercase tracking-wide text-[var(--ink-muted)] mt-2 mb-0.5',
};

function renderInlineTokens(tokens: InlineToken[], keyPrefix: string): React.ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case 'text':
        return <Fragment key={key}>{token.value}</Fragment>;
      case 'code':
        return (
          <code
            key={key}
            className="px-1.5 py-0.5 rounded-[3px] bg-[var(--surface-subtle)] border border-[var(--rule)] font-mono text-[0.86em] text-[var(--ink)]"
          >
            {token.value}
          </code>
        );
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-[var(--ink)]">
            {renderInlineTokens(token.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineTokens(token.children, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="line-through text-[var(--ink-muted)]">
            {renderInlineTokens(token.children, key)}
          </del>
        );
      case 'link': {
        const isExternal = /^https?:/i.test(token.href);
        return (
          <a
            key={key}
            href={token.href}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="text-[var(--accent)] underline underline-offset-2 decoration-[var(--accent-border)] hover:decoration-[var(--accent)] break-all"
          >
            {renderInlineTokens(token.children, key)}
          </a>
        );
      }
    }
  });
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  return renderInlineTokens(parseInlineTokens(text), keyPrefix);
}

function renderListItems(
  items: ListItemNode[],
  ordered: boolean,
  keyPrefix: string
): React.ReactNode {
  const hasTasks = !ordered && items.some((item) => item.checked !== undefined);
  const Tag = ordered ? 'ol' : 'ul';
  const listClass = hasTasks
    ? 'my-1.5 space-y-1 pl-1 list-none'
    : ordered
      ? 'my-1.5 space-y-1 pl-5 list-decimal marker:text-[var(--ink-muted)]'
      : 'my-1.5 space-y-1 pl-5 list-disc marker:text-[var(--ink-muted)]';

  return (
    <Tag className={listClass}>
      {items.map((item, idx) => {
        const itemKey = `${keyPrefix}-${idx}`;
        return (
          <li key={itemKey} className="leading-[1.6] text-[var(--ink-secondary)]">
            {item.checked !== undefined ? (
              <span className="inline-flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={item.checked}
                  readOnly
                  tabIndex={-1}
                  aria-label={item.checked ? 'Completed task' : 'Open task'}
                  className="mt-1 w-3.5 h-3.5 rounded-sm accent-[var(--accent)] pointer-events-none shrink-0"
                />
                <span className={item.checked ? 'line-through text-[var(--ink-muted)]' : ''}>
                  {renderInline(item.content, itemKey)}
                </span>
              </span>
            ) : (
              renderInline(item.content, itemKey)
            )}
            {item.children.length > 0 &&
              renderListItems(item.children, Boolean(item.orderedChild), `${itemKey}-sub`)}
          </li>
        );
      })}
    </Tag>
  );
}

export function MarkdownRenderer({
  markdown,
  compact = false,
  allowNestedPreview = true,
}: MarkdownRendererProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);

  return (
    <div className={`space-y-2 break-words ${compact ? 'text-[13px]' : 'text-[13.5px] sm:text-[14px]'}`}>
      {blocks.map((block, idx) => {
        const key = `md-${idx}`;
        switch (block.type) {
          case 'heading': {
            const HeadingTag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
            return (
              <HeadingTag key={key} className={HEADING_CLASS[block.level]}>
                {renderInline(block.text, key)}
              </HeadingTag>
            );
          }

          case 'code':
            return (
              <CodeBlockCard
                key={key}
                lang={block.lang}
                code={block.code}
                closed={block.closed}
                renderMarkdownPreview={
                  allowNestedPreview
                    ? (inner) => (
                        <MarkdownRenderer
                          markdown={inner}
                          compact
                          allowNestedPreview={false}
                        />
                      )
                    : undefined
                }
              />
            );

          case 'hr':
            return <hr key={key} className="my-3 border-[var(--rule)]" />;

          case 'blockquote':
            return (
              <blockquote
                key={key}
                className="my-2 pl-3 border-l-2 border-[var(--accent-border)] text-[var(--ink-secondary)] italic space-y-1"
              >
                {block.lines.map((ql, qi) =>
                  ql.trim() ? (
                    <p key={qi}>{renderInline(ql, `${key}-${qi}`)}</p>
                  ) : (
                    <div key={qi} className="h-2" />
                  )
                )}
              </blockquote>
            );

          case 'table':
            return (
              <div
                key={key}
                className="my-2 rounded-md border border-[var(--rule)] overflow-hidden bg-[var(--surface)]"
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px] border-collapse">
                    <thead className="bg-[var(--canvas)] border-b border-[var(--rule)] text-[var(--ink)]">
                      <tr>
                        {block.headers.map((header, hi) => (
                          <th
                            key={hi}
                            className={`px-3 py-2 font-semibold whitespace-nowrap ${
                              ALIGN_CLASS[block.alignments[hi] ?? 'left']
                            }`}
                          >
                            {renderInline(header, `${key}-h-${hi}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--rule)]">
                      {block.rows.map((row, ri) => (
                        <tr key={ri} className="hover:bg-[var(--surface-hover)]/50 transition-colors">
                          {row.map((cell, ci) => (
                            <td
                              key={ci}
                              className={`px-3 py-1.5 text-[var(--ink-secondary)] ${
                                ALIGN_CLASS[block.alignments[ci] ?? 'left']
                              }`}
                            >
                              {renderInline(cell, `${key}-r-${ri}-${ci}`)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );

          case 'list':
            return <Fragment key={key}>{renderListItems(block.items, block.ordered, key)}</Fragment>;

          case 'paragraph':
            return (
              <p key={key} className="leading-[1.65] text-[var(--ink)]">
                {block.lines.map((pl, pi) => (
                  <Fragment key={pi}>
                    {pi > 0 && <br />}
                    {renderInline(pl, `${key}-${pi}`)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}
