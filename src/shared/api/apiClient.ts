import type {
  CopilotActionAuditEntry,
  CopilotActionProposal,
  CopilotActionResult,
  CopilotBatchResult,
  CopilotCapabilities,
  CopilotConversationDetail,
  CopilotConversationSummary,
  CopilotMemoryItem,
  CopilotResponse,
  CopilotSettings,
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

function parseSseFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) return fallback;
  const utf8Match = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim().replace(/^"|"$/g, '');
    }
  }
  const match = contentDisposition.match(/filename\s*=\s*("?)([^";]+)\1/i);
  return match?.[2]?.trim() || fallback;
}

function sanitizeDownloadName(title: string, ext: 'md' | 'json' | 'csv' | 'xlsx' | 'pdf'): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${cleaned || 'scopilot-report'}.${ext}`;
}

export interface CopilotAskPayload {
  prompt: string;
  conversationId?: string;
  activeSection?: string;
  scopeRole?: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentBase64?: string;
  attachmentText?: string;
  settings?: Partial<CopilotSettings>;
}

export interface CopilotStreamMeta {
  conversationId?: string | null;
  conversationTitle?: string | null;
  roleScope?: string | null;
  [key: string]: unknown;
}

export interface CopilotStreamHandlers {
  onMeta?: (meta: CopilotStreamMeta) => void;
  onDelta: (text: string) => void;
  onDone: (response: CopilotResponse) => void;
  onError: (error: Error) => void;
}

async function fetchWithAuthRetry(
  endpoint: string,
  init: RequestInit = {},
  allowRetry = true
): Promise<Response> {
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
      return fetchWithAuthRetry(endpoint, init, false);
    }
    inMemoryToken = null;
    onSessionExpiredCallback?.();
  }

  return response;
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

  askGlobalCopilot: (payload: CopilotAskPayload, signal?: AbortSignal) =>
    httpRequest<CopilotResponse>('/api/ai/copilot/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }),

  streamGlobalCopilot: async (
    payload: CopilotAskPayload,
    handlers: CopilotStreamHandlers,
    signal?: AbortSignal
  ): Promise<void> => {
    let errorNotified = false;
    let doneReceived = false;

    const notifyError = (err: Error) => {
      if (errorNotified || signal?.aborted) return;
      errorNotified = true;
      handlers.onError(err);
    };

    try {
      const response = await fetchWithAuthRetry('/api/ai/copilot/stream', {
        method: 'POST',
        headers: {
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
      });

      if (!response.ok) {
        const contentType = response.headers.get('content-type') ?? '';
        const errData = contentType.includes('application/json')
          ? await response.json().catch(() => null)
          : null;
        const message =
          (errData && typeof errData.error === 'string' && errData.error) ||
          (errData && typeof errData.detail === 'string' && errData.detail) ||
          `Streaming request failed (${response.status})`;
        notifyError(new Error(message));
        return;
      }

      if (!response.body) {
        notifyError(new Error('Streaming response body is unavailable.'));
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const dispatchFrame = (rawFrame: string) => {
        const normalized = rawFrame.replace(/\r\n/g, '\n');
        const lines = normalized.split('\n');
        let eventName = 'message';
        const dataLines: string[] = [];

        for (const line of lines) {
          if (!line || line.startsWith(':')) continue;
          const colonIdx = line.indexOf(':');
          const field = colonIdx >= 0 ? line.slice(0, colonIdx) : line;
          const rawValue = colonIdx >= 0 ? line.slice(colonIdx + 1) : '';
          const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;
          if (field === 'event') {
            eventName = value.trim() || 'message';
          } else if (field === 'data') {
            dataLines.push(value);
          }
        }

        if (dataLines.length === 0) return;
        const dataText = dataLines.join('\n');

        const tryParseJson = (): unknown => {
          try {
            return JSON.parse(dataText);
          } catch {
            return undefined;
          }
        };

        if (eventName === 'meta') {
          const parsed = tryParseJson();
          if (parsed && typeof parsed === 'object') {
            handlers.onMeta?.(parsed as CopilotStreamMeta);
          }
          return;
        }

        if (eventName === 'delta') {
          const parsed = tryParseJson();
          if (typeof parsed === 'string') {
            handlers.onDelta(parsed);
          } else if (parsed && typeof parsed === 'object') {
            const obj = parsed as Record<string, unknown>;
            const chunk =
              typeof obj.text === 'string'
                ? obj.text
                : typeof obj.delta === 'string'
                  ? obj.delta
                  : typeof obj.chunk === 'string'
                    ? obj.chunk
                    : '';
            if (chunk) handlers.onDelta(chunk);
          } else {
            handlers.onDelta(dataText);
          }
          return;
        }

        if (eventName === 'done') {
          const parsed = tryParseJson();
          if (parsed && typeof parsed === 'object') {
            doneReceived = true;
            handlers.onDone(parsed as CopilotResponse);
          } else {
            notifyError(new Error('Invalid completion payload received from stream.'));
          }
          return;
        }

        if (eventName === 'error') {
          const parsed = tryParseJson();
          if (parsed && typeof parsed === 'object') {
            const obj = parsed as Record<string, unknown>;
            const msg =
              (typeof obj.error === 'string' && obj.error) ||
              (typeof obj.message === 'string' && obj.message) ||
              (typeof obj.detail === 'string' && obj.detail) ||
              'Streaming error occurred.';
            notifyError(new Error(msg));
          } else {
            notifyError(new Error(dataText || 'Streaming error occurred.'));
          }
          return;
        }

        // Default untyped SSE event fallback (matches backend `{ type, ... }` payloads)
        const parsed = tryParseJson();
        if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>;
          const frameType = typeof obj.type === 'string' ? obj.type : '';

          if (frameType === 'meta') {
            handlers.onMeta?.(obj as CopilotStreamMeta);
          } else if (frameType === 'delta') {
            const chunk =
              typeof obj.text === 'string'
                ? obj.text
                : typeof obj.delta === 'string'
                  ? obj.delta
                  : typeof obj.chunk === 'string'
                    ? obj.chunk
                    : '';
            if (chunk) handlers.onDelta(chunk);
          } else if (frameType === 'done') {
            const finalPayload =
              obj.response && typeof obj.response === 'object' ? obj.response : obj;
            doneReceived = true;
            handlers.onDone(finalPayload as CopilotResponse);
          } else if (frameType === 'error') {
            const msg =
              (typeof obj.error === 'string' && obj.error) ||
              (typeof obj.message === 'string' && obj.message) ||
              (typeof obj.detail === 'string' && obj.detail) ||
              'Streaming error occurred.';
            notifyError(new Error(msg));
          } else if (typeof obj.reply === 'string' && Array.isArray(obj.sources)) {
            doneReceived = true;
            handlers.onDone(parsed as CopilotResponse);
          } else if (typeof obj.delta === 'string') {
            handlers.onDelta(obj.delta);
          } else if (typeof obj.text === 'string') {
            handlers.onDelta(obj.text);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');

        let sepIndex = buffer.indexOf('\n\n');
        while (sepIndex !== -1) {
          const frame = buffer.slice(0, sepIndex);
          buffer = buffer.slice(sepIndex + 2);
          if (frame.trim()) {
            dispatchFrame(frame);
          }
          sepIndex = buffer.indexOf('\n\n');
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        dispatchFrame(buffer);
      }

      if (!doneReceived && !errorNotified && !signal?.aborted) {
        notifyError(new Error('Connection closed before response finished.'));
      }
    } catch (err: unknown) {
      if (isAbortError(err) || signal?.aborted) {
        return;
      }
      notifyError(err instanceof Error ? err : new Error('Streaming failed.'));
    }
  },

  executeCopilotAction: (payload: {
    conversationId?: string;
    messageId?: string;
    scopeRole?: string;
    proposal: CopilotActionProposal;
  }) =>
    httpRequest<CopilotActionResult>('/api/ai/copilot/execute', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelCopilotAction: (payload: {
    conversationId?: string;
    messageId?: string;
    scopeRole?: string;
    proposal: CopilotActionProposal;
  }) =>
    httpRequest<CopilotActionResult>('/api/ai/copilot/proposals/cancel', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  executeCopilotBatch: (payload: {
    conversationId?: string;
    messageId?: string;
    scopeRole?: string;
    proposals: CopilotActionProposal[];
  }) =>
    httpRequest<CopilotBatchResult>('/api/ai/copilot/execute-batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelCopilotBatch: (payload: {
    conversationId?: string;
    messageId?: string;
    scopeRole?: string;
    proposals: CopilotActionProposal[];
  }) =>
    httpRequest<CopilotBatchResult>('/api/ai/copilot/proposals/cancel-batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportCopilotBulkData: async (payload: {
    dataset: string;
    format: 'csv' | 'json' | 'xlsx' | 'pdf';
    conversationId?: string;
  }): Promise<{ filename: string; rowCount: number | null }> => {
    const response = await fetchWithAuthRetry('/api/ai/copilot/export-bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const errData = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : null;
      const message =
        (errData && typeof errData.error === 'string' && errData.error) ||
        (errData && typeof errData.detail === 'string' && errData.detail) ||
        `Export failed (${response.status})`;
      throw new Error(message);
    }

    const rowCountHeader = response.headers.get('x-export-row-count');
    const rowCount =
      rowCountHeader !== null && /^\d+$/.test(rowCountHeader.trim())
        ? Number.parseInt(rowCountHeader.trim(), 10)
        : null;

    if (payload.format === 'pdf' || payload.format === 'xlsx') {
      const envelope = (await response.json()) as {
        dataset: string;
        exportedAtUtc: string;
        role: string;
        rowCount: number;
        columns?: string[];
        rows?: string[][];
      };
      const exporters = await import('../../features/ai/utils/aiExporters');
      const datasetPayload = {
        dataset: envelope.dataset || payload.dataset,
        exportedAtUtc: envelope.exportedAtUtc || new Date().toISOString(),
        role: envelope.role || 'User',
        rowCount: envelope.rowCount ?? rowCount ?? 0,
        columns: envelope.columns ?? [],
        rows: envelope.rows ?? [],
      };
      const filename =
        payload.format === 'pdf'
          ? exporters.exportBulkDatasetPdf(datasetPayload)
          : exporters.exportBulkDatasetXlsx(datasetPayload);
      return { filename, rowCount: datasetPayload.rowCount };
    }

    const blob = await response.blob();
    const fallbackName = sanitizeDownloadName(`${payload.dataset}-export`, payload.format);
    const filename = parseSseFilename(
      response.headers.get('content-disposition'),
      fallbackName
    );

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    return { filename, rowCount };
  },

  fetchCopilotBulkDataPreview: async (payload: {
    dataset: string;
    format: 'csv' | 'json' | 'xlsx' | 'pdf';
    conversationId?: string;
  }): Promise<
    | { kind: 'csv'; filename: string; rowCount: number | null; text: string }
    | { kind: 'json'; filename: string; rowCount: number | null; text: string }
    | {
        kind: 'xlsx';
        filename: string;
        rowCount: number;
        columns: string[];
        rows: string[][];
        rawPayload: {
          dataset: string;
          exportedAtUtc: string;
          role: string;
          rowCount: number;
          columns: string[];
          rows: string[][];
        };
      }
    | { kind: 'pdf'; filename: string; rowCount: number; blob: Blob }
  > => {
    const response = await fetchWithAuthRetry('/api/ai/copilot/export-bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const errData = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : null;
      const message =
        (errData && typeof errData.error === 'string' && errData.error) ||
        (errData && typeof errData.detail === 'string' && errData.detail) ||
        `Preview failed (${response.status})`;
      throw new Error(message);
    }

    const rowCountHeader = response.headers.get('x-export-row-count');
    const rowCount =
      rowCountHeader !== null && /^\d+$/.test(rowCountHeader.trim())
        ? Number.parseInt(rowCountHeader.trim(), 10)
        : null;

    if (payload.format === 'pdf' || payload.format === 'xlsx') {
      const envelope = (await response.json()) as {
        dataset: string;
        exportedAtUtc: string;
        role: string;
        rowCount: number;
        columns?: string[];
        rows?: string[][];
      };
      const datasetPayload = {
        dataset: envelope.dataset || payload.dataset,
        exportedAtUtc: envelope.exportedAtUtc || new Date().toISOString(),
        role: envelope.role || 'User',
        rowCount: envelope.rowCount ?? rowCount ?? 0,
        columns: envelope.columns ?? [],
        rows: envelope.rows ?? [],
      };
      if (payload.format === 'pdf') {
        const exporters = await import('../../features/ai/utils/aiExporters');
        const { blob, filename } = exporters.buildBulkDatasetPdfBlob(datasetPayload);
        return { kind: 'pdf', filename, rowCount: datasetPayload.rowCount, blob };
      }
      const filename = sanitizeDownloadName(`${datasetPayload.dataset}-export`, 'xlsx');
      return {
        kind: 'xlsx',
        filename,
        rowCount: datasetPayload.rowCount,
        columns: datasetPayload.columns,
        rows: datasetPayload.rows,
        rawPayload: datasetPayload,
      };
    }

    const text = await response.text();
    const fallbackName = sanitizeDownloadName(`${payload.dataset}-export`, payload.format);
    const filename = parseSseFilename(
      response.headers.get('content-disposition'),
      fallbackName
    );
    if (payload.format === 'json') {
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // Keep raw JSON text if formatting fails
      }
      return { kind: 'json', filename, rowCount, text: formatted };
    }
    return { kind: 'csv', filename, rowCount, text };
  },

  getCopilotAudit: (limit?: number, signal?: AbortSignal) =>
    httpRequest<CopilotActionAuditEntry[]>(
      `/api/ai/copilot/audit${buildQueryString({ limit })}`,
      { signal }
    ),

  getCopilotMemories: (signal?: AbortSignal) =>
    httpRequest<CopilotMemoryItem[]>('/api/ai/copilot/memories', { signal }),

  createCopilotMemory: (payload: { category: string; content: string }) =>
    httpRequest<CopilotMemoryItem>('/api/ai/copilot/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCopilotMemory: (memoryId: string) =>
    httpRequest<void>(`/api/ai/copilot/memories/${encodeURIComponent(memoryId)}`, {
      method: 'DELETE',
    }),

  exportCopilotServerReport: async (payload: {
    title: string;
    content: string;
    format: 'md' | 'json';
    conversationId?: string;
  }): Promise<void> => {
    const response = await fetchWithAuthRetry('/api/ai/copilot/export-report', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? '';
      const errData = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : null;
      const message =
        (errData && typeof errData.error === 'string' && errData.error) ||
        (errData && typeof errData.detail === 'string' && errData.detail) ||
        `Export failed (${response.status})`;
      throw new Error(message);
    }

    const blob = await response.blob();
    const fallbackName = sanitizeDownloadName(payload.title, payload.format);
    const filename = parseSseFilename(
      response.headers.get('content-disposition'),
      fallbackName
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
