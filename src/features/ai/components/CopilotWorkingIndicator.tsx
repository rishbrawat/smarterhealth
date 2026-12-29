import { useEffect, useMemo, useState } from 'react';

interface CopilotWorkingIndicatorProps {
  streamMode?: string | null;
  compact?: boolean;
}

const DEFAULT_PHRASES = [
  'Thinking…',
  'Checking live records…',
  'Working on your response…',
  'Analyzing details…',
];

const STRUCTURED_PHRASES = [
  'Working on your request…',
  'Checking live records…',
  'Preparing structured results…',
  'Almost ready…',
];

const DETERMINISTIC_PHRASES = ['Preparing response…'];

export function CopilotWorkingIndicator({
  streamMode,
  compact = false,
}: CopilotWorkingIndicatorProps) {
  const phrases = useMemo(() => {
    if (streamMode === 'structured') return STRUCTURED_PHRASES;
    if (streamMode === 'deterministic') return DETERMINISTIC_PHRASES;
    return DEFAULT_PHRASES;
  }, [streamMode]);

  const [phraseIndex, setPhraseIndex] = useState(0);

  useEffect(() => {
    setPhraseIndex(0);
    if (phrases.length <= 1) return;
    const timer = window.setInterval(() => {
      setPhraseIndex((prev) => (prev + 1) % phrases.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [phrases]);

  const label = phrases[phraseIndex % phrases.length];

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 ${
        compact ? 'py-0.5 text-xs' : 'py-1 text-[13px]'
      }`}
    >
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span
          className="scopilot-working-dot w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
          style={{ animationDelay: '0ms' }}
        />
        <span
          className="scopilot-working-dot w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
          style={{ animationDelay: '180ms' }}
        />
        <span
          className="scopilot-working-dot w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
          style={{ animationDelay: '360ms' }}
        />
      </span>
      <span className="scopilot-shimmer-text font-medium tracking-[0.01em] transition-opacity duration-200">
        {label}
      </span>
    </div>
  );
}
