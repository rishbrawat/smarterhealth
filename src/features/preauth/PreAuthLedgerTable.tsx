import type {
  PreAuthSortField,
  PreAuthorizationRecord,
  SortDirection,
} from '../../shared/types/healthcare';
import { AvatarChip } from '../../shared/ui/AvatarChip';
import {
  EmptyLedger,
  LedgerPaginationBar,
  SortableHeader,
} from '../../shared/ui/Primitives';
import {
  formatEditorialDate,
  preAuthStatusInk,
  urgencyInk,
} from '../../shared/utils/formatters';

interface PreAuthLedgerTableProps {
  records: PreAuthorizationRecord[];
  loading: boolean;
  hasFilters: boolean;
  canCreate: boolean;
  showComposer: boolean;
  sortBy: PreAuthSortField;
  sortDir: SortDirection;
  page: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
  checkedRows: Record<string, PreAuthorizationRecord>;
  allOnPageChecked: boolean;
  onSort: (field: PreAuthSortField) => void;
  onTogglePageChecked: () => void;
  onToggleRowChecked: (item: PreAuthorizationRecord) => void;
  onSelectRecord: (item: PreAuthorizationRecord) => void;
  onExportSingle: (item: PreAuthorizationRecord) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onOpenComposer: () => void;
}

export function PreAuthLedgerTable({
  records,
  loading,
  hasFilters,
  canCreate,
  showComposer,
  sortBy,
  sortDir,
  page,
  pageSize,
  totalPages,
  totalCount,
  checkedRows,
  allOnPageChecked,
  onSort,
  onTogglePageChecked,
  onToggleRowChecked,
  onSelectRecord,
  onExportSingle,
  onPageChange,
  onPageSizeChange,
  onOpenComposer,
}: PreAuthLedgerTableProps) {
  return (
    <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
      {loading ? (
        <div className="p-6 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-11 bg-[var(--surface-subtle)] rounded-sm animate-pulse" />
          ))}
        </div>
      ) : records.length === 0 ? (
        <EmptyLedger
          title={
            hasFilters
              ? 'No matching pre-authorization requests'
              : 'No pre-authorization requests submitted yet'
          }
          description={
            hasFilters
              ? 'Adjust or clear your active search and status filters.'
              : 'Initiate a pre-authorization request for a registered patient to begin tracking payer determinations.'
          }
          actions={
            canCreate && !hasFilters && !showComposer ? (
              <button
                type="button"
                onClick={onOpenComposer}
                className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm whitespace-nowrap"
              >
                Initiate Pre-Authorization
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="overflow-auto max-h-[66vh]">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] backdrop-blur-xs">
                <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--ink-muted)]">
                  <th className="py-3 pl-5 pr-2 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all requests on page"
                      checked={allOnPageChecked}
                      onChange={onTogglePageChecked}
                      className="accent-[var(--accent)] cursor-pointer"
                    />
                  </th>
                  <SortableHeader
                    label="Reference"
                    field="referenceNumber"
                    activeField={sortBy}
                    direction={sortDir}
                    onSort={onSort}
                    className="py-3 px-5"
                  />
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Payer &amp; Policy</th>
                  <th className="py-3 px-4">Procedure / Diagnosis</th>
                  <SortableHeader
                    label="Service Date"
                    field="requestedServiceDate"
                    activeField={sortBy}
                    direction={sortDir}
                    onSort={onSort}
                    className="py-3 px-4"
                  />
                  <SortableHeader
                    label="Urgency"
                    field="urgencyLevel"
                    activeField={sortBy}
                    direction={sortDir}
                    onSort={onSort}
                    className="py-3 px-4"
                  />
                  <SortableHeader
                    label="Status"
                    field="status"
                    activeField={sortBy}
                    direction={sortDir}
                    onSort={onSort}
                    className="py-3 px-4"
                  />
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)] text-sm">
                {records.map((item) => (
                  <tr
                    key={item.preAuthId}
                    onClick={() => onSelectRecord(item)}
                    className="hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                  >
                    <td className="py-3 pl-5 pr-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.referenceNumber}`}
                        checked={Boolean(checkedRows[item.preAuthId])}
                        onChange={() => onToggleRowChecked(item)}
                        className="accent-[var(--accent)] cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-5 font-mono text-xs tabular-nums font-medium text-[var(--accent)] whitespace-nowrap">
                      <div>{item.referenceNumber}</div>
                      {item.payerAuthorizationCode && (
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          Auth {item.payerAuthorizationCode}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <AvatarChip name={item.patientName} size="xs" />
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.patientName}</div>
                          <div className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                            {item.patientMRN}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="text-[var(--ink)]">{item.insuranceProvider}</div>
                      <div className="font-mono tabular-nums text-[var(--ink-muted)]">
                        {item.policyNumber}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="text-[var(--ink)] truncate max-w-[240px]">
                        <span className="font-mono font-medium text-[var(--ink-secondary)] mr-1.5">
                          {item.procedureCode}
                        </span>
                        {item.procedureDescription}
                      </div>
                      <div className="text-[var(--ink-muted)] truncate max-w-[240px]">
                        <span className="font-mono mr-1.5">{item.diagnosisCode}</span>
                        {item.diagnosisDescription}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-[var(--ink-secondary)] whitespace-nowrap">
                      {formatEditorialDate(item.requestedServiceDate)}
                    </td>
                    <td
                      className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${urgencyInk(item.urgencyLevel)}`}
                    >
                      {item.urgencyLevel}
                    </td>
                    <td
                      className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${preAuthStatusInk(item.status)}`}
                    >
                      {item.status}
                    </td>
                    <td
                      className="py-3 px-5 text-right whitespace-nowrap space-x-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onExportSingle(item)}
                        className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:underline"
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectRecord(item)}
                        className="text-xs font-medium text-[var(--accent)] hover:underline"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <LedgerPaginationBar
            page={page}
            totalPages={totalPages}
            totalCount={totalCount}
            pageSize={pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </>
      )}
    </section>
  );
}
