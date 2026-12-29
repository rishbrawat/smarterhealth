import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileCheck2,
  Keyboard,
  LayoutDashboard,
  Monitor,
  Moon,
  PanelLeft,
  Search,
  Shield,
  Sparkles,
  Stethoscope,
  Sun,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import { useTheme } from '../../shared/theme/ThemeContext';
import { KeyboardShortcutsModal, openKeyboardShortcuts } from './KeyboardShortcutsModal';
import type {
  AppSection,
  AuthUser,
  PatientRecord,
  PreAuthorizationRecord,
} from '../../shared/types/healthcare';

interface CommandPaletteProps {
  open: boolean;
  user: AuthUser;
  onClose: () => void;
  onNavigate: (section: AppSection) => void;
  onOpenAiStudio: () => void;
  onOpenManualRegistration: () => void;
  onInspectPatient: (patient: PatientRecord) => void;
  onInspectPreAuth: (record: PreAuthorizationRecord) => void;
  onToggleDesktopSidebar: () => void;
}

interface CommandActionItem {
  id: string;
  group: 'Navigation' | 'Actions' | 'Appearance' | 'Patients' | 'Pre-Authorizations';
  label: string;
  subtitle?: string;
  keywords: string;
  icon: typeof Search;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  user,
  onClose,
  onNavigate,
  onOpenAiStudio,
  onOpenManualRegistration,
  onInspectPatient,
  onInspectPreAuth,
  onToggleDesktopSidebar,
}: CommandPaletteProps) {
  const { setPreference } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [preAuths, setPreAuths] = useState<PreAuthorizationRecord[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const canLookupRecords =
    user.role === 'FrontDesk' || user.role === 'Admin' || user.role === 'Doctor';
  const canManagePatients = user.role === 'FrontDesk' || user.role === 'Admin';

  useEffect(() => {
    if (!open) {
      setQuery('');
      setPatients([]);
      setPreAuths([]);
      setActiveIndex(0);
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !canLookupRecords) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setPatients([]);
      setPreAuths([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const [patientRes, preAuthRes] = await Promise.all([
          apiClient.getPatients({ search: trimmed, pageSize: 5 }, controller.signal),
          apiClient.getPreAuthorizations({ search: trimmed, pageSize: 5 }, controller.signal),
        ]);
        setPatients(patientRes.items);
        setPreAuths(preAuthRes.items);
      } catch (err: unknown) {
        if (!isAbortError(err)) {
          setPatients([]);
          setPreAuths([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, canLookupRecords]);

  const items = useMemo<CommandActionItem[]>(() => {
    const base: CommandActionItem[] = [
      {
        id: 'nav-scopilot',
        group: 'Navigation',
        label: 'Scopilot AI',
        subtitle: 'Ask clinical, billing, and operational questions',
        keywords: 'scopilot ai assistant chat copilot ask',
        icon: Sparkles,
        onSelect: () => onNavigate('scopilot'),
      },
    ];

    if (canManagePatients) {
      base.push(
        {
          id: 'nav-dashboard',
          group: 'Navigation',
          label: 'Dashboard',
          subtitle: 'Front Desk statistics and 7-day registration trend',
          keywords: 'dashboard home kpi stats overview',
          icon: LayoutDashboard,
          onSelect: () => onNavigate('dashboard'),
        },
        {
          id: 'action-ai-studio',
          group: 'Actions',
          label: 'AI Patient Registration',
          subtitle: 'Extract patient details from notes or documents',
          keywords: 'ai gemini intake extract scan registration',
          icon: Sparkles,
          onSelect: onOpenAiStudio,
        },
        {
          id: 'action-manual-reg',
          group: 'Actions',
          label: 'Manual Patient Registration',
          subtitle: 'Enter patient demographic information directly',
          keywords: 'new patient manual register intake',
          icon: UserPlus,
          onSelect: onOpenManualRegistration,
        }
      );
    }

    if (canLookupRecords) {
      base.push(
        {
          id: 'nav-demographics',
          group: 'Navigation',
          label: 'Patient Demographics',
          subtitle: 'Search, view, and update patient records',
          keywords: 'patients demographics directory mrn',
          icon: Users,
          onSelect: () => onNavigate('demographics'),
        },
        {
          id: 'nav-preauth',
          group: 'Navigation',
          label: 'Pre-Authorization',
          subtitle: 'Submit and review payer authorizations',
          keywords: 'preauth authorization payer cpt icd insurance',
          icon: FileCheck2,
          onSelect: () => onNavigate('pre-authorization'),
        }
      );
    }

    if (user.role === 'Doctor') {
      base.push({
        id: 'nav-doctor',
        group: 'Navigation',
        label: 'Clinical Overview',
        subtitle: 'Physician workspace home',
        keywords: 'doctor clinical overview',
        icon: Stethoscope,
        onSelect: () => onNavigate('doctor-panel'),
      });
    }

    if (user.role === 'Admin') {
      base.push({
        id: 'nav-admin',
        group: 'Navigation',
        label: 'Staff & Role Access',
        subtitle: 'Organization user directory',
        keywords: 'admin staff users roles',
        icon: Shield,
        onSelect: () => onNavigate('admin-users'),
      });
    }

    if (user.role === 'Patient') {
      base.push({
        id: 'nav-patient',
        group: 'Navigation',
        label: 'My Health Profile',
        subtitle: 'Demographics and authorization status',
        keywords: 'patient portal profile',
        icon: UserCheck,
        onSelect: () => onNavigate('patient-portal'),
      });
    }

    base.push(
      {
        id: 'ui-sidebar',
        group: 'Appearance',
        label: 'Toggle Navigation Sidebar',
        subtitle: 'Expand or collapse desktop rail',
        keywords: 'sidebar collapse expand rail layout',
        icon: PanelLeft,
        onSelect: onToggleDesktopSidebar,
      },
      {
        id: 'ui-shortcuts',
        group: 'Appearance',
        label: 'Keyboard Shortcuts',
        subtitle: 'View available keyboard shortcuts',
        keywords: 'keyboard shortcuts help hotkeys keybindings ?',
        icon: Keyboard,
        onSelect: () => openKeyboardShortcuts(),
      },
      {
        id: 'theme-light',
        group: 'Appearance',
        label: 'Theme: Light',
        keywords: 'theme light bright',
        icon: Sun,
        onSelect: () => setPreference('light'),
      },
      {
        id: 'theme-dark',
        group: 'Appearance',
        label: 'Theme: Dark',
        keywords: 'theme dark night',
        icon: Moon,
        onSelect: () => setPreference('dark'),
      },
      {
        id: 'theme-system',
        group: 'Appearance',
        label: 'Theme: System',
        keywords: 'theme system os auto',
        icon: Monitor,
        onSelect: () => setPreference('system'),
      }
    );

    const normalized = query.trim().toLowerCase();
    const filteredBase = !normalized
      ? base
      : base.filter(
          (item) =>
            item.label.toLowerCase().includes(normalized) ||
            (item.subtitle ?? '').toLowerCase().includes(normalized) ||
            item.keywords.includes(normalized)
        );

    const patientItems: CommandActionItem[] = patients.map((p) => ({
      id: `patient-${p.patientId}`,
      group: 'Patients',
      label: `${p.firstName} ${p.lastName}`,
      subtitle: `${p.mrn} · ${p.age} yrs · ${p.phone}`,
      keywords: p.mrn,
      icon: Users,
      onSelect: () => onInspectPatient(p),
    }));

    const preAuthItems: CommandActionItem[] = preAuths.map((pa) => ({
      id: `pa-${pa.preAuthId}`,
      group: 'Pre-Authorizations',
      label: `${pa.referenceNumber} · ${pa.patientName}`,
      subtitle: `${pa.procedureCode} · ${pa.insuranceProvider} · ${pa.status}`,
      keywords: pa.referenceNumber,
      icon: FileCheck2,
      onSelect: () => onInspectPreAuth(pa),
    }));

    return [...patientItems, ...preAuthItems, ...filteredBase];
  }, [
    canLookupRecords,
    canManagePatients,
    onInspectPatient,
    onInspectPreAuth,
    onNavigate,
    onOpenAiStudio,
    onOpenManualRegistration,
    onToggleDesktopSidebar,
    patients,
    preAuths,
    query,
    setPreference,
    user.role,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          items.length === 0 ? 0 : (prev - 1 + items.length) % items.length
        );
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].onSelect();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, items, activeIndex, onClose]);

  const groups = Array.from(new Set(items.map((i) => i.group)));

  return (
    <>
      <KeyboardShortcutsModal />
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 no-print">
      <div
        className="fixed inset-0 bg-[var(--scrim)]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative z-10 w-full max-w-xl bg-[var(--surface)] border border-[var(--rule-strong)] rounded-md overflow-hidden"
      >
        <div className="px-4 h-13 border-b border-[var(--rule)] flex items-center gap-3">
          <Search className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              canLookupRecords
                ? 'Jump to view, switch theme, or search patient MRN / pre-auth...'
                : 'Jump to view or switch theme...'
            }
            className="flex-1 h-full bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] focus:outline-none"
          />
          <kbd className="text-[11px] font-mono text-[var(--ink-muted)] border border-[var(--rule)] px-1.5 py-0.5 rounded-xs">
            ESC
          </kbd>
        </div>

        <div className="max-h-[58vh] overflow-y-auto py-2">
          {searching && (
            <div className="px-4 py-2 text-xs text-[var(--ink-muted)] font-mono">
              Searching clinical records...
            </div>
          )}

          {items.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-[var(--ink-muted)]">
              No matching commands or records found.
            </div>
          ) : (
            groups.map((group) => (
              <div key={group} className="py-1.5">
                <div className="px-4 pb-1 text-[11px] font-mono text-[var(--ink-muted)]">
                  {group}
                </div>
                {items
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const globalIdx = items.indexOf(item);
                    const Icon = item.icon;
                    const active = globalIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(globalIdx)}
                        onClick={() => {
                          item.onSelect();
                          onClose();
                        }}
                        className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition-colors ${
                          active
                            ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                            : 'text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0 opacity-80" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{item.label}</div>
                          {item.subtitle && (
                            <div className="text-xs text-[var(--ink-muted)] font-mono truncate">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/60 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
          <span>↑↓ Navigate · Enter Select · ? Shortcuts</span>
          <span className="font-mono">Cmd/Ctrl + K</span>
        </div>
      </div>
    </div>
      )}
    </>
  );
}
