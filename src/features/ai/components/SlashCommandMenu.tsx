import { useEffect, useRef } from 'react';
import {
  Bookmark,
  CalendarCheck,
  CalendarOff,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FilePlus2,
  HelpCircle,
  Lock,
  Terminal,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import type { SlashCommandDef } from '../utils/slashCommands';

interface SlashCommandMenuProps {
  commands: SlashCommandDef[];
  activeIndex: number;
  onSelect: (cmd: SlashCommandDef) => void;
  onHover?: (index: number) => void;
  id?: string;
}

function getCommandIcon(command: string) {
  switch (command) {
    case '/help':
      return HelpCircle;
    case '/add-employee':
      return Users;
    case '/register-patient':
      return UserPlus;
    case '/update-patient':
      return UserCog;
    case '/create-preauth':
      return FilePlus2;
    case '/update-preauth':
      return ClipboardCheck;
    case '/mark-attendance':
      return CalendarCheck;
    case '/apply-leave':
      return CalendarOff;
    case '/decide-leave':
      return CheckCircle2;
    case '/set-payroll':
      return Lock;
    case '/remember':
      return Bookmark;
    case '/export':
      return Download;
    default:
      return Terminal;
  }
}

export function SlashCommandMenu({
  commands,
  activeIndex,
  onSelect,
  onHover,
  id = 'scopilot-slash-menu',
}: SlashCommandMenuProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-slash-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (commands.length === 0) {
    return null;
  }

  return (
    <div
      id={id}
      ref={listRef}
      role="listbox"
      aria-label="Slash commands"
      className="absolute bottom-full left-0 right-0 z-30 mb-2 max-h-64 overflow-y-auto rounded-lg border shadow-lg"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--rule-strong)',
      }}
    >
      <div
        className="sticky top-0 z-10 flex items-center justify-between border-b px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--rule)',
          color: 'var(--ink-muted)',
        }}
      >
        <span className="inline-flex items-center gap-1.5">
          <Terminal className="w-3 h-3" style={{ color: 'var(--accent)' }} />
          <span>Slash Commands</span>
        </span>
        <span className="normal-case tracking-normal">↑↓ navigate · Enter/Tab insert · Esc</span>
      </div>

      <div className="p-1">
        {commands.map((cmd, index) => {
          const active = index === activeIndex;
          const Icon = getCommandIcon(cmd.command);
          return (
            <button
              key={cmd.command}
              type="button"
              role="option"
              aria-selected={active}
              data-slash-index={index}
              onMouseDown={(e) => {
                // Prevent textarea blur before selection completes
                e.preventDefault();
                onSelect(cmd);
              }}
              onMouseEnter={() => onHover?.(index)}
              className="w-full text-left rounded-md px-2.5 py-2 transition-colors flex items-start gap-2.5"
              style={{
                backgroundColor: active ? 'var(--accent-tint)' : 'transparent',
                color: 'var(--ink)',
              }}
            >
              <span
                className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                style={{
                  backgroundColor: active ? 'var(--surface)' : 'var(--canvas)',
                  borderColor: active ? 'var(--accent-border)' : 'var(--rule)',
                  color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
              </span>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="font-mono text-[12px] font-semibold truncate"
                      style={{ color: active ? 'var(--accent)' : 'var(--ink)' }}
                    >
                      {cmd.command}
                    </span>
                    <span
                      className="text-[11px] truncate"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {cmd.label}
                    </span>
                  </div>
                  {cmd.isWrite && (
                    <span
                      className="shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium"
                      style={{
                        backgroundColor: 'var(--canvas)',
                        borderColor: 'var(--rule-strong)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      Confirm
                    </span>
                  )}
                </div>
                <p
                  className="text-[11.5px] leading-snug truncate"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  {cmd.description}
                </p>
                <p
                  className="font-mono text-[10.5px] truncate"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {cmd.usage}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
