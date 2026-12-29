import type {
  CopilotCapabilities,
  CopilotConversationDetail,
  CopilotConversationSummary,
  CopilotResponse,
} from '../../features/ai/types';
import type {
  AiExtractedPatient,
  AuthResponse,
  AuthUser,
  CreatePreAuthPayload,
  DoctorDashboardData,
  FrontDeskDashboardData,
  HrmsAttendanceApiRecord,
  HrmsAttendanceUpsertPayload,
  HrmsEmployeeApiRecord,
  HrmsEmployeePayload,
  HrmsLeaveApiRecord,
  HrmsLeaveCreatePayload,
  HrmsPayrollStatusValue,
  PagedResult,
  PatientRecord,
  PatientSortField,
  PatientUpsertPayload,
  PreAuthSortField,
  PreAuthStatus,
  PreAuthorizationRecord,
  SortDirection,
  UserRole,
} from '../types/healthcare';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

let inMemoryToken: string | null = null;
let refreshInFlight: Promise<AuthResponse | null> | null = null;
let onSessionRefreshedCallback: ((auth: AuthResponse) => void) | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function setSessionCallbacks(callbacks: {
  onSessionRefreshed?: (auth: AuthResponse) => void;
  onSessionExpired?: () => void;
}): void {
  onSessionRefreshedCallback = callbacks.onSessionRefreshed ?? null;
  onSessionExpiredCallback = callbacks.onSessionExpired ?? null;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

async function performRefreshRequest(): Promise<AuthResponse | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: '{}',
      });

      if (!response.ok) {
        return null;
      }

      const data = (await response.json()) as AuthResponse;
      if (!data?.accessToken || !data?.user) {
        return null;
      }

      inMemoryToken = data.accessToken;
      onSessionRefreshedCallback?.(data);
      return data;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function httpRequest<T>(
  endpoint: string,
  init: RequestInit = {},
  allowRetry = true
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const hadAuthToken = Boolean(inMemoryToken);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...init,
    credentials: 'include',
    headers,
  });

  if (
    response.status === 401 &&
    allowRetry &&
    hadAuthToken &&
    !endpoint.startsWith('/api/auth/')
  ) {
    const refreshed = await performRefreshRequest();
    if (refreshed) {
      return httpRequest<T>(endpoint, init, false);
    }
    inMemoryToken = null;
    onSessionExpiredCallback?.();
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (data && typeof data.detail === 'string' && data.detail) ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

function buildQueryString(params?: Record<string, string | number | undefined>): string {
  if (!params) return '';
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, String(value));
    }
  }
  const query = qs.toString();
  return query ? `?${query}` : '';
}

