import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardList,
  Lock,
  RotateCcw,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
import type { UserRole } from '../types/healthcare';
import { ROLE_LABELS } from '../utils/formatters';

interface RoleVisual {
  badge: string;
  dot: string;
  icon: typeof ShieldCheck;
  description: string;
}

const ROLE_VISUALS: Record<UserRole, RoleVisual> = {
  Admin: {
    badge:
      'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30',
    dot: 'bg-violet-500',
    icon: ShieldCheck,
    description: 'Full org, patients, pre-auth & HRMS',
  },
  Doctor: {
    badge:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-500',
    icon: Stethoscope,
    description: 'Clinical summaries, allergies & pre-auth',
  },
  FrontDesk: {
    badge:
      'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
    dot: 'bg-sky-500',
    icon: ClipboardList,
    description: 'Registration, insurance & queue status',
  },
  Patient: {
    badge:
      'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
    dot: 'bg-amber-500',
    icon: UserCheck,
    description: 'Personal profile & own pre-auths',
  },
};

export function getSwitchableRolesForUser(actualRole: UserRole): UserRole[] {
  switch (actualRole) {
    case 'Admin':
      return ['Admin', 'Doctor', 'FrontDesk', 'Patient'];
    case 'Doctor':
      return ['Doctor', 'FrontDesk'];
    default:
      return [actualRole];
  }
}

export function RoleBadge({
  role,
  previewing = false,
  locked = false,
  compact = false,
}: {
  role: UserRole;
  previewing?: boolean;
  locked?: boolean;
  compact?: boolean;
}) {
  const visual = ROLE_VISUALS[role] ?? ROLE_VISUALS.Patient;
  const Icon = visual.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      } ${visual.badge}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${visual.dot}`} />
      <Icon className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      <span>{ROLE_LABELS[role]}</span>
      {previewing && (
        <span className="ml-0.5 px-1 py-px rounded-full bg-current/15 text-[9px] uppercase tracking-wide">
          Preview
        </span>
      )}
      {locked && <Lock className="w-2.5 h-2.5 opacity-60 shrink-0" />}
    </span>
  );
}

export function RoleScopeBadgeSwitcher({
  actualRole,
  activeRole,
  onChange,
  compact = false,
}: {
  actualRole: UserRole;
  activeRole: UserRole;
  onChange: (nextRole: UserRole) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const options = getSwitchableRolesForUser(actualRole);
  const canSwitch = options.length > 1;
  const isPreviewing = activeRole !== actualRole;

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!canSwitch) {
    return <RoleBadge role={actualRole} locked compact={compact} />;
  }

  const activeVisual = ROLE_VISUALS[activeRole] ?? ROLE_VISUALS.Patient;
  const ActiveIcon = activeVisual.icon;

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Switch active role view badge"
        className={`inline-flex items-center gap-1.5 rounded-full border font-medium transition-all hover:opacity-90 whitespace-nowrap cursor-pointer ${
          compact ? 'px-2.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        } ${activeVisual.badge}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeVisual.dot}`} />
        <ActiveIcon className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
        <span>{ROLE_LABELS[activeRole]}</span>
        {isPreviewing && (
          <span className="px-1 py-px rounded-full bg-current/15 text-[9px] uppercase tracking-wide">
            Preview
          </span>
        )}
        <ChevronDown
          className={`w-3 h-3 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Switch role view scope"
          className="absolute right-0 mt-1.5 w-64 rounded-md border border-[var(--rule-strong)] bg-[var(--surface)] shadow-xl z-50 overflow-hidden"
        >
          <div className="px-3 py-2 border-b border-[var(--rule)] bg-[var(--surface-subtle)] flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Switch Role Badge
            </span>
            <span className="text-[10px] text-[var(--ink-muted)]">
              Actual: {ROLE_LABELS[actualRole]}
            </span>
          </div>

          <div className="p-1.5 space-y-0.5">
            {options.map((role) => {
              const visual = ROLE_VISUALS[role];
              const Icon = visual.icon;
              const selected = role === activeRole;
              return (
                <button
                  key={role}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(role);
                    setOpen(false);
                  }}
                  className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-sm text-left transition-colors ${
                    selected
                      ? 'bg-[var(--accent-tint)]/70'
                      : 'hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${visual.badge}`}
                  >
                    <Icon className="w-3 h-3" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--ink)]">
                        {ROLE_LABELS[role]}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                    </div>
                    <p className="text-[10px] text-[var(--ink-muted)] leading-snug mt-0.5">
                      {visual.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {isPreviewing && (
            <div className="p-1.5 border-t border-[var(--rule)] bg-[var(--canvas)]/60">
              <button
                type="button"
                onClick={() => {
                  onChange(actualRole);
                  setOpen(false);
                }}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-sm text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-tint)] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset to {ROLE_LABELS[actualRole]}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
