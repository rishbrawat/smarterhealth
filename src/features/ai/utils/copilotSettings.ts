import { useCallback, useEffect, useState } from 'react';
import type { CopilotSettings } from '../types';

const STORAGE_KEY = 'smarterhealth.scopilot.settings.v1';
const SETTINGS_SYNC_EVENT = 'smarterhealth:scopilot-settings-changed';

export const DEFAULT_COPILOT_SETTINGS: CopilotSettings = {
  writeAccessEnabled: true,
  memoryEnabled: true,
  ragContextEnabled: true,
  streamingEnabled: true,
  autoFollowUps: true,
  historyTurns: 8,
  responseStyle: 'balanced',
};

const VALID_STYLES = new Set<CopilotSettings['responseStyle']>([
  'concise',
  'balanced',
  'detailed',
]);

const VALID_HISTORY_TURNS = new Set<number>([4, 8, 16, 24]);

function normalizeSettings(raw: unknown): CopilotSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_COPILOT_SETTINGS };
  }
  const obj = raw as Partial<Record<keyof CopilotSettings, unknown>>;

  const historyTurns =
    typeof obj.historyTurns === 'number' && Number.isFinite(obj.historyTurns)
      ? VALID_HISTORY_TURNS.has(obj.historyTurns)
        ? obj.historyTurns
        : Math.max(2, Math.min(40, Math.round(obj.historyTurns)))
      : DEFAULT_COPILOT_SETTINGS.historyTurns;

  const responseStyle =
    typeof obj.responseStyle === 'string' &&
    VALID_STYLES.has(obj.responseStyle as CopilotSettings['responseStyle'])
      ? (obj.responseStyle as CopilotSettings['responseStyle'])
      : DEFAULT_COPILOT_SETTINGS.responseStyle;

  return {
    writeAccessEnabled:
      typeof obj.writeAccessEnabled === 'boolean'
        ? obj.writeAccessEnabled
        : DEFAULT_COPILOT_SETTINGS.writeAccessEnabled,
    memoryEnabled:
      typeof obj.memoryEnabled === 'boolean'
        ? obj.memoryEnabled
        : DEFAULT_COPILOT_SETTINGS.memoryEnabled,
    ragContextEnabled:
      typeof obj.ragContextEnabled === 'boolean'
        ? obj.ragContextEnabled
        : DEFAULT_COPILOT_SETTINGS.ragContextEnabled,
    streamingEnabled:
      typeof obj.streamingEnabled === 'boolean'
        ? obj.streamingEnabled
        : DEFAULT_COPILOT_SETTINGS.streamingEnabled,
    autoFollowUps:
      typeof obj.autoFollowUps === 'boolean'
        ? obj.autoFollowUps
        : DEFAULT_COPILOT_SETTINGS.autoFollowUps,
    historyTurns,
    responseStyle,
  };
}

export function loadCopilotSettings(): CopilotSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_COPILOT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COPILOT_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    return normalizeSettings(parsed);
  } catch {
    return { ...DEFAULT_COPILOT_SETTINGS };
  }
}

export function saveCopilotSettings(settings: CopilotSettings): void {
  const normalized = normalizeSettings(settings);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(
      new CustomEvent<CopilotSettings>(SETTINGS_SYNC_EVENT, { detail: normalized })
    );
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function useCopilotSettings() {
  const [settings, setSettings] = useState<CopilotSettings>(() => loadCopilotSettings());

  useEffect(() => {
    function handleLocalSync(event: Event) {
      const custom = event as CustomEvent<CopilotSettings>;
      if (custom.detail) {
        setSettings(normalizeSettings(custom.detail));
      } else {
        setSettings(loadCopilotSettings());
      }
    }

    function handleStorage(event: StorageEvent) {
      if (event.key === STORAGE_KEY) {
        setSettings(loadCopilotSettings());
      }
    }

    window.addEventListener(SETTINGS_SYNC_EVENT, handleLocalSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SETTINGS_SYNC_EVENT, handleLocalSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<CopilotSettings>) => {
    setSettings((prev) => {
      const next = normalizeSettings({ ...prev, ...patch });
      saveCopilotSettings(next);
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    const next = { ...DEFAULT_COPILOT_SETTINGS };
    saveCopilotSettings(next);
    setSettings(next);
  }, []);

  return { settings, updateSettings, resetSettings };
}