export const apiClient = {
  getAuthStatus: () => httpRequest<{ hasRegisteredUsers: boolean }>('/api/auth/status'),

  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
    department?: string;
  }) =>
    httpRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    httpRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  refreshSession: () => performRefreshRequest(),

  logout: () =>
    httpRequest<void>(
      '/api/auth/logout',
      {
        method: 'POST',
        body: '{}',
      },
      false
    ),

  getFrontDeskDashboard: (signal?: AbortSignal) =>
    httpRequest<FrontDeskDashboardData>('/api/dashboard/front-desk', { signal }),

  getDoctorDashboard: (signal?: AbortSignal) =>
    httpRequest<DoctorDashboardData>('/api/dashboard/doctor', { signal }),

  getPatients: (
    params?: {
      search?: string;
      gender?: string;
      registrationSource?: string;
      sortBy?: PatientSortField;
      sortDir?: SortDirection;
      pageNumber?: number;
      pageSize?: number;
    },
    signal?: AbortSignal
  ) =>
    httpRequest<PagedResult<PatientRecord>>(`/api/patients${buildQueryString(params)}`, {
      signal,
    }),

  createPatient: (payload: PatientUpsertPayload) =>
    httpRequest<PatientRecord>('/api/patients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePatient: (patientId: string, payload: PatientUpsertPayload) =>
    httpRequest<PatientRecord>(`/api/patients/${encodeURIComponent(patientId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deactivatePatient: (patientId: string) =>
    httpRequest<void>(`/api/patients/${encodeURIComponent(patientId)}`, {
      method: 'DELETE',
    }),

  aiExtractPatient: (payload: {
    intakeNotes?: string;
    documentBase64?: string;
    documentMimeType?: string;
  }) =>
    httpRequest<AiExtractedPatient>('/api/patients/ai-extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPreAuthorizations: (
    params?: {
      status?: string;
      patientId?: string;
      search?: string;
      sortBy?: PreAuthSortField;
      sortDir?: SortDirection;
      pageNumber?: number;
      pageSize?: number;
    },
    signal?: AbortSignal
  ) =>
    httpRequest<PagedResult<PreAuthorizationRecord>>(
      `/api/pre-authorizations${buildQueryString(params)}`,
      { signal }
    ),

  createPreAuthorization: (payload: CreatePreAuthPayload) =>
    httpRequest<PreAuthorizationRecord>('/api/pre-authorizations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePreAuthStatus: (
    preAuthId: string,
    payload: {
      status: PreAuthStatus;
      payerAuthorizationCode?: string;
      reviewerNotes?: string;
    }
  ) =>
    httpRequest<PreAuthorizationRecord>(
      `/api/pre-authorizations/${encodeURIComponent(preAuthId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  getAdminUsers: (signal?: AbortSignal) => httpRequest<AuthUser[]>('/api/admin/users', { signal }),

  getHrmsEmployees: (signal?: AbortSignal) =>
    httpRequest<HrmsEmployeeApiRecord[]>('/api/hrms/employees', { signal }),

  askHrmsAi: (payload: { prompt: string; month: string; contextSummary?: string }) =>
    httpRequest<{ reply: string; usedGemini: boolean }>('/api/hrms/ai/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  parseHrmsStaffText: (rawText: string) =>
    httpRequest<{
      employees: HrmsEmployeePayload[];
      usedGemini: boolean;
    }>('/api/hrms/ai/parse-staff', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    }),

  bulkCreateHrmsEmployees: (payload: HrmsEmployeePayload[]) =>
    httpRequest<HrmsEmployeeApiRecord[]>('/api/hrms/employees/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createHrmsEmployee: (payload: HrmsEmployeePayload) =>
    httpRequest<HrmsEmployeeApiRecord>('/api/hrms/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateHrmsEmployee: (employeeId: number, payload: HrmsEmployeePayload) =>
    httpRequest<HrmsEmployeeApiRecord>(`/api/hrms/employees/${employeeId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getHrmsAttendance: (month?: string, signal?: AbortSignal) =>
    httpRequest<HrmsAttendanceApiRecord[]>(
      `/api/hrms/attendance${buildQueryString({ month })}`,
      { signal }
    ),

  upsertHrmsAttendance: (payload: HrmsAttendanceUpsertPayload) =>
    httpRequest<HrmsAttendanceApiRecord>('/api/hrms/attendance', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  bulkUpsertHrmsAttendance: (payload: HrmsAttendanceUpsertPayload[]) =>
    httpRequest<HrmsAttendanceApiRecord[]>('/api/hrms/attendance/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getHrmsLeaves: (signal?: AbortSignal) =>
    httpRequest<HrmsLeaveApiRecord[]>('/api/hrms/leaves', { signal }),

  createHrmsLeave: (payload: HrmsLeaveCreatePayload) =>
    httpRequest<HrmsLeaveApiRecord>('/api/hrms/leaves', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  decideHrmsLeave: (leaveRequestId: number, approved: boolean) =>
    httpRequest<HrmsLeaveApiRecord>(`/api/hrms/leaves/${leaveRequestId}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ approved }),
    }),

  getHrmsPayrollStatuses: (signal?: AbortSignal) =>
    httpRequest<Record<string, HrmsPayrollStatusValue>>('/api/hrms/payroll/statuses', {
      signal,
    }),

  updateHrmsPayrollStatus: (payMonth: string, status: HrmsPayrollStatusValue) =>
    httpRequest<{ payMonth: string; status: HrmsPayrollStatusValue }>(
      `/api/hrms/payroll/statuses/${encodeURIComponent(payMonth)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ status }),
      }
    ),

  getPatientPortalMe: (signal?: AbortSignal) =>
    httpRequest<{
      patient: PatientRecord | null;
      preAuthorizations: PreAuthorizationRecord[];
    }>('/api/patient-portal/me', { signal }),

  getCopilotCapabilities: (scopeRole?: string, signal?: AbortSignal) =>
    httpRequest<CopilotCapabilities>(
      `/api/ai/copilot/capabilities${buildQueryString({ scopeRole })}`,
      { signal }
    ),

  getCopilotConversations: (signal?: AbortSignal) =>
    httpRequest<CopilotConversationSummary[]>('/api/ai/copilot/conversations', { signal }),

  createCopilotConversation: (payload?: { title?: string; activeSection?: string }) =>
    httpRequest<CopilotConversationSummary>('/api/ai/copilot/conversations', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  getCopilotConversation: (conversationId: string, signal?: AbortSignal) =>
    httpRequest<CopilotConversationDetail>(
      `/api/ai/copilot/conversations/${encodeURIComponent(conversationId)}`,
      { signal }
    ),

  renameCopilotConversation: (conversationId: string, title: string) =>
    httpRequest<CopilotConversationSummary>(
      `/api/ai/copilot/conversations/${encodeURIComponent(conversationId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }
    ),

  deleteCopilotConversation: (conversationId: string) =>
    httpRequest<void>(`/api/ai/copilot/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    }),

  askGlobalCopilot: (payload: {
    prompt: string;
    conversationId?: string;
    activeSection?: string;
    scopeRole?: string;
    attachmentName?: string;
    attachmentMimeType?: string;
    attachmentBase64?: string;
    attachmentText?: string;
  }) =>
    httpRequest<CopilotResponse>('/api/ai/copilot/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
