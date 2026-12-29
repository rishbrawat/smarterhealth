import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import type { AppSection, PreAuthorizationRecord } from '../../shared/types/healthcare';
import { AlertBanner, EmptyLedger, PageHeader } from '../../shared/ui/Primitives';
import { PreAuthStatusBadge, UrgencyBadge } from '../../shared/ui/StatusBadge';
import { formatEditorialDate } from '../../shared/utils/formatters';
import { useDataChanged } from '../../shared/utils/dataEvents';

interface DoctorOverviewPageProps {
  doctorName: string;
  onNavigate: (section: AppSection) => void;
}

interface OverviewMetrics {
  totalPatients: number;
  totalPreAuths: number;
  pendingPreAuths: number;
  approvedPreAuths: number;
  deniedPreAuths: number;
}

const INITIAL_METRICS: OverviewMetrics = {
  totalPatients: 0,
  totalPreAuths: 0,
  pendingPreAuths: 0,
  approvedPreAuths: 0,
  deniedPreAuths: 0,
};

export function DoctorOverviewPage({ doctorName, onNavigate }: DoctorOverviewPageProps) {
  const [metrics, setMetrics] = useState<OverviewMetrics>(INITIAL_METRICS);
  const [pendingQueue, setPendingQueue] = useState<PreAuthorizationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOverview() {
      setLoading(true);
      setError(null);

      try {
        const data = await apiClient.getDoctorDashboard(controller.signal);

        if (controller.signal.aborted) return;

        setMetrics({
          totalPatients: data.totalPatients,
          totalPreAuths: data.totalPreAuths,
          pendingPreAuths: data.pendingPreAuths,
          approvedPreAuths: data.approvedPreAuths,
          deniedPreAuths: data.deniedPreAuths,
        });

        setPendingQueue(data.recentPendingPreAuthorizations);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load physician overview metrics right now.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadOverview();

    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  useDataChanged(['preauths', 'patients', 'dashboard'], () => {
    setReloadTick((tick) => tick + 1);
  });

  const kpiItems = [
    {
      label: 'Total Patients',
      value: metrics.totalPatients,
      sublabel: 'Active directory records',
      valueClass: 'text-[var(--ink)]',
    },
    {
      label: 'Pending Pre-Auths',
      value: metrics.pendingPreAuths,
      sublabel: 'Awaiting clinical review',
      valueClass: 'text-[var(--status-pending)]',
    },
    {
      label: 'Approved',
      value: metrics.approvedPreAuths,
      sublabel: `Of ${metrics.totalPreAuths} total requests`,
      valueClass: 'text-[var(--status-approved)]',
    },
    {
      label: 'Denied',
      value: metrics.deniedPreAuths,
      sublabel: `Of ${metrics.totalPreAuths} total requests`,
      valueClass: 'text-[var(--status-denied)]',
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Physician Workspace"
        title={`Clinical Overview · ${doctorName}`}
        subtitle="View verified patient demographics and review or update pre-authorization determinations submitted by Front Desk staff."
        actions={
          <>
            <button
              type="button"
              onClick={() => setReloadTick((tick) => tick + 1)}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-50 rounded-sm text-[var(--ink)] transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('demographics')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm text-[var(--ink)] transition-colors"
            >
              <span>Patient Demographics</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </>
        }
      />

      {error && (
        <AlertBanner
          tone="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      <section
        aria-label="Clinical summary metrics"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {kpiItems.map((item) => (
          <div
            key={item.label}
            className="bg-[var(--surface)] border border-[var(--rule)] rounded-md px-5 py-4"
          >
            <div className="text-xs font-medium text-[var(--ink-muted)]">{item.label}</div>
            {loading ? (
              <div className="mt-2 h-8 w-16 rounded-sm bg-[var(--surface-subtle)] animate-pulse" />
            ) : (
              <div
                className={`mt-1.5 text-3xl font-mono tabular-nums font-medium ${item.valueClass}`}
              >
                {item.value.toLocaleString('en-US')}
              </div>
            )}
            <div className="mt-1 text-xs text-[var(--ink-secondary)]">{item.sublabel}</div>
          </div>
        ))}
      </section>

      <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-[var(--ink)]">
              Recent Pending Pre-Authorizations
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              Submitted, under review, and more-info-required requests awaiting determination.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pre-authorization')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
          >
            <span>Open Full Queue</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="px-6 py-6 space-y-3" aria-busy="true" aria-label="Loading pending pre-authorizations">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="h-12 rounded-sm bg-[var(--surface-subtle)] animate-pulse"
              />
            ))}
          </div>
        ) : pendingQueue.length === 0 ? (
          <EmptyLedger
            title="No pending pre-authorizations"
            description="All pre-authorization requests currently have a final determination. Browse the full queue or inspect verified patient demographics."
            actions={
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('pre-authorization')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[var(--accent)] text-white rounded-sm hover:opacity-90 transition-opacity"
                >
                  <span>Open Pre-Authorization Queue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('demographics')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[var(--surface)] border border-[var(--rule-strong)] text-[var(--ink)] rounded-sm hover:bg-[var(--surface-hover)] transition-colors"
                >
                  <span>Open Patient Demographics</span>
                </button>
              </>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)]/55 text-[11px] font-medium text-[var(--ink-muted)]">
                  <th className="px-6 py-3">Reference</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Procedure / Diagnosis</th>
                  <th className="px-4 py-3">Service Date</th>
                  <th className="px-4 py-3">Urgency</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)] text-sm">
                {pendingQueue.map((record) => (
                  <tr
                    key={record.preAuthId}
                    className="hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <td className="px-6 py-3.5 font-mono tabular-nums text-xs text-[var(--ink)] whitespace-nowrap">
                      {record.referenceNumber}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="font-medium text-[var(--ink)]">{record.patientName}</div>
                      <div className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                        {record.patientMRN}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 max-w-[260px]">
                      <div className="text-xs font-medium text-[var(--ink)] truncate">
                        {record.procedureCode} · {record.procedureDescription}
                      </div>
                      <div className="text-xs text-[var(--ink-secondary)] truncate">
                        {record.diagnosisCode} · {record.diagnosisDescription}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-mono tabular-nums text-[var(--ink-secondary)] whitespace-nowrap">
                      {formatEditorialDate(record.requestedServiceDate)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <UrgencyBadge urgency={record.urgencyLevel} compact />
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <PreAuthStatusBadge status={record.status} compact />
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onNavigate('pre-authorization')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                      >
                        <span>Review</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--ink-muted)]">Read-Only Directory</div>
            <h2 className="mt-1.5 text-lg font-medium text-[var(--ink)]">Patient Demographics</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)]">
              Review verified demographic profiles, allergy disclosures, emergency contacts, and primary insurance records.
            </p>
          </div>
          <div className="mt-5 pt-4 border-t border-[var(--rule)]">
            <button
              type="button"
              onClick={() => onNavigate('demographics')}
              className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              <span>Open Patient Demographics</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--ink-muted)]">Clinical Review</div>
            <h2 className="mt-1.5 text-lg font-medium text-[var(--ink)]">Pre-Authorization Queue</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)]">
              Examine ICD-10 diagnosis justifications, requested CPT procedures, and update clinical review status and notes.
            </p>
          </div>
          <div className="mt-5 pt-4 border-t border-[var(--rule)]">
            <button
              type="button"
              onClick={() => onNavigate('pre-authorization')}
              className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              <span>Open Pre-Authorization Queue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
