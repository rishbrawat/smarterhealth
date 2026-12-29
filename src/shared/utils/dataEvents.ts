import { useEffect, useRef } from 'react';

export type DataDomain = 'patients' | 'preauths' | 'hrms' | 'users' | 'dashboard';

const EVENT_NAME = 'smarterhealth:data-changed';
const CHANNEL_NAME = 'smarterhealth-data-sync';

function getDomainsForActionType(actionType: string): DataDomain[] {
  const lower = actionType.toLowerCase();
  if (lower.startsWith('patient.')) return ['patients', 'dashboard'];
  if (lower.startsWith('preauth.')) return ['preauths', 'dashboard'];
  if (lower.startsWith('hrms.')) return ['hrms', 'dashboard'];
  if (lower.startsWith('admin.user.')) return ['users', 'dashboard'];
  return [];
}

let sharedChannel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

/** Notify mounted views (and other browser tabs) that backend data changed. */
export function emitDataChanged(domains: DataDomain[]): void {
  if (typeof window === 'undefined' || domains.length === 0) return;
  const unique = Array.from(new Set(domains));
  window.dispatchEvent(new CustomEvent<{ domains: DataDomain[] }>(EVENT_NAME, { detail: { domains: unique } }));
  try {
    getChannel()?.postMessage({ domains: unique });
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
}

/** Convenience helper to broadcast affected domains after Scopilot executes one or more action types. */
export function emitDataChangedForActions(actionTypes: string[]): void {
  const domains: DataDomain[] = [];
  for (const type of actionTypes) {
    domains.push(...getDomainsForActionType(type));
  }
  emitDataChanged(domains);
}

/** Subscribe a mounted page or drawer to live refreshes when matching data domains change. */
export function useDataChanged(domains: DataDomain[], onRefresh: () => void): void {
  const callbackRef = useRef(onRefresh);
  callbackRef.current = onRefresh;
  const key = domains.slice().sort().join(',');

  useEffect(() => {
    const wanted = new Set(key.split(',').filter(Boolean));
    if (wanted.size === 0) return undefined;

    function maybeTrigger(incoming: unknown) {
      if (!Array.isArray(incoming)) return;
      if (incoming.some((d) => typeof d === 'string' && wanted.has(d))) {
        callbackRef.current();
      }
    }

    const handleWindowEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ domains?: DataDomain[] }>).detail;
      maybeTrigger(detail?.domains);
    };

    const channel = getChannel();
    const handleBroadcast = (event: MessageEvent) => {
      maybeTrigger(event.data?.domains);
    };

    window.addEventListener(EVENT_NAME, handleWindowEvent);
    channel?.addEventListener('message', handleBroadcast);

    return () => {
      window.removeEventListener(EVENT_NAME, handleWindowEvent);
      channel?.removeEventListener('message', handleBroadcast);
    };
  }, [key]);
}
