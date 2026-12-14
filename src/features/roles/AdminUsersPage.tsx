import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import type { AuthUser } from '../../shared/types/healthcare';
import { AlertBanner, EmptyLedger, PageHeader } from '../../shared/ui/Primitives';
import { formatEditorialDate, ROLE_LABELS } from '../../shared/utils/formatters';

export function AdminUsersPage() {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.getAdminUsers(signal);
      setUsers(list);
    } catch (err: unknown) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to load staff directory.');
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadUsers(controller.signal);
    return () => controller.abort();
  }, [loadUsers]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${users.length} active ${users.length === 1 ? 'account' : 'accounts'}`}
        title="Staff & Role Access"
        subtitle="Directory of provisioned SmarterHealth accounts across Front Desk, Physician, Administrator, and Patient roles."
        actions={
          <button
            type="button"
            onClick={() => void loadUsers()}
            aria-label="Refresh directory"
            className="p-2 text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule)] hover:border-[var(--rule-strong)] rounded-sm transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        }
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 bg-[var(--surface-subtle)] rounded-sm animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <EmptyLedger
            title="No user accounts registered"
            description="Accounts created through the registration flow will appear here with their assigned clinical role."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 text-[11px] font-medium text-[var(--ink-muted)]">
                  <th className="py-3 px-5">Full Name</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-5 text-right">Provisioned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)] text-sm">
                {users.map((u) => (
                  <tr
                    key={u.userId}
                    className="hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <td className="py-3.5 px-5 font-medium text-[var(--ink)]">{u.fullName}</td>
                    <td className="py-3.5 px-4 text-xs font-medium text-[var(--accent)]">
                      {ROLE_LABELS[u.role]}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--ink-secondary)]">
                      {u.department ?? '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[var(--ink-secondary)]">
                      {u.email}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                      {formatEditorialDate(u.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
