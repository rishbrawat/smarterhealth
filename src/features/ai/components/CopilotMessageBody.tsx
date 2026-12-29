import { useEffect, useRef, useState } from 'react';
import { CopilotWorkingIndicator } from './CopilotWorkingIndicator';
import { MarkdownRenderer } from './renderers/MarkdownRenderer';

interface CopilotMessageBodyProps {
  text: string;
  animate?: boolean;
  isStreaming?: boolean;
  streamMode?: string | null;
  compact?: boolean;
  onTypingProgress?: () => void;
  onTypingComplete?: () => void;
}

export function CopilotMessageBody({
  text,
  animate = false,
  isStreaming = false,
  streamMode = null,
  compact = false,
  onTypingProgress,
  onTypingComplete,
}: CopilotMessageBodyProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const shouldAnimate = !isStreaming && animate && !prefersReducedMotion && text.length > 0;
  const [visibleLength, setVisibleLength] = useState<number>(
    isStreaming ? text.length : shouldAnimate ? 0 : text.length
  );
  const completedRef = useRef(false);
  const progressRef = useRef(onTypingProgress);
  const completeRef = useRef(onTypingComplete);

  progressRef.current = onTypingProgress;
  completeRef.current = onTypingComplete;

  useEffect(() => {
    if (isStreaming) {
      completedRef.current = false;
      setVisibleLength(text.length);
      progressRef.current?.();
      return;
    }

    if (!shouldAnimate) {
      setVisibleLength(text.length);
      if (!completedRef.current) {
        completedRef.current = true;
        completeRef.current?.();
      }
      return;
    }

    completedRef.current = false;
    setVisibleLength(0);

    // Scale step size so short replies feel typed and long replies finish in ~1.8s
    const total = text.length;
    const targetTicks = Math.min(95, Math.max(24, Math.ceil(total / 6)));
    const charsPerTick = Math.max(2, Math.ceil(total / targetTicks));
    let cursor = 0;

    const timer = window.setInterval(() => {
      cursor += charsPerTick;
      // Snap forward to the end of the current word for smoother reading
      while (cursor < total && !/\s/.test(text[cursor]) && cursor - charsPerTick < total - 1) {
        cursor++;
        if (cursor % (charsPerTick + 6) === 0) break;
      }

      if (cursor >= total) {
        window.clearInterval(timer);
        setVisibleLength(total);
        if (!completedRef.current) {
          completedRef.current = true;
          completeRef.current?.();
        }
      } else {
        setVisibleLength(cursor);
        progressRef.current?.();
      }
    }, 20);

    return () => window.clearInterval(timer);
  }, [text, shouldAnimate, isStreaming]);

  const isTyping = isStreaming || (shouldAnimate && visibleLength < text.length);
  const displayed = isStreaming
    ? text
    : shouldAnimate && visibleLength < text.length
      ? text.slice(0, visibleLength)
      : text;

  if (isStreaming && displayed.trim().length === 0) {
    return <CopilotWorkingIndicator streamMode={streamMode} compact={compact} />;
  }

  return (
    <div className="relative">
      <MarkdownRenderer markdown={displayed} compact={compact} />
      {isTyping && (
        <span
          aria-hidden="true"
          className="inline-block w-[6px] h-[14px] ml-0.5 align-middle rounded-[1px] bg-[var(--accent)] animate-pulse"
        />
      )}
    </div>
  );
}
