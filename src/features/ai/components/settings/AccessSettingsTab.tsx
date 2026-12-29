import { Check, Lock, ShieldCheck } from 'lucide-react';
import type { CopilotCapabilities } from '../../types';

export interface AccessSettingsTabProps {
  capabilities?: CopilotCapabilities | null;
  userRoleLabel?: string;
  writeAccessEnabled: boolean;
}

export function AccessSettingsTab({
  capabilities,
  userRoleLabel,
  writeAccessEnabled,
}: AccessSettingsTabProps) {
  const isPreviewingScope =
    Boolean(capabilities?.actualRole) &&
    Boolean(capabilities?.role) &&
    capabilities?.actualRole !== capabilities?.role;

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] shrink-0">
            <ShieldCheck className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[var(--ink)] truncate">
              {capabilities?.scopeLabel || userRoleLabel || 'Role-Scoped Access'}
            </div>
            <div className="text-[12px] text-[var(--ink-muted)]">
              {isPreviewingScope
                ? `Previewing ${capabilities?.role} scope (signed in as ${capabilities?.actualRole})`
                : `Active role: ${userRoleLabel || capabilities?.role || 'Current user'}`}
            </div>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full border border-[var(--rule-strong)] bg-[var(--surface)] text-[11px] font-medium text-[var(--ink-secondary)]">
          Write Access: {writeAccessEnabled ? 'Enabled' : 'Paused'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Authorized Scopes */}
        <div className="p-3.5 rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/50 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink)]">
            <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Authorized Scopes</span>
          </div>
          {capabilities?.allowedScopes?.length ? (
            <ul className="space-y-1.5">
              {capabilities.allowedScopes.map((scope) => (
                <li
                  key={scope}
                  className="flex items-start gap-2 text-[12px] text-[var(--ink-secondary)]"
                >
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--status-approved)] shrink-0" />
                  <span>{scope}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-[var(--ink-muted)]">
              Scope details will appear once capabilities load.
            </p>
          )}
        </div>

        {/* Restricted Scopes */}
        <div className="p-3.5 rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/50 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink)]">
            <Lock className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
            <span>Restricted Scopes</span>
          </div>
          {capabilities?.restrictedScopes?.length ? (
            <ul className="space-y-1.5">
              {capabilities.restrictedScopes.map((scope) => (
                <li
                  key={scope}
                  className="flex items-start gap-2 text-[12px] text-[var(--ink-muted)]"
                >
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--rule-strong)] shrink-0" />
                  <span>{scope}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-[var(--ink-muted)]">
              No additional scope restrictions apply to this role.
            </p>
          )}
        </div>
      </div>

      <div className="px-3.5 py-2.5 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)]/50 text-[11.5px] text-[var(--ink-muted)] leading-relaxed">
        Actions are checked against your role and recorded in the Audit Log.
      </div>
    </div>
  );
}
