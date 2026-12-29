import type { ReactNode } from 'react';
import type {
  PreAuthStatus,
  RegistrationSource,
  UrgencyLevel,
} from '../types/healthcare';

export type StatusTone =
  | 'emerald'
  | 'rose'
  | 'amber'
  | 'sky'
  | 'violet'
  | 'neutral';

interface ToneVisual {
  badge: string;
  dot: string;
}

const TONE_VISUALS: Record<StatusTone, ToneVisual> = {
  emerald: {
    badge:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-500',
  },
  rose: {
    badge:
      'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
    dot: 'bg-rose-500',
  },
  amber: {
    badge:
      'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
    dot: 'bg-amber-500',
  },
  sky: {
    badge: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
    dot: 'bg-sky-500',
  },
  violet: {
    badge:
      'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30',
    dot: 'bg-violet-500',
  },
  neutral: {
    badge:
      'bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/25',
    dot: 'bg-zinc-500 dark:bg-zinc-400',
  },
};

export interface StatusPillProps {
  tone: StatusTone;
  children: ReactNode;
  compact?: boolean;
  showDot?: boolean;
  className?: string;
}

export function StatusPill({
  tone,
  children,
  compact = false,
  showDot = true,
  className = '',
}: StatusPillProps) {
  const visual = TONE_VISUALS[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      } ${visual.badge} ${className}`.trim()}
    >
      {showDot && (
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${visual.dot}`} />
      )}
      <span>{children}</span>
    </span>
  );
}

const PRE_AUTH_STATUS_TONES: Record<PreAuthStatus, StatusTone> = {
  Approved: 'emerald',
  Denied: 'rose',
  'Under Review': 'sky',
  'More Info Required': 'amber',
  Submitted: 'neutral',
};

export function PreAuthStatusBadge({
  status,
  compact = false,
  className,
}: {
  status: PreAuthStatus;
  compact?: boolean;
  className?: string;
}) {
  const tone = PRE_AUTH_STATUS_TONES[status] ?? 'neutral';
  return (
    <StatusPill tone={tone} compact={compact} className={className}>
      {status}
    </StatusPill>
  );
}

const URGENCY_TONES: Record<UrgencyLevel, StatusTone> = {
  Emergent: 'rose',
  Urgent: 'amber',
  Routine: 'neutral',
};

export function UrgencyBadge({
  urgency,
  compact = false,
  className,
}: {
  urgency: UrgencyLevel;
  compact?: boolean;
  className?: string;
}) {
  const tone = URGENCY_TONES[urgency] ?? 'neutral';
  return (
    <StatusPill tone={tone} compact={compact} className={className}>
      {urgency}
    </StatusPill>
  );
}

const REGISTRATION_SOURCE_TONES: Record<RegistrationSource, StatusTone> = {
  AI: 'violet',
  Manual: 'neutral',
};

export function RegistrationSourceBadge({
  source,
  compact = false,
  label,
  className,
}: {
  source: RegistrationSource;
  compact?: boolean;
  label?: string;
  className?: string;
}) {
  const tone = REGISTRATION_SOURCE_TONES[source] ?? 'neutral';
  const displayLabel =
    label ?? (source === 'AI' ? 'AI Registration' : 'Manual');
  return (
    <StatusPill tone={tone} compact={compact} className={className}>
      {displayLabel}
    </StatusPill>
  );
}
