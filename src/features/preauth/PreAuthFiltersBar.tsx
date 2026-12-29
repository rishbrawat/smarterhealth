import { Search, X } from 'lucide-react';
import { PREAUTH_STATUS_OPTIONS } from '../../shared/types/healthcare';
import { SegmentedControl } from '../../shared/ui/Primitives';
import type { PreAuthStatusFilter } from './usePreAuthQueue';

interface PreAuthFiltersBarProps {
  search: string;
  statusFilter: PreAuthStatusFilter;
  onSearchChange: (value: string) => void;
  onStatusChange: (value: PreAuthStatusFilter) => void;
}

export function PreAuthFiltersBar({
  search,
  statusFilter,
  onSearchChange,
  onStatusChange,
}: PreAuthFiltersBarProps) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-4 flex flex-col xl:flex-row items-stretch xl:items-center gap-3">
      <div className="relative flex-1">
        <Search className="w-4 h-4 text-[var(--ink-placeholder)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search by reference, patient name, MRN, payer, ICD-10, or CPT code..."
          className="w-full h-10 pl-10 pr-9 text-sm bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] focus:outline-none focus:border-[var(--accent)]"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Clear search"
            className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <SegmentedControl<PreAuthStatusFilter>
          ariaLabel="Filter pre-authorizations by status"
          value={statusFilter}
          onChange={onStatusChange}
          options={[
            { value: '', label: 'All' },
            ...PREAUTH_STATUS_OPTIONS.map((st) => ({ value: st, label: st })),
          ]}
        />
      </div>
    </div>
  );
}
