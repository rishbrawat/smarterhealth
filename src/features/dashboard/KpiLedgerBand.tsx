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

  return (
    <section aria-label="Front desk operational statistics">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[var(--rule)]">
        <div className="p-6">
          <div className="text-xs font-medium text-[var(--ink-muted)]">Active Patients</div>
          <div className="mt-2.5 font-[var(--font-display)] text-4xl font-medium tabular-nums text-[var(--ink)]">
            {summary.totalPatients}
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.registeredToday} today · {summary.registeredThisMonth} this month
          </div>
        </div>

        <div className="p-6">
          <div className="text-xs font-medium text-[var(--ink-muted)]">AI-Assisted Intake</div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-[var(--font-display)] text-4xl font-medium tabular-nums text-[var(--accent)]">
              {summary.aiRegistrations}
            </span>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
              ({aiShare}%)
            </span>
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.manualRegistrations} manual registrations
          </div>
        </div>

        <div className="p-6">
          <div className="text-xs font-medium text-[var(--ink-muted)]">
            Pending Pre-Authorizations
          </div>
          <div className="mt-2.5 font-[var(--font-display)] text-4xl font-medium tabular-nums text-[var(--status-pending)]">
            {summary.pendingPreAuthorizations}
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.totalPreAuthorizations} total requests logged
          </div>
        </div>

        <div className="p-6">
          <div className="text-xs font-medium text-[var(--ink-muted)]">Payer Approvals</div>
          <div className="mt-2.5 font-[var(--font-display)] text-4xl font-medium tabular-nums text-[var(--status-approved)]">
            {summary.approvedPreAuthorizations}
          </div>
          <div className="mt-2.5 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
            {summary.deniedPreAuthorizations} denied decisions
          </div>
        </div>
      </div>
    </section>
  );
});
