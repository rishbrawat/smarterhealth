import type { AppSection, UserRole } from '../types/healthcare';

export const SECTION_PATHS: Record<AppSection, string> = {
  dashboard: '/dashboard',
  registration: '/registration',
  demographics: '/demographics',
  'pre-authorization': '/pre-authorization',
  'doctor-panel': '/doctor',
  'admin-users': '/admin/users',
  hrms: '/hrms',
  'patient-portal': '/patient-portal',
  scopilot: '/scopilot',
};

export function defaultRouteForRole(role: UserRole): string {
  switch (role) {
    case 'FrontDesk':
    case 'Admin':
      return SECTION_PATHS.dashboard;
    case 'Doctor':
      return SECTION_PATHS['doctor-panel'];
    case 'Patient':
      return SECTION_PATHS['patient-portal'];
  }
}

export function pathToSection(pathname: string): AppSection {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const match = (Object.entries(SECTION_PATHS) as Array<[AppSection, string]>).find(
    ([, path]) => normalized === path || normalized.startsWith(`${path}/`)
  );
  return match ? match[0] : 'dashboard';
}
