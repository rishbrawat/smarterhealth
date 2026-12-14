import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import {
  PREAUTH_STATUS_OPTIONS,
  type PatientRecord,
  type PreAuthSortField,
  type PreAuthStatus,
  type PreAuthorizationRecord,
  type SortDirection,
} from '../../shared/types/healthcare';
import {
  AlertBanner,
  EmptyLedger,
  LedgerPaginationBar,
  PageHeader,
  SegmentedControl,
  SortableHeader,
} from '../../shared/ui/Primitives';
import { downloadCsv } from '../../shared/utils/csvExport';
import {
  formatEditorialDate,
  preAuthStatusInk,
  urgencyInk,
} from '../../shared/utils/formatters';
import { PreAuthComposerForm } from './PreAuthComposerForm';
import { PreAuthDecisionDrawer } from './PreAuthDecisionDrawer';

interface PreAuthorizationPageProps {
  canCreate: boolean;
  canUpdateStatus: boolean;
  onGoToRegistration: () => void;
}

type StatusFilter = '' | PreAuthStatus;

export function PreAuthorizationPage({
  canCreate,
  canUpdateStatus,
  onGoToRegistration,
}: PreAuthorizationPageProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const [records, setRecords] = useState<PreAuthorizationRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);

  const [sortBy, setSortBy] = useState<PreAuthSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [prefillPatient, setPrefillPatient] = useState<PatientRecord | null>(null);
  const [showComposer, setShowComposer] = useState(false);
  const [selected, setSelected] = useState<PreAuthorizationRecord | null>(null);

  useEffect(() => {
    const state = location.state as {
      prefillPatient?: PatientRecord;
      inspectPreAuth?: PreAuthorizationRecord;
    } | null;
    if (state?.prefillPatient && canCreate) {
      setPrefillPatient(state.prefillPatient);
      setShowComposer(true);
      navigate(location.pathname, { replace: true, state: null });
    } else if (state?.inspectPreAuth) {
      setSelected(state.inspectPreAuth);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [canCreate, location.pathname, location.state, navigate]);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [authPage, patientPage] = await Promise.all([
          apiClient.getPreAuthorizations(
            {
              status: statusFilter || undefined,
              search: search.trim() || undefined,
              sortBy,
              sortDir,
              pageNumber: page,
              pageSize,
            },
            signal
          ),
          canCreate
            ? apiClient.getPatients({ pageSize: 100, sortBy: 'lastName', sortDir: 'asc' }, signal)
            : Promise.resolve(null),
        ]);
        setRecords(authPage.items);
        setTotalCount(authPage.totalCount);
        setTotalPages(authPage.totalPages);
        if (patientPage) {
          setPatients(patientPage.items);
        }
      } catch (err: unknown) {
        if (!isAbortError(err)) {
          setError(
            err instanceof Error ? err.message : 'Unable to load pre-authorization requests.'
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [statusFilter, search, sortBy, sortDir, page, pageSize, canCreate]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadData(controller.signal);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadData]);

  function handleSort(field: PreAuthSortField) {
    setPage(1);
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'createdAt' ? 'desc' : 'asc');
    }
  }

  function handleExportCsv() {
    downloadCsv(
      'smarterhealth-preauth',
      [
        { header: 'Reference', value: (r) => r.referenceNumber },
        { header: 'Patient MRN', value: (r) => r.patientMRN },
        { header: 'Patient Name', value: (r) => r.patientName },
        { header: 'Insurance Provider', value: (r) => r.insuranceProvider },
        { header: 'Policy Number', value: (r) => r.policyNumber },
        { header: 'Diagnosis Code', value: (r) => r.diagnosisCode },
        { header: 'Diagnosis Description', value: (r) => r.diagnosisDescription },
        { header: 'Procedure Code', value: (r) => r.procedureCode },
        { header: 'Procedure Description', value: (r) => r.procedureDescription },
        { header: 'Service Date', value: (r) => r.requestedServiceDate },
        { header: 'Urgency', value: (r) => r.urgencyLevel },
        { header: 'Status', value: (r) => r.status },
        { header: 'Estimated Cost', value: (r) => r.estimatedCost },
        { header: 'Payer Auth Code', value: (r) => r.payerAuthorizationCode },
        { header: 'Submitted At', value: (r) => r.createdAt },
      ],
      records
    );
    toast.success(`Exported ${records.length} pre-authorization records to CSV.`);
  }

  const hasFilters = Boolean(search || statusFilter);

  return (
    <div className="space-y-6">
      <div className={`space-y-6 ${selected ? 'no-print' : ''}`}>
        <PageHeader
          eyebrow={`${totalCount} ${totalCount === 1 ? 'request' : 'requests'} in queue`}
          title="Pre-Authorization"
          subtitle="Initiate payer authorization requests, document ICD-10 and CPT medical necessity, and track determination milestones."
          actions={
            <>
              <button
                type="button"
                disabled={records.length === 0}
                onClick={handleExportCsv}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-45 rounded-sm transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setShowComposer((prev) => !prev)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{showComposer ? 'Hide Request Form' : 'New Pre-Authorization'}</span>
                </button>
              )}
            </>
          }
        />

        {successNotice && (
          <AlertBanner
            tone="success"
            message={successNotice}
            onDismiss={() => setSuccessNotice(null)}
          />
        )}

        {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

        {showComposer && canCreate && (
          <PreAuthComposerForm
            patients={patients}
            initialPatient={prefillPatient}
            onCancel={() => {
              setShowComposer(false);
              setPrefillPatient(null);
            }}
            onCreated={(created) => {
              setShowComposer(false);
              setPrefillPatient(null);
              const message = `Submitted pre-authorization ${created.referenceNumber} for ${created.patientName}.`;
              setSuccessNotice(message);
              toast.success(message);
              setPage(1);
              void loadData();
            }}
            onGoToRegistration={onGoToRegistration}
          />
        )}

        {/* Search & Status Strip */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-4 flex flex-col xl:flex-row items-stretch xl:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--ink-placeholder)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by reference, patient name, MRN, payer, ICD-10, or CPT code..."
              className="w-full h-10 pl-10 pr-3.5 text-sm bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="overflow-x-auto">
            <SegmentedControl<StatusFilter>
              ariaLabel="Filter pre-authorizations by status"
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All' },
                ...PREAUTH_STATUS_OPTIONS.map((st) => ({ value: st, label: st })),
              ]}
            />
          </div>
        </div>

        {/* Swiss Pre-Authorization Ledger Table */}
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
                    onClick={() => setShowComposer(true)}
                    className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm whitespace-nowrap"
                  >
                    Initiate Pre-Authorization
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 text-[11px] font-medium text-[var(--ink-muted)]">
                      <SortableHeader
                        label="Reference"
                        field="referenceNumber"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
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
                        onSort={handleSort}
                        className="py-3 px-4"
                      />
                      <SortableHeader
                        label="Urgency"
                        field="urgencyLevel"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
                        className="py-3 px-4"
                      />
                      <SortableHeader
                        label="Status"
                        field="status"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
                        className="py-3 px-4"
                      />
                      <th className="py-3 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rule)] text-sm">
                    {records.map((item) => (
                      <tr
                        key={item.preAuthId}
                        onClick={() => setSelected(item)}
                        className="hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-5 font-mono text-xs tabular-nums font-medium text-[var(--accent)] whitespace-nowrap">
                          <div>{item.referenceNumber}</div>
                          {item.payerAuthorizationCode && (
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              Auth {item.payerAuthorizationCode}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[var(--ink)]">{item.patientName}</div>
                          <div className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                            {item.patientMRN}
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
                          className="py-3 px-5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setSelected(item)}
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
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
              />
            </>
          )}
        </section>
      </div>

      <PreAuthDecisionDrawer
        record={selected}
        canUpdateStatus={canUpdateStatus}
        onClose={() => setSelected(null)}
        onUpdated={(updated) => {
          setSelected(updated);
          void loadData();
        }}
      />
    </div>
  );
}
