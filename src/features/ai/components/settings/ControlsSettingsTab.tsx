import { Lock, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import type { CopilotSettings } from '../../types';

const RESPONSE_STYLES: { value: CopilotSettings['responseStyle']; label: string }[] = [
  { value: 'concise', label: 'Short' },
  { value: 'balanced', label: 'Normal' },
  { value: 'detailed', label: 'Detailed' },
];

const HISTORY_TURN_OPTIONS = [4, 8, 16, 24] as const;

interface ToggleRowProps {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({ id, title, description, checked, onChange }: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <label htmlFor={id} className="cursor-pointer min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--ink)]">{title}</div>
        <div className="text-[12px] text-[var(--ink-muted)] leading-snug mt-0.5">
          {description}
        </div>
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
        style={{
          backgroundColor: checked ? 'var(--accent-cta)' : 'var(--surface-subtle)',
          borderColor: checked ? 'var(--accent-cta)' : 'var(--rule-strong)',
        }}
      >
        <span
          className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform"
          style={{
            transform: checked ? 'translateX(17px)' : 'translateX(2px)',
          }}
        />
      </button>
    </div>
  );
}

export interface ControlsSettingsTabProps {
  settings: CopilotSettings;
  onUpdateSettings: (patch: Partial<CopilotSettings>) => void;
  onResetSettings: () => void;
}

export function ControlsSettingsTab({
  settings,
  onUpdateSettings,
  onResetSettings,
}: ControlsSettingsTabProps) {
  return (
    <div className="space-y-5">
      <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg px-4 bg-[var(--canvas)]/60">
        <ToggleRow
          id="toggle-write-access"
          title="Write Access"
          description="Ask before saving any changes."
          checked={settings.writeAccessEnabled}
          onChange={(writeAccessEnabled) => onUpdateSettings({ writeAccessEnabled })}
        />
        <ToggleRow
          id="toggle-memory"
          title="Memory"
          description="Remember preferences across chats."
          checked={settings.memoryEnabled}
          onChange={(memoryEnabled) => onUpdateSettings({ memoryEnabled })}
        />
        <ToggleRow
          id="toggle-rag"
          title="Live Data"
          description="Use clinic records when answering."
          checked={settings.ragContextEnabled}
          onChange={(ragContextEnabled) => onUpdateSettings({ ragContextEnabled })}
        />
        <ToggleRow
          id="toggle-streaming"
          title="Streaming"
          description="Show replies as they are written."
          checked={settings.streamingEnabled}
          onChange={(streamingEnabled) => onUpdateSettings({ streamingEnabled })}
        />
        <ToggleRow
          id="toggle-followups"
          title="Follow-ups"
          description="Show next-question suggestions."
          checked={settings.autoFollowUps}
          onChange={(autoFollowUps) => onUpdateSettings({ autoFollowUps })}
        />
      </div>

      <div className="rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/60 px-4 py-3 flex items-start gap-2.5 text-[12px] text-[var(--ink-secondary)]">
        <Lock className="w-3.5 h-3.5 text-[var(--accent)] mt-0.5 shrink-0" />
        <div>
          <span className="font-medium text-[var(--ink)]">Safety protections are always on.</span>{' '}
          Salary increases are blocked, attachments cannot trigger actions on their own, and every change is logged.
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Response Style */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--ink)]">Reply length</div>
          <div
            role="group"
            aria-label="Reply length"
            className="grid grid-cols-3 p-1 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)]"
          >
            {RESPONSE_STYLES.map((opt) => {
              const active = settings.responseStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdateSettings({ responseStyle: opt.value })}
                  className="py-1.5 px-2 rounded-md text-[12px] font-medium transition-colors"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--ink)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                        }
                      : {
                          color: 'var(--ink-muted)',
                        }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* History Context */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--ink)]">Chat history</div>
          <div
            role="group"
            aria-label="Chat history messages"
            className="grid grid-cols-4 p-1 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)]"
          >
            {HISTORY_TURN_OPTIONS.map((count) => {
              const active = settings.historyTurns === count;
              return (
                <button
                  key={count}
                  type="button"
                  onClick={() => onUpdateSettings({ historyTurns: count })}
                  className="py-1.5 px-2 rounded-md text-[12px] font-medium tabular-nums transition-colors"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--ink)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                        }
                      : {
                          color: 'var(--ink-muted)',
                        }
                  }
                >
                  {count}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="pt-2 flex items-center justify-end border-t border-[var(--rule)]">
        <button
          type="button"
          onClick={() => {
            onResetSettings();
            toast.success('Scopilot settings reset to defaults.');
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset defaults</span>
        </button>
      </div>
    </div>
  );
}
