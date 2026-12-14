import type { PreAuthStatus, UrgencyLevel, UserRole } from '../types/healthcare';

export function formatEditorialDate(iso: string): string {
  const parsed = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: iso.length === 10 ? 'UTC' : undefined,
  });
}

export function formatWeekdayShort(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatTodayHeading(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function preAuthStatusInk(status: PreAuthStatus): string {
  switch (status) {
    case 'Approved':
      return 'text-[var(--status-approved)]';
    case 'Denied':
      return 'text-[var(--status-denied)]';
    case 'Under Review':
    case 'More Info Required':
      return 'text-[var(--status-pending)]';
    default:
      return 'text-[var(--ink-secondary)]';
  }
}

export function urgencyInk(level: UrgencyLevel): string {
  switch (level) {
    case 'Emergent':
      return 'text-[var(--status-denied)]';
    case 'Urgent':
      return 'text-[var(--status-pending)]';
    default:
      return 'text-[var(--ink-secondary)]';
  }
}

export const ROLE_LABELS: Record<UserRole, string> = {
  FrontDesk: 'Front Desk',
  Admin: 'Administrator',
  Doctor: 'Physician',
  Patient: 'Patient',
};
