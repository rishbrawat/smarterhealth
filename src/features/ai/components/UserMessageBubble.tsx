import { useState } from 'react';
import { Check, Copy, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import type { CopilotMessage } from '../types';

interface UserMessageBubbleProps {
  message: CopilotMessage;
  compact?: boolean;
}

export function UserMessageBubble({ message, compact = false }: UserMessageBubbleProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      toast.success('Prompt copied.');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error('Unable to copy prompt.');
    }
  }

  return (
    <div className="group flex flex-col gap-1 items-end">
      <div
        className={`${
          compact
            ? 'max-w-[82%] px-3.5 py-2 text-[13px]'
            : 'max-w-[78%] px-4 py-2.5 text-[13.5px]'
        } rounded-2xl rounded-br-sm leading-relaxed whitespace-pre-wrap bg-[var(--accent)] text-white shadow-xs`}
      >
        {message.attachmentName && (
          <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-white/15 text-[10px] font-mono">
            <Paperclip className="w-3 h-3" />
            <span>{message.attachmentName}</span>
          </div>
        )}
        <div>{message.content}</div>
      </div>
      <div className="flex items-center gap-1.5 px-1 text-[10px] text-[var(--ink-muted)]">
        <button
          type="button"
          onClick={() => void handleCopy()}
          title="Copy prompt"
          aria-label="Copy prompt"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-all"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-500" />
              <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
        <span>{message.timestamp}</span>
      </div>
    </div>
  );
}
