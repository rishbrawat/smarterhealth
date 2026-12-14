import { ArrowRight } from 'lucide-react';
import type {
  AppSection,
  PatientRecord,
  PreAuthorizationRecord,
} from '../../shared/types/healthcare';
import { EmptyLedger } from '../../shared/ui/Primitives';
import { formatEditorialDate, preAuthStatusInk } from '../../shared/utils/formatters';

interface RecentActivityLedgersProps {
  recentPatients: PatientRecord[];
  recentPreAuthorizations: PreAuthorizationRecord[];
  onNavigate: (section: AppSection) => void;
  onOpenAiStudio: () => void;
}

export function RecentActivityLedgers({
  recentPatients,
  recentPreAuthorizations,
  onNavigate,
  onOpenAiStudio,
}: RecentActivityLedgersProps) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
      <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md flex flex-col">
        <div className="px-6 py-4 border-b border-[var(--rule)] flex items-center justify-between gap-4">
          <h2 className="text-lg font-medium text-[var(--ink)]">Recent Patient Registrations</h2>
          <button
            type="button"
            onClick={() => onNavigate('demographics')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:opacity-80 whitespace-nowrap"
          >
            <span>Full Directory</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentPatients.length === 0 ? (
          <EmptyLedger
            title="No patient registrations recorded yet"
            description="Register your first patient manually or use AI Registration to extract demographic details from clinical notes or an insurance card."
            actions={
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('registration')}
                  className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm whitespace-nowrap"
                >
                  Register Patient
                </button>
                <button
                  type="button"
                  onClick={onOpenAiStudio}
                  className="px-4 py-2 text-xs font-medium text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm whitespace-nowrap"
                >
                  AI Registration
                </button>
              </>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--ink-muted)]">
                  <th className="py-3 px-6">MRN</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-6 text-right">Registered</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)] text-sm">
                {recentPatients.map((p) => (
                  <tr key={p.patientId} className="hover:bg-[var(--surface-hover)] transition-colors">
                    <td className="py-3 px-6 font-mono text-xs tabular-nums text-[var(--accent)] whitespace-nowrap">
                      {p.mrn}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[var(--ink)]">
                        {p.firstName} {p.lastName}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {p.gender} · {p.age} yrs · <span className="font-mono">{p.phone}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--ink-secondary)] whitespace-nowrap">
                      {p.registrationSource === 'AI' ? 'AI Registration' : 'Manual'}
                    </td>
                    <td className="py-3 px-6 text-right font-mono text-xs tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                      {formatEditorialDate(p.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md flex flex-col">
        <div className="px-6 py-4 border-b border-[var(--rule)] flex items-center justify-between gap-4">
          <h2 className="text-lg font-medium text-[var(--ink)]">Pre-Authorization Queue</h2>
          <button
            type="button"
            onClick={() => onNavigate('pre-authorization')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:opacity-80 whitespace-nowrap"
          >
            <span>Open Queue</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentPreAuthorizations.length === 0 ? (
          <EmptyLedger
            title="No pre-authorization requests on file"
            description="Initiate payer pre-authorization requests once patients are registered to track CPT coding, urgency, and payer decisions."
            actions={
              <button
                type="button"
                onClick={() => onNavigate('pre-authorization')}
                className="px-4 py-2 text-xs font-medium text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm whitespace-nowrap"
              >
                Go to Pre-Authorization
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--ink-muted)]">
                  <th className="py-3 px-6">Reference</th>
                  <th className="py-3 px-4">Patient &amp; Procedure</th>
                  <th className="py-3 px-4">Decision</th>
                  <th className="py-3 px-6 text-right">Service Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)] text-sm">
                {recentPreAuthorizations.map((pa) => (
                  <tr
                    key={pa.preAuthId}
                    className="hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <td className="py-3 px-6 font-mono text-xs tabular-nums text-[var(--accent)] whitespace-nowrap">
                      {pa.referenceNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[var(--ink)]">{pa.patientName}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        <span className="font-mono">{pa.procedureCode}</span> ·{' '}
                        {pa.insuranceProvider}
                      </div>
                    </td>
                    <td
                      className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${preAuthStatusInk(pa.status)}`}
                    >
                      {pa.status}
                    </td>
                    <td className="py-3 px-6 text-right font-mono text-xs tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                      {formatEditorialDate(pa.requestedServiceDate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
