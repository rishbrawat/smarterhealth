import type {
  AiExtractedPatient,
  AuthResponse,
  AuthUser,
  CreatePreAuthPayload,
  FrontDeskDashboardData,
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
  ) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.gender) qs.set('gender', params.gender);
    if (params?.registrationSource) qs.set('registrationSource', params.registrationSource);
    if (params?.sortBy) qs.set('sortBy', params.sortBy);
    if (params?.sortDir) qs.set('sortDir', params.sortDir);
    if (params?.pageNumber) qs.set('pageNumber', String(params.pageNumber));
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return httpRequest<PagedResult<PatientRecord>>(`/api/patients${suffix}`, { signal });
  },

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
  ) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.patientId) qs.set('patientId', params.patientId);
    if (params?.search) qs.set('search', params.search);
    if (params?.sortBy) qs.set('sortBy', params.sortBy);
    if (params?.sortDir) qs.set('sortDir', params.sortDir);
    if (params?.pageNumber) qs.set('pageNumber', String(params.pageNumber));
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return httpRequest<PagedResult<PreAuthorizationRecord>>(`/api/pre-authorizations${suffix}`, {
      signal,
    });
  },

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

  getPatientPortalMe: (signal?: AbortSignal) =>
    httpRequest<{
      patient: PatientRecord | null;
      preAuthorizations: PreAuthorizationRecord[];
    }>('/api/patient-portal/me', { signal }),
};
