import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import type { AppSection, FrontDeskDashboardData } from '../../shared/types/healthcare';
import { AlertBanner, PageHeader } from '../../shared/ui/Primitives';
import { formatTodayHeading } from '../../shared/utils/formatters';
import { KpiLedgerBand } from './KpiLedgerBand';
import { RecentActivityLedgers } from './RecentActivityLedgers';
import { RegistrationVolumeChart } from './RegistrationVolumeChart';

interface FrontDeskDashboardPageProps {
  onNavigate: (section: AppSection) => void;
  onOpenAiStudio: () => void;
}

export function FrontDeskDashboardPage({
  onNavigate,
  onOpenAiStudio,
}: FrontDeskDashboardPageProps) {
  const [data, setData] = useState<FrontDeskDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadDashboard = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.getFrontDeskDashboard(controller.signal);
      setData(response);
    } catch (err: unknown) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to load dashboard statistics.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    return () => abortRef.current?.abort();
  }, [loadDashboard]);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={formatTodayHeading()}
        title="Front Desk Dashboard"
        subtitle="Patient registration statistics, AI registration volume, and pre-authorization status."
        actions={
          <>
            <button
              type="button"
              onClick={onOpenAiStudio}
              className="px-4 py-2 text-xs font-medium text-[var(--accent)] bg-[var(--accent-tint)] hover:bg-[var(--accent-tint-hover)] border border-[var(--accent-border)] rounded-sm transition-colors whitespace-nowrap"
            >
              AI Registration
            </button>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              aria-label="Refresh statistics"
              title="Refresh statistics"
              className="p-2 text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule)] hover:border-[var(--rule-strong)] rounded-sm transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {error && (
        <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />
      )}

      {loading && !data ? (
        <div className="space-y-6" aria-busy="true">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse"
              />
            ))}
          </div>
          <div className="h-64 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
        </div>
      ) : (
        data && (
          <>
            <KpiLedgerBand summary={data.summary} />
            <RegistrationVolumeChart trend={data.sevenDayTrend} />
            <RecentActivityLedgers
              recentPatients={data.recentPatients}
              recentPreAuthorizations={data.recentPreAuthorizations}
              onNavigate={onNavigate}
              onOpenAiStudio={onOpenAiStudio}
            />
          </>
        )
      )}
    </div>
  );
}
