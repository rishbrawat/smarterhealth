import { memo } from 'react';
import type { DashboardSummary } from '../../shared/types/healthcare';

export const KpiLedgerBand = memo(function KpiLedgerBand({
  summary,
}: {
  summary: DashboardSummary;
}) {
  const aiShare =
    summary.totalPatients > 0
      ? Math.round((summary.aiRegistrations / summary.totalPatients) * 100)
      : 0;
  const approvalRate =
    summary.totalPreAuthorizations > 0
      ? Math.round((summary.approvedPreAuthorizations / summary.totalPreAuthorizations) * 100)
      : 0;

  return (
    <section aria-label="Front desk operational statistics">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
        <div className="p-6 transition-colors hover:bg-[var(--canvas)]/40">
          <div className="text-xs font-medium text-[var(--ink-muted)]">Active Patients</div>
          <div className="mt-2.5 font-[var(--font-display)] text-4xl font-medium tracking-tight tabular-nums text-[var(--ink)]">
            {summary.totalPatients}
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.registeredToday} today · {summary.registeredThisMonth} this month
          </div>
        </div>

        <div className="p-6 border-t sm:border-t-0 sm:border-l border-[var(--rule)] transition-colors hover:bg-[var(--canvas)]/40">
          <div className="text-xs font-medium text-[var(--ink-muted)]">AI-Assisted Intake</div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-[var(--font-display)] text-4xl font-medium tracking-tight tabular-nums text-[var(--accent)]">
              {summary.aiRegistrations}
            </span>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
              ({aiShare}%)
            </span>
          </div>
          <div
            aria-hidden="true"
            className="mt-2.5 h-1 w-full bg-[var(--chart-manual)]/25 rounded-full overflow-hidden"
          >
            <div
              style={{ width: `${aiShare}%` }}
              className="h-full bg-[var(--accent-cta)] transition-[width] duration-300"
            />
          </div>
          <div className="mt-2 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.manualRegistrations} manual registrations
          </div>
        </div>

        <div className="p-6 border-t lg:border-t-0 lg:border-l border-[var(--rule)] transition-colors hover:bg-[var(--canvas)]/40">
          <div className="text-xs font-medium text-[var(--ink-muted)]">
            Pending Pre-Authorizations
          </div>
          <div className="mt-2.5 font-[var(--font-display)] text-4xl font-medium tracking-tight tabular-nums text-[var(--status-pending)]">
            {summary.pendingPreAuthorizations}
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.totalPreAuthorizations} total requests logged
          </div>
        </div>

        <div className="p-6 border-t sm:border-l lg:border-t-0 border-[var(--rule)] transition-colors hover:bg-[var(--canvas)]/40">
          <div className="text-xs font-medium text-[var(--ink-muted)]">Payer Approvals</div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-[var(--font-display)] text-4xl font-medium tracking-tight tabular-nums text-[var(--status-approved)]">
              {summary.approvedPreAuthorizations}
            </span>
            {summary.totalPreAuthorizations > 0 && (
              <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                ({approvalRate}%)
              </span>
            )}
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.deniedPreAuthorizations} denied decisions
          </div>
        </div>
      </div>
    </section>
  );
});
