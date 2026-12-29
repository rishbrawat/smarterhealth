import { useEffect, useState, type ReactNode } from 'react';
import {
  BriefcaseBusiness,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  Sparkles,
  Stethoscope,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ThemeModeSwitcher } from '../../shared/theme/ThemeContext';
import type { AppSection, AuthUser, UserRole } from '../../shared/types/healthcare';
import { RoleBadge } from '../../shared/ui/RoleBadge';
import { OfflineBanner } from '../../shared/ui/OfflineBanner';

interface NavItem {
  id: AppSection;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}

const SIDEBAR_PREF_KEY = 'smarterhealth_sidebar_open';

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['FrontDesk', 'Admin'] },
  { id: 'registration', label: 'Patient Registration', icon: UserPlus, roles: ['FrontDesk', 'Admin'] },
  { id: 'demographics', label: 'Patient Demographics', icon: Users, roles: ['FrontDesk', 'Admin', 'Doctor'] },
  { id: 'pre-authorization', label: 'Pre-Authorization', icon: FileCheck2, roles: ['FrontDesk', 'Admin', 'Doctor'] },
  { id: 'doctor-panel', label: 'Clinical Overview', icon: Stethoscope, roles: ['Doctor'] },
  { id: 'admin-users', label: 'Staff & Role Access', icon: Shield, roles: ['Admin'] },
  { id: 'hrms', label: 'HRMS & Payroll', icon: BriefcaseBusiness, roles: ['Admin'] },
  { id: 'patient-portal', label: 'My Health Profile', icon: UserCheck, roles: ['Patient'] },
  { id: 'scopilot', label: 'Scopilot AI', icon: Sparkles, roles: ['FrontDesk', 'Admin', 'Doctor', 'Patient'] },
];

const BREADCRUMB_TITLES: Record<AppSection, string> = {
  dashboard: 'Dashboard',
  registration: 'Patient Registration',
  demographics: 'Patient Demographics',
  'pre-authorization': 'Pre-Authorization',
  'admin-users': 'Staff & Role Access',
  hrms: 'HRMS & Payroll',
  'doctor-panel': 'Clinical Overview',
  'patient-portal': 'My Health Profile',
  scopilot: 'Scopilot AI',
};

interface AppShellProps {
  user: AuthUser;
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  onLogout: () => void;
  onOpenCommandPalette: () => void;
  onOpenAiCopilot?: () => void;
  registerSidebarToggle?: (toggleFn: () => void) => void;
  primaryAction?: { label: string; onClick: () => void };
  children: ReactNode;
}

export function AppShell({
  user,
  activeSection,
  onSelectSection,
  onLogout,
  onOpenCommandPalette,
  onOpenAiCopilot,
  registerSidebarToggle,
  primaryAction,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  function toggleDesktopSidebar() {
    setDesktopOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_PREF_KEY, String(next));
      } catch {
        // Ignore restricted storage
      }
      return next;
    });
  }

  useEffect(() => {
    registerSidebarToggle?.(toggleDesktopSidebar);
  }, [registerSidebarToggle]);

  const renderRail = () => (
    <div className="flex flex-col h-full bg-[var(--surface)] border-r border-[var(--rule)]">
      <div className="h-16 px-6 flex items-center justify-between border-b border-[var(--rule)]">
        <button
          type="button"
          onClick={() => {
            onSelectSection(visibleItems[0]?.id ?? 'dashboard');
            setMobileOpen(false);
          }}
          className="font-[var(--font-display)] text-xl font-medium tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
        >
          SmarterHealth
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink)]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-6 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-[13px] font-medium rounded-sm transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                }`}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-5 border-t border-[var(--rule)] space-y-3.5">
        <div className="space-y-1.5">
          <div className="text-sm font-medium text-[var(--ink)] truncate">{user.fullName}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            <RoleBadge role={user.role} compact />
            {user.department && (
              <span className="text-[11px] text-[var(--ink-muted)] truncate">
                {user.department}
              </span>
            )}
          </div>
          <div className="text-xs text-[var(--ink-muted)] truncate">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] border border-[var(--rule)] rounded-sm transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--canvas)] flex">
      <aside
        aria-hidden={!desktopOpen}
        className={`hidden lg:block w-[248px] shrink-0 fixed inset-y-0 left-0 z-20 transition-transform duration-200 ease-out no-print ${
          desktopOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {renderRail()}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex no-print">
          <div
            className="fixed inset-0 bg-[var(--scrim)]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-[248px] max-w-[82vw] h-full z-50">{renderRail()}</aside>
        </div>
      )}

      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ease-out ${
          desktopOpen ? 'lg:pl-[248px]' : 'lg:pl-0'
        }`}
      >
        <header className="h-16 sticky top-0 z-10 bg-[var(--surface)]/95 backdrop-blur-xs border-b border-[var(--rule)] px-4 sm:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              aria-label={desktopOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-expanded={desktopOpen}
              title={desktopOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              className="hidden lg:inline-flex items-center justify-center p-1.5 -ml-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] rounded-sm transition-colors"
            >
              {desktopOpen ? (
                <PanelLeftClose className="w-[18px] h-[18px]" />
              ) : (
                <PanelLeftOpen className="w-[18px] h-[18px]" />
              )}
            </button>
            {!desktopOpen && (
              <button
                type="button"
                onClick={() => onSelectSection(visibleItems[0]?.id ?? 'dashboard')}
                className="hidden lg:inline font-[var(--font-display)] text-lg font-medium tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0 pr-2 border-r border-[var(--rule)]"
              >
                SmarterHealth
              </button>
            )}
            <div className="flex items-center gap-2 text-[13px] min-w-0">
              <span className="hidden sm:inline-flex">
                <RoleBadge role={user.role} compact />
              </span>
              <span className="text-[var(--rule-strong)] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-[var(--ink)] truncate">
                {BREADCRUMB_TITLES[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Open command palette"
              className="inline-flex items-center gap-2.5 h-9 px-3 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] bg-[var(--canvas)] border border-[var(--rule)] hover:border-[var(--rule-strong)] rounded-sm transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Quick Search</span>
              <kbd className="hidden sm:inline font-mono text-[10px] opacity-80">⌘K</kbd>
            </button>

            {onOpenAiCopilot && (
              <button
                type="button"
                onClick={onOpenAiCopilot}
                aria-label="Open Scopilot"
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[var(--accent)] bg-[var(--accent-tint)] border border-[var(--accent-border)] hover:opacity-90 rounded-sm transition-opacity whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Scopilot</span>
                <kbd className="hidden lg:inline font-mono text-[10px] opacity-75">⌘J</kbd>
              </button>
            )}

            <ThemeModeSwitcher />

            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                {primaryAction.label}
              </button>
            )}
          </div>
        </header>

        <OfflineBanner />

        <main
          className={
            activeSection === 'scopilot'
              ? 'flex-1 w-full min-w-0'
              : 'flex-1 px-4 sm:px-8 lg:px-10 py-7 sm:py-9 max-w-[1380px] w-full mx-auto'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
