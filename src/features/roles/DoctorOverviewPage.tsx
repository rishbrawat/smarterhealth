import { ArrowRight } from 'lucide-react';
import type { AppSection } from '../../shared/types/healthcare';
import { PageHeader } from '../../shared/ui/Primitives';

interface DoctorOverviewPageProps {
  doctorName: string;
  onNavigate: (section: AppSection) => void;
}

export function DoctorOverviewPage({ doctorName, onNavigate }: DoctorOverviewPageProps) {
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Physician Workspace"
        title={`Clinical Overview · ${doctorName}`}
        subtitle="View verified patient demographics and review or update pre-authorization determinations submitted by Front Desk staff."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-7 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--ink-muted)]">Read-Only Directory</div>
            <h2 className="mt-2 text-xl font-medium text-[var(--ink)]">Patient Demographics</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
              Review verified demographic profiles, allergy disclosures, emergency contacts, and primary insurance records registered by the intake team.
            </p>
          </div>
          <div className="mt-6 pt-4 border-t border-[var(--rule)]">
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

        <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-7 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-[var(--ink-muted)]">Clinical Review</div>
            <h2 className="mt-2 text-xl font-medium text-[var(--ink)]">Pre-Authorization Queue</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
              Examine ICD-10 diagnosis justifications, requested CPT procedures, and update clinical review status and notes for active requests.
            </p>
          </div>
          <div className="mt-6 pt-4 border-t border-[var(--rule)]">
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
