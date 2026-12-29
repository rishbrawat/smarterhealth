import { useCallback, useEffect, useReducer } from 'react';
import { ClipboardList, Loader2, RefreshCw } from 'lucide-react';
import { apiClient, isAbortError } from '../../../../shared/api/apiClient';
import type { CopilotActionAuditEntry } from '../../types';
import { formatTimestamp } from './formatTimestamp';

function getAuditBadgeStyle(status: string): React.CSSProperties {
  const key = status.toLowerCase();
  if (key === 'executed') {
    return {
      backgroundColor: 'var(--alert-success-bg)',
      borderColor: 'var(--alert-success-border)',
      color: 'var(--alert-success-ink)',
    };
  }
  if (key === 'failed') {
    return {
      backgroundColor: 'var(--alert-error-bg)',
      borderColor: 'var(--alert-error-border)',
      color: 'var(--alert-error-ink)',
    };
  }
  if (key === 'proposed') {
    return {
      backgroundColor: 'var(--alert-warn-bg)',
      borderColor: 'var(--alert-warn-border)',
      color: 'var(--alert-warn-ink)',
    };
  }
  return {
    backgroundColor: 'var(--canvas)',
    borderColor: 'var(--rule-strong)',
    color: 'var(--ink-muted)',
  };
}

interface AuditTabState {
  entries: CopilotActionAuditEntry[];
  loading: boolean;
  error: string | null;
}

type AuditTabAction =
  | { type: 'LOAD_START' }
  | { type: 'LOAD_SUCCESS'; entries: CopilotActionAuditEntry[] }
  | { type: 'LOAD_ERROR'; error: string };

const INITIAL_AUDIT_STATE: AuditTabState = {
  entries: [],
  loading: false,
  error: null,
};

function auditReducer(state: AuditTabState, action: AuditTabAction): AuditTabState {
  switch (action.type) {
    case 'LOAD_START':
      return { ...state, loading: true, error: null };
    case 'LOAD_SUCCESS':
      return { entries: action.entries, loading: false, error: null };
    case 'LOAD_ERROR':
      return { ...state, loading: false, error: action.error };
  }
}

export function AuditSettingsTab() {
  const [state, dispatch] = useReducer(auditReducer, INITIAL_AUDIT_STATE);

  const fetchAudit = useCallback(async (signal?: AbortSignal) => {
    dispatch({ type: 'LOAD_START' });
    try {
      const items = await apiClient.getCopilotAudit(50, signal);
      if (signal?.aborted) return;
      dispatch({ type: 'LOAD_SUCCESS', entries: Array.isArray(items) ? items : [] });
    } catch (err: unknown) {
      if (isAbortError(err) || signal?.aborted) return;
      dispatch({
        type: 'LOAD_ERROR',
        error: err instanceof Error ? err.message : 'Unable to load action audit log.',
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchAudit(controller.signal);
    return () => controller.abort();
  }, [fetchAudit]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-[var(--ink-muted)]">Recent actions and changes.</p>
        <button
          type="button"
          onClick={() => void fetchAudit()}
          disabled={state.loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11.5px] font-medium text-[var(--ink-secondary)] disabled:opacity-50 transition-colors shrink-0"
        >
          <RefreshCw className={`w-3 h-3 ${state.loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {state.loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading audit log…</span>
        </div>
      ) : state.error ? (
        <div
          className="p-3.5 rounded-lg border text-[12.5px] flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--alert-error-bg)',
            borderColor: 'var(--alert-error-border)',
            color: 'var(--alert-error-ink)',
          }}
        >
          <span>{state.error}</span>
          <button
            type="button"
            onClick={() => void fetchAudit()}
            className="px-2.5 py-1 rounded-md border border-current text-[11.5px] font-medium hover:opacity-80 shrink-0"
          >
            Retry
          </button>
        </div>
      ) : state.entries.length === 0 ? (
        <div className="py-10 text-center rounded-lg border border-dashed border-[var(--rule-strong)] bg-[var(--canvas)]/50">
          <ClipboardList className="w-5 h-5 mx-auto text-[var(--ink-muted)] mb-2" />
          <p className="text-[13px] font-medium text-[var(--ink)]">No action history yet</p>
          <p className="text-[12px] text-[var(--ink-muted)] mt-0.5">
            Proposed and confirmed actions will appear here with audit IDs.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/60">
          {state.entries.map((entry) => (
            <div key={entry.auditId} className="px-3.5 py-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-full border text-[10.5px] font-medium"
                    style={getAuditBadgeStyle(entry.status)}
                  >
                    {entry.status}
                  </span>
                  <span className="font-mono text-[11.5px] font-medium text-[var(--ink)] truncate">
                    {entry.actionType}
                  </span>
                  {entry.targetId && (
                    <span className="text-[10.5px] font-mono text-[var(--ink-muted)]">
                      target: {entry.targetId}
                    </span>
                  )}
                </div>
                <span className="text-[10.5px] text-[var(--ink-muted)] tabular-nums shrink-0">
                  {formatTimestamp(entry.resolvedAt || entry.createdAt)}
                </span>
              </div>

              <p className="text-[12px] text-[var(--ink-secondary)] leading-snug">
                {entry.summary}
              </p>

              {entry.errorMessage && (
                <p
                  className="text-[11.5px] leading-snug"
                  style={{ color: 'var(--alert-error-ink)' }}
                >
                  {entry.errorMessage}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--ink-muted)]">
                <span>
                  Role:{' '}
                  <span className="text-[var(--ink-secondary)] font-medium">
                    {entry.effectiveRole}
                  </span>
                  {entry.userRole !== entry.effectiveRole && (
                    <span> (actual: {entry.userRole})</span>
                  )}
                </span>
                <span className="ml-auto font-mono" title={entry.auditId}>
                  #{entry.auditId.slice(0, 8)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
