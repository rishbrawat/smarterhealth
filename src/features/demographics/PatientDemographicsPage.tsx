import { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import {
  GENDER_OPTIONS,
  type PatientRecord,
  type PatientSortField,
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
import { formatEditorialDate } from '../../shared/utils/formatters';
import { PatientDossierDrawer } from './PatientDossierDrawer';

interface PatientDemographicsPageProps {
  canEdit: boolean;
  onStartRegistration: () => void;
  onStartPreAuthForPatient: (patient: PatientRecord) => void;
}

export function PatientDemographicsPage({
  canEdit,
  onStartRegistration,
  onStartPreAuthForPatient,
}: PatientDemographicsPageProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);

  const [sortBy, setSortBy] = useState<PatientSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'' | 'Manual' | 'AI'>('');
  const [selected, setSelected] = useState<PatientRecord | null>(null);

  useEffect(() => {
    const state = location.state as { inspectPatient?: PatientRecord } | null;
    if (state?.inspectPatient) {
      setSelected(state.inspectPatient);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate]);

  const loadPatients = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await apiClient.getPatients(
          {
            search: search.trim() || undefined,
            gender: genderFilter || undefined,
            registrationSource: sourceFilter || undefined,
            sortBy,
            sortDir,
            pageNumber: page,
            pageSize,
          },
          signal
        );
        setPatients(result.items);
        setTotalCount(result.totalCount);
        setTotalPages(result.totalPages);
      } catch (err: unknown) {
        if (!isAbortError(err)) {
          setError(err instanceof Error ? err.message : 'Unable to load patient demographics.');
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [search, genderFilter, sourceFilter, sortBy, sortDir, page, pageSize]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadPatients(controller.signal);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadPatients]);

  function handleSort(field: PatientSortField) {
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
      'smarterhealth-patients',
      [
        { header: 'MRN', value: (p) => p.mrn },
        { header: 'First Name', value: (p) => p.firstName },
        { header: 'Middle Name', value: (p) => p.middleName },
        { header: 'Last Name', value: (p) => p.lastName },
        { header: 'Date of Birth', value: (p) => p.dateOfBirth },
        { header: 'Age', value: (p) => p.age },
        { header: 'Gender', value: (p) => p.gender },
        { header: 'Phone', value: (p) => p.phone },
        { header: 'Email', value: (p) => p.email },
        { header: 'City', value: (p) => p.city },
        { header: 'State', value: (p) => p.stateProvince },
        { header: 'Primary Insurer', value: (p) => p.primaryInsuranceProvider },
        { header: 'Policy Number', value: (p) => p.insurancePolicyNumber },
        { header: 'Registration Source', value: (p) => p.registrationSource },
        { header: 'Registered Date', value: (p) => p.createdAt },
      ],
      patients
    );
    toast.success(`Exported ${patients.length} patient records to CSV.`);
  }

  const hasFilters = Boolean(search || genderFilter || sourceFilter);

  return (
    <div className="space-y-6">
      <div className={`space-y-6 ${selected ? 'no-print' : ''}`}>
        <PageHeader
          eyebrow={`${totalCount} active ${totalCount === 1 ? 'record' : 'records'}`}
          title="Patient Demographics"
          subtitle="Search, view, and update patient identity, age, contact, residential, emergency, and insurance records."
          actions={
            <button
              type="button"
              disabled={patients.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-45 rounded-sm transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          }
        />

        {/* Search & Filter Strip */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--ink-placeholder)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by MRN, patient name, phone, email, or insurer..."
              className="w-full h-10 pl-10 pr-3.5 text-sm bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            aria-label="Filter by gender"
            value={genderFilter}
            onChange={(e) => {
              setGenderFilter(e.target.value);
              setPage(1);
            }}
            className="h-10 px-3 text-xs font-medium bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          >
            <option value="">All Genders</option>
            {GENDER_OPTIONS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <SegmentedControl
            ariaLabel="Filter by registration source"
            value={sourceFilter}
            onChange={(val) => {
              setSourceFilter(val);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All' },
              { value: 'AI', label: 'AI Registration' },
              { value: 'Manual', label: 'Manual' },
            ]}
          />
        </div>

        {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

        <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-11 bg-[var(--surface-subtle)] rounded-sm animate-pulse" />
              ))}
            </div>
          ) : patients.length === 0 ? (
            <EmptyLedger
              title={
                hasFilters
                  ? 'No matching patient demographics found'
                  : 'No registered patients on file'
              }
              description={
                hasFilters
                  ? 'Clear or adjust your active filters to view registered patient records.'
                  : 'Register your first patient to populate the patient directory.'
              }
              actions={
                canEdit && !hasFilters ? (
                  <button
                    type="button"
                    onClick={onStartRegistration}
                    className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm whitespace-nowrap"
                  >
                    Register Patient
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
                        label="MRN"
                        field="mrn"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
                        className="py-3 px-5"
                      />
                      <SortableHeader
                        label="Patient"
                        field="lastName"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
                        className="py-3 px-4"
                      />
                      <SortableHeader
                        label="Age / DOB"
                        field="dateOfBirth"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
                        className="py-3 px-4"
                      />
                      <th className="py-3 px-4">Contact</th>
                      <th className="py-3 px-4">Location</th>
                      <th className="py-3 px-4">Primary Insurance</th>
                      <SortableHeader
                        label="Registered"
                        field="createdAt"
                        activeField={sortBy}
                        direction={sortDir}
                        onSort={handleSort}
                        className="py-3 px-4"
                      />
                      <th className="py-3 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rule)] text-sm">
                    {patients.map((p) => (
                      <tr
                        key={p.patientId}
                        onClick={() => setSelected(p)}
                        className="hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-5 font-mono text-xs tabular-nums font-medium text-[var(--accent)] whitespace-nowrap">
                          {p.mrn}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[var(--ink)]">
                            {p.firstName} {p.middleName ? `${p.middleName} ` : ''}
                            {p.lastName}
                          </div>
                          <div className="text-xs text-[var(--ink-muted)]">
                            {p.gender} · {p.registrationSource === 'AI' ? 'AI Registration' : 'Manual'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                          <div className="font-medium text-[var(--ink)]">{p.age} yrs</div>
                          <div className="text-[var(--ink-muted)]">{p.dateOfBirth}</div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-mono tabular-nums text-[var(--ink)]">{p.phone}</div>
                          <div className="text-[var(--ink-muted)] truncate max-w-[180px]">
                            {p.email ?? 'No email'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--ink-secondary)] whitespace-nowrap">
                          {p.city}, {p.stateProvince}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="text-[var(--ink)]">
                            {p.primaryInsuranceProvider ?? 'Self-Pay / Unspecified'}
                          </div>
                          {p.insurancePolicyNumber && (
                            <div className="font-mono text-[var(--ink-muted)]">
                              {p.insurancePolicyNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                          {formatEditorialDate(p.createdAt)}
                        </td>
                        <td
                          className="py-3 px-5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setSelected(p)}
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

      <PatientDossierDrawer
        patient={selected}
        canEdit={canEdit}
        onClose={() => setSelected(null)}
        onUpdated={(updated) => {
          setSelected(updated);
          void loadPatients();
        }}
        onArchived={() => {
          setSelected(null);
          void loadPatients();
        }}
        onStartPreAuth={(p) => {
          setSelected(null);
          onStartPreAuthForPatient(p);
        }}
      />
    </div>
  );
}
