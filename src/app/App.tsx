/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import { AuthScreen } from '../features/auth/AuthScreen';
import { AppShell } from '../features/layout/AppShell';
import { CommandPalette } from '../features/layout/CommandPalette';
import { GlobalAiCopilot } from '../features/ai/components/GlobalAiCopilot';
import {
  clearAllCopilotJobs,
  setCopilotOpenConversationHandler,
} from '../features/ai/hooks/copilotJobStore';
import {
  defaultRouteForRole,
  pathToSection,
  SECTION_PATHS,
} from '../shared/routing/routes';
import { ThemeProvider } from '../shared/theme/ThemeContext';
import type {
  AppSection,
  PatientRecord,
  PreAuthorizationRecord,
  UserRole,
} from '../shared/types/healthcare';
import { AppToaster } from '../shared/ui/AppToaster';

const FrontDeskDashboardPage = lazy(() =>
  import('../features/dashboard/FrontDeskDashboardPage').then((m) => ({
    default: m.FrontDeskDashboardPage,
  }))
);
const PatientRegistrationPage = lazy(() =>
  import('../features/registration/PatientRegistrationPage').then((m) => ({
    default: m.PatientRegistrationPage,
  }))
);
const PatientDemographicsPage = lazy(() =>
  import('../features/demographics/PatientDemographicsPage').then((m) => ({
    default: m.PatientDemographicsPage,
  }))
);
const PreAuthorizationPage = lazy(() =>
  import('../features/preauth/PreAuthorizationPage').then((m) => ({
    default: m.PreAuthorizationPage,
  }))
);
const AdminUsersPage = lazy(() =>
  import('../features/roles/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage }))
);
const HrmsPage = lazy(() =>
  import('../features/hrms').then((m) => ({ default: m.HrmsPage }))
);
const DoctorOverviewPage = lazy(() =>
  import('../features/roles/DoctorOverviewPage').then((m) => ({ default: m.DoctorOverviewPage }))
);
const PatientPortalPage = lazy(() =>
  import('../features/roles/PatientPortalPage').then((m) => ({ default: m.PatientPortalPage }))
);
const ScopilotPage = lazy(() =>
  import('../features/ai/pages/ScopilotPage').then((m) => ({ default: m.ScopilotPage }))
);

function WorkspaceRouteSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading workspace">
      <div className="h-16 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-28 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
        <div className="h-28 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
        <div className="h-28 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
      </div>
      <div className="h-72 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
    </div>
  );
}

function SessionHydrationScreen() {
  return (
    <div className="min-h-screen bg-[var(--canvas)] flex items-center justify-center p-6">
      <div className="text-center space-y-2">
        <div className="h-5 w-5 mx-auto rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
        <p className="text-xs font-medium text-[var(--ink-secondary)]">Restoring session...</p>
      </div>
    </div>
  );
}

function PublicLoginRoute() {
  const { user, isHydrating } = useAuth();
  const location = useLocation();

  if (isHydrating) {
    return <SessionHydrationScreen />;
  }

  if (user) {
    const fromState = (location.state as { from?: string } | null)?.from;
    const destination =
      fromState && fromState.startsWith('/') && fromState !== '/login'
        ? fromState
        : defaultRouteForRole(user.role);
    return <Navigate to={destination} replace />;
  }

  return <AuthScreen />;
}

function RequireRole({ allowed }: { allowed: UserRole[] }) {
  const { user } = useAuth();
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!allowed.includes(user.role)) {
    return <Navigate to={defaultRouteForRole(user.role)} replace />;
  }
  return <Outlet />;
}

