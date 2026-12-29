import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { SortDirection } from '../types/healthcare';

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="pb-6 border-b border-[var(--rule)] flex flex-col md:flex-row md:items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <div className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">{eyebrow}</div>
        )}
        <h1 className="mt-1 text-[1.85rem] leading-tight font-medium tracking-tight text-[var(--ink)]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)] max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3 shrink-0">{actions}</div>}
    </div>
  );
}

export function AlertBanner({
  tone,
  message,
  onDismiss,
}: {
  tone: 'error' | 'success' | 'warning';
  message: string;
  onDismiss?: () => void;
}) {
  const styles =
    tone === 'error'
      ? 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-ink)]'
      : tone === 'warning'
        ? 'bg-[var(--alert-warn-bg)] border-[var(--alert-warn-border)] text-[var(--alert-warn-ink)]'
        : 'bg-[var(--alert-success-bg)] border-[var(--alert-success-border)] text-[var(--alert-success-ink)]';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`px-4 py-3 text-sm border rounded-md flex items-center justify-between gap-4 ${styles}`}
    >
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-medium opacity-75 hover:opacity-100 whitespace-nowrap"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-md"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              active
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function DrawerPanel({
  open,
  onClose,
  eyebrow,
  title,
  headerActions,
  widthClass = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  eyebrow?: string;
  title: string;
  headerActions?: ReactNode;
  widthClass?: string;
  children: ReactNode;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end no-print">
      <div
        className="fixed inset-0 bg-[var(--scrim)] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-50 w-full ${widthClass} bg-[var(--surface)] h-full border-l border-[var(--rule)] flex flex-col`}
      >
        <div className="px-7 py-5 border-b border-[var(--rule)] flex items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow && (
              <div className="text-xs font-mono tabular-nums text-[var(--accent)]">{eyebrow}</div>
            )}
            <h2 className="mt-1 text-xl font-medium text-[var(--ink)] truncate">{title}</h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] rounded-sm transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-7 py-6">{children}</div>
      </div>
    </div>
  );
}

export function EmptyLedger({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="px-7 py-10">
      <div className="text-base font-medium font-[var(--font-display)] text-[var(--ink)]">
        {title}
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)] max-w-md">
        {description}
      </p>
      {actions && <div className="mt-5 flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

export function SortableHeader<T extends string>({
  label,
  field,
  activeField,
  direction,
  onSort,
  className = '',
}: {
  label: string;
  field: T;
  activeField: T;
  direction: SortDirection;
  onSort: (field: T) => void;
  className?: string;
}) {
  const isActive = activeField === field;
  const Icon = !isActive ? ArrowUpDown : direction === 'asc' ? ArrowUp : ArrowDown;

  return (
    <th className={className} aria-sort={isActive ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
          isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
        }`}
      >
        <span>{label}</span>
        <Icon className="w-3 h-3 shrink-0" />
      </button>
    </th>
  );
}

export function LedgerPaginationBar({
  page,
  totalPages,
  totalCount,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const start = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(totalCount, page * pageSize);

  const handlePageChange = (nextPage: number) => {
    onPageChange(nextPage);
    if (typeof window !== 'undefined' && window.scrollY > 180) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="px-5 py-3.5 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/55 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--ink-secondary)]">
      <div className="font-mono tabular-nums">
        Showing {start}–{end} of {totalCount}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center gap-2">
          <span className="text-[var(--ink-muted)]">Rows</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-8 px-2 text-xs font-mono tabular-nums bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          >
            {[10, 25, 50].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => handlePageChange(page - 1)}
            aria-label="Previous page"
            className="p-1.5 bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-40 rounded-sm text-[var(--ink)] transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono tabular-nums min-w-[78px] text-center">
            Page {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(page + 1)}
            aria-label="Next page"
            className="p-1.5 bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-40 rounded-sm text-[var(--ink)] transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

const INPUT_BASE =
  'mt-1.5 w-full h-10 px-3 text-sm bg-[var(--surface)] border rounded-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] transition-colors focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15';

export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & {
    label: string;
    id: string;
    provenance?: 'extracted' | null;
    missingHighlight?: boolean;
    mono?: boolean;
    error?: string;
  }
>(function TextField(
  { label, id, provenance, missingHighlight, mono, error, className = '', ...props },
  ref
) {
  const borderClass = error
    ? 'border-[var(--status-denied)] focus:border-[var(--status-denied)] focus:ring-[var(--status-denied)]/15'
    : missingHighlight
      ? 'border-[var(--status-pending)] bg-[var(--alert-warn-bg)]'
      : 'border-[var(--rule-strong)] hover:border-[var(--ink-muted)]';

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[var(--ink-secondary)]">
          {label}
        </label>
        {provenance === 'extracted' && !error && (
          <span className="text-[11px] font-medium text-[var(--accent)]">Extracted</span>
        )}
        {missingHighlight && !error && (
          <span className="text-[11px] font-medium text-[var(--status-pending)]">Needs input</span>
        )}
      </div>
      <input
        ref={ref}
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${INPUT_BASE} ${borderClass} ${mono ? 'font-mono tabular-nums' : ''}`}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-[var(--status-denied)]">
          {error}
        </p>
      )}
    </div>
  );
});

export const SelectField = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & {
    label: string;
    id: string;
    provenance?: 'extracted' | null;
    missingHighlight?: boolean;
    error?: string;
    children: ReactNode;
  }
>(function SelectField(
  { label, id, provenance, missingHighlight, error, children, className = '', ...props },
  ref
) {
  const borderClass = error
    ? 'border-[var(--status-denied)] focus:border-[var(--status-denied)] focus:ring-[var(--status-denied)]/15'
    : missingHighlight
      ? 'border-[var(--status-pending)] bg-[var(--alert-warn-bg)]'
      : 'border-[var(--rule-strong)] hover:border-[var(--ink-muted)]';

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[var(--ink-secondary)]">
          {label}
        </label>
        {provenance === 'extracted' && !error && (
          <span className="text-[11px] font-medium text-[var(--accent)]">Extracted</span>
        )}
        {missingHighlight && !error && (
          <span className="text-[11px] font-medium text-[var(--status-pending)]">Needs input</span>
        )}
      </div>
      <select
        ref={ref}
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${INPUT_BASE} ${borderClass}`}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-[var(--status-denied)]">
          {error}
        </p>
      )}
    </div>
  );
});

export const TextareaField = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & {
    label: string;
    id: string;
    error?: string;
  }
>(function TextareaField({ label, id, error, className = '', ...props }, ref) {
  const borderClass = error
    ? 'border-[var(--status-denied)] focus:border-[var(--status-denied)] focus:ring-[var(--status-denied)]/15'
    : 'border-[var(--rule-strong)] hover:border-[var(--ink-muted)] focus:border-[var(--accent)] focus:ring-[var(--accent)]/15';

  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-medium text-[var(--ink-secondary)]">
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`mt-1.5 w-full px-3.5 py-2.5 text-sm bg-[var(--surface)] border rounded-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] transition-colors focus:outline-none focus:ring-2 ${borderClass}`}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-[var(--status-denied)]">
          {error}
        </p>
      )}
    </div>
  );
});
