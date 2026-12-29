import { useCallback, useEffect, useReducer } from 'react';
import { AlertCircle, Brain, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../../../shared/api/apiClient';
import type { CopilotMemoryItem } from '../../types';
import { formatTimestamp } from './formatTimestamp';

const MEMORY_CATEGORIES = [
  { value: 'preference', label: 'Preference' },
  { value: 'fact', label: 'Fact' },
  { value: 'workflow', label: 'Workflow' },
  { value: 'note', label: 'Note' },
];

interface MemoryTabState {
  items: CopilotMemoryItem[];
  loading: boolean;
  error: string | null;
  category: string;
  content: string;
  inputError: string | null;
  saving: boolean;
  deletingId: string | null;
}

type MemoryTabAction =
  | { type: 'LOAD_START' }
  | { type: 'LOAD_SUCCESS'; items: CopilotMemoryItem[] }
  | { type: 'LOAD_ERROR'; error: string }
  | { type: 'SET_CATEGORY'; category: string }
  | { type: 'SET_CONTENT'; content: string }
  | { type: 'SET_INPUT_ERROR'; error: string | null }
  | { type: 'SAVE_START' }
  | { type: 'SAVE_SUCCESS'; item: CopilotMemoryItem }
  | { type: 'SAVE_DONE' }
  | { type: 'DELETE_START'; id: string }
  | { type: 'DELETE_SUCCESS'; id: string }
  | { type: 'DELETE_DONE' };

const INITIAL_MEMORY_STATE: MemoryTabState = {
  items: [],
  loading: false,
  error: null,
  category: 'preference',
  content: '',
  inputError: null,
  saving: false,
  deletingId: null,
};

function memoryReducer(state: MemoryTabState, action: MemoryTabAction): MemoryTabState {
  switch (action.type) {
    case 'LOAD_START':
      return { ...state, loading: true, error: null };
    case 'LOAD_SUCCESS':
      return { ...state, loading: false, items: action.items };
    case 'LOAD_ERROR':
      return { ...state, loading: false, error: action.error };
    case 'SET_CATEGORY':
      return { ...state, category: action.category };
    case 'SET_CONTENT': {
      const trimmed = action.content.trim();
      return {
        ...state,
        content: action.content,
        inputError: trimmed.length === 0 || trimmed.length >= 3 ? null : state.inputError,
      };
    }
    case 'SET_INPUT_ERROR':
      return { ...state, inputError: action.error };
    case 'SAVE_START':
      return { ...state, inputError: null, saving: true };
    case 'SAVE_SUCCESS':
      return {
        ...state,
        items: [action.item, ...state.items],
        content: '',
        inputError: null,
      };
    case 'SAVE_DONE':
      return { ...state, saving: false };
    case 'DELETE_START':
      return { ...state, deletingId: action.id };
    case 'DELETE_SUCCESS':
      return { ...state, items: state.items.filter((item) => item.memoryId !== action.id) };
    case 'DELETE_DONE':
      return { ...state, deletingId: null };
  }
}

export interface MemorySettingsTabProps {
  memoryEnabled: boolean;
}

export function MemorySettingsTab({ memoryEnabled }: MemorySettingsTabProps) {
  const [state, dispatch] = useReducer(memoryReducer, INITIAL_MEMORY_STATE);

  const fetchMemories = useCallback(async (signal?: AbortSignal) => {
    dispatch({ type: 'LOAD_START' });
    try {
      const items = await apiClient.getCopilotMemories(signal);
      if (signal?.aborted) return;
      dispatch({ type: 'LOAD_SUCCESS', items: Array.isArray(items) ? items : [] });
    } catch (err: unknown) {
      if (isAbortError(err) || signal?.aborted) return;
      dispatch({
        type: 'LOAD_ERROR',
        error: err instanceof Error ? err.message : 'Unable to load saved memories.',
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMemories(controller.signal);
    return () => controller.abort();
  }, [fetchMemories]);

  async function handleAddMemory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = state.content.trim();
    if (state.saving) return;
    if (trimmed.length < 3) {
      const msg = 'Memory must be at least 3 characters.';
      dispatch({ type: 'SET_INPUT_ERROR', error: msg });
      toast.error(msg);
      return;
    }
    dispatch({ type: 'SAVE_START' });
    try {
      const created = await apiClient.createCopilotMemory({
        category: state.category,
        content: trimmed,
      });
      dispatch({ type: 'SAVE_SUCCESS', item: created });
      toast.success('Memory saved.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save memory.');
    } finally {
      dispatch({ type: 'SAVE_DONE' });
    }
  }

  async function handleDeleteMemory(memoryId: string) {
    if (state.deletingId) return;
    dispatch({ type: 'DELETE_START', id: memoryId });
    try {
      await apiClient.deleteCopilotMemory(memoryId);
      dispatch({ type: 'DELETE_SUCCESS', id: memoryId });
      toast.success('Memory removed.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete memory.');
    } finally {
      dispatch({ type: 'DELETE_DONE' });
    }
  }

  const trimmedLength = state.content.trim().length;
  const showShortWarning = trimmedLength > 0 && trimmedLength < 3;

  return (
    <div className="space-y-4">
      {!memoryEnabled && (
        <div
          className="px-3 py-2 rounded-lg border text-[12px] flex items-center gap-2"
          style={{
            backgroundColor: 'var(--alert-warn-bg)',
            borderColor: 'var(--alert-warn-border)',
            color: 'var(--alert-warn-ink)',
          }}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Memory is currently off in Controls.</span>
        </div>
      )}

      {/* Add Memory Form */}
      <div className="space-y-1.5">
        <form
          onSubmit={(e) => void handleAddMemory(e)}
          className="flex flex-col sm:flex-row gap-2"
        >
          <select
            value={state.category}
            onChange={(e) => dispatch({ type: 'SET_CATEGORY', category: e.target.value })}
            aria-label="Memory category"
            className="sm:w-36 px-2.5 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] text-[12.5px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          >
            {MEMORY_CATEGORIES.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={state.content}
            onChange={(e) => dispatch({ type: 'SET_CONTENT', content: e.target.value })}
            placeholder="Add a preference or note for Scopilot to remember…"
            maxLength={500}
            aria-invalid={Boolean(state.inputError) || showShortWarning}
            className="flex-1 px-3 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] text-[12.5px] text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={trimmedLength < 3 || state.saving}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-[12.5px] font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
            style={{ backgroundColor: 'var(--accent-cta)' }}
          >
            {state.saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            <span>Save</span>
          </button>
        </form>
        {(state.inputError || showShortWarning) && (
          <p
            role="alert"
            className="text-[11.5px] leading-snug"
            style={{ color: 'var(--alert-error-ink)' }}
          >
            {state.inputError ?? 'Enter at least 3 characters to save a memory.'}
          </p>
        )}
      </div>

      {state.loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading memories…</span>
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
            onClick={() => void fetchMemories()}
            className="px-2.5 py-1 rounded-md border border-current text-[11.5px] font-medium hover:opacity-80 shrink-0"
          >
            Retry
          </button>
        </div>
      ) : state.items.length === 0 ? (
        <div className="py-10 text-center rounded-lg border border-dashed border-[var(--rule-strong)] bg-[var(--canvas)]/50">
          <Brain className="w-5 h-5 mx-auto text-[var(--ink-muted)] mb-2" />
          <p className="text-[13px] font-medium text-[var(--ink)]">No saved memories yet</p>
          <p className="text-[12px] text-[var(--ink-muted)] mt-0.5">
            Add a note above or ask Scopilot to remember something.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/60">
          {state.items.map((item) => (
            <li
              key={item.memoryId}
              className="px-3.5 py-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[10.5px] font-medium text-[var(--accent)] capitalize">
                    {item.category}
                  </span>
                  <span className="text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                    {formatTimestamp(item.updatedAt || item.createdAt)}
                  </span>
                </div>
                <p className="text-[12.5px] text-[var(--ink)] leading-relaxed break-words">
                  {item.content}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteMemory(item.memoryId)}
                disabled={state.deletingId === item.memoryId}
                aria-label="Delete memory"
                title="Delete memory"
                className="p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--status-denied)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors shrink-0"
              >
                {state.deletingId === item.memoryId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