function WorkspaceLayout() {
  const { user, isHydrating, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [aiCopilotOpen, setAiCopilotOpen] = useState(false);

  const sidebarToggleRef = useRef<(() => void) | null>(null);
  const registerSidebarToggle = useCallback((toggleFn: () => void) => {
    sidebarToggleRef.current = toggleFn;
  }, []);

  useEffect(() => {
    if (!user) return;

    function handleGlobalKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAiCopilotOpen((prev) => !prev);
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [user]);

  useEffect(() => {
    setPaletteOpen(false);
  }, [location.pathname, location.search]);

  const navigateToSection = useCallback(
    (section: AppSection) => {
      if (section === 'registration') {
        navigate(`${SECTION_PATHS.registration}?mode=ai`);
        return;
      }
      navigate(SECTION_PATHS[section]);
    },
    [navigate]
  );

  const openRegistration = useCallback(
    (mode: 'ai' | 'manual') => {
      navigate(`${SECTION_PATHS.registration}?mode=${mode}`);
    },
    [navigate]
  );

  const inspectPatientFromPalette = useCallback(
    (patient: PatientRecord) => {
      navigate(SECTION_PATHS.demographics, { state: { inspectPatient: patient } });
    },
    [navigate]
  );

  const inspectPreAuthFromPalette = useCallback(
    (record: PreAuthorizationRecord) => {
      navigate(SECTION_PATHS['pre-authorization'], { state: { inspectPreAuth: record } });
    },
    [navigate]
  );

  if (isHydrating) {
    return <SessionHydrationScreen />;
  }

  if (!user) {
    const requestedPath = `${location.pathname}${location.search}`;
    return <Navigate to="/login" state={{ from: requestedPath }} replace />;
  }

  const activeSection = pathToSection(location.pathname);

  return (
    <>
      <AppShell
        user={user}
        activeSection={activeSection}
        onSelectSection={navigateToSection}
        onLogout={logout}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenAiCopilot={() => setAiCopilotOpen(true)}
        registerSidebarToggle={registerSidebarToggle}
      >
        <Suspense fallback={<WorkspaceRouteSkeleton />}>
          <Outlet />
        </Suspense>
      </AppShell>

      <CommandPalette
        open={paletteOpen}
        user={user}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigateToSection}
        onOpenAiStudio={() => openRegistration('ai')}
        onOpenManualRegistration={() => openRegistration('manual')}
        onInspectPatient={inspectPatientFromPalette}
        onInspectPreAuth={inspectPreAuthFromPalette}
        onToggleDesktopSidebar={() => sidebarToggleRef.current?.()}
      />

            {activeSection !== 'scopilot' && (
              <GlobalAiCopilot
                open={aiCopilotOpen}
                onClose={() => setAiCopilotOpen(false)}
                user={user}
                activeSection={activeSection}
              />
            )}
    </>
  );
}

function FrontDeskDashboardRoute() {
  const navigate = useNavigate();
  return (
    <FrontDeskDashboardPage
      onNavigate={(section) =>
        navigate(
          section === 'registration'
            ? `${SECTION_PATHS.registration}?mode=ai`
            : SECTION_PATHS[section]
        )
      }
      onOpenAiStudio={() => navigate(`${SECTION_PATHS.registration}?mode=ai`)}
    />
  );
}

function PatientRegistrationRoute() {
  const navigate = useNavigate();
  return (
    <PatientRegistrationPage
      onOpenPreAuthForPatient={(patient) =>
        navigate(SECTION_PATHS['pre-authorization'], { state: { prefillPatient: patient } })
      }
    />
  );
}

function PatientDemographicsRoute() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canEdit = user?.role === 'FrontDesk' || user?.role === 'Admin';

  return (
    <PatientDemographicsPage
      canEdit={canEdit}
      onStartRegistration={() => navigate(`${SECTION_PATHS.registration}?mode=ai`)}
      onStartPreAuthForPatient={(patient) =>
        navigate(SECTION_PATHS['pre-authorization'], { state: { prefillPatient: patient } })
      }
    />
  );
}

function PreAuthorizationRoute() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canCreate = user?.role === 'FrontDesk' || user?.role === 'Admin';
  const canUpdateStatus =
    user?.role === 'FrontDesk' || user?.role === 'Admin' || user?.role === 'Doctor';

  return (
    <PreAuthorizationPage
      canCreate={canCreate}
      canUpdateStatus={canUpdateStatus}
      onGoToRegistration={() => navigate(`${SECTION_PATHS.registration}?mode=ai`)}
    />
  );
}

function DoctorOverviewRoute() {
  const { user } = useAuth();
  const navigate = useNavigate();
  return (
    <DoctorOverviewPage
      doctorName={user?.fullName ?? ''}
      onNavigate={(section) => navigate(SECTION_PATHS[section])}
    />
  );
}

function RoleHomeRedirect() {
  const { user, isHydrating } = useAuth();
  if (isHydrating) {
    return <SessionHydrationScreen />;
  }
  return <Navigate to={user ? defaultRouteForRole(user.role) : '/login'} replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicLoginRoute />} />

      <Route element={<WorkspaceLayout />}>
        <Route element={<RequireRole allowed={['FrontDesk', 'Admin']} />}>
          <Route path="/dashboard" element={<FrontDeskDashboardRoute />} />
          <Route path="/registration" element={<PatientRegistrationRoute />} />
        </Route>

        <Route element={<RequireRole allowed={['FrontDesk', 'Admin', 'Doctor']} />}>
          <Route path="/demographics" element={<PatientDemographicsRoute />} />
          <Route path="/pre-authorization" element={<PreAuthorizationRoute />} />
        </Route>

        <Route element={<RequireRole allowed={['Doctor']} />}>
          <Route path="/doctor" element={<DoctorOverviewRoute />} />
        </Route>

        <Route element={<RequireRole allowed={['Admin']} />}>
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/hrms" element={<HrmsPage />} />
        </Route>

        <Route element={<RequireRole allowed={['Patient']} />}>
          <Route path="/patient-portal" element={<PatientPortalPage />} />
        </Route>

        <Route element={<RequireRole allowed={['FrontDesk', 'Admin', 'Doctor', 'Patient']} />}>
          <Route path="/scopilot" element={<ScopilotPage />} />
        </Route>
      </Route>

      <Route path="*" element={<RoleHomeRedirect />} />
    </Routes>
  );
}

function CopilotJobBridge() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const lastUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    setCopilotOpenConversationHandler((convId) => {
      navigate(`${SECTION_PATHS.scopilot}?c=${encodeURIComponent(convId)}`);
    });
    return () => setCopilotOpenConversationHandler(null);
  }, [navigate]);

  useEffect(() => {
    const nextUserId = user?.userId ?? null;
    if (lastUserIdRef.current && lastUserIdRef.current !== nextUserId) {
      clearAllCopilotJobs();
    }
    lastUserIdRef.current = nextUserId;
  }, [user?.userId]);

  return null;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <CopilotJobBridge />
          <AppToaster />
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
