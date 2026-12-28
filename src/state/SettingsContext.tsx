import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppSettings } from '@/types/domain';
import { DEFAULT_SETTINGS } from '@/types/domain';
import { getStoredSettings, putStoredSettings } from '@/storage/db';

type SettingsContextValue = {
  settings: AppSettings; loaded: boolean; loadedError: string | null;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  replaceSettings: (next: AppSettings) => void;
};
const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [loadedError, setLoadedError] = useState<string | null>(null);
  const [systemLight, setSystemLight] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches);
  const [systemReduced, setSystemReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    let alive = true;
    getStoredSettings().then((stored) => { if (alive) { setSettings(stored); setLoaded(true); } }).catch((error) => { if (alive) { setLoadedError(error instanceof Error ? error.message : '读取设置失败'); setLoaded(true); } });
    const light = window.matchMedia('(prefers-color-scheme: light)'); const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onLight = () => setSystemLight(light.matches); const onMotion = () => setSystemReduced(motion.matches);
    light.addEventListener('change', onLight); motion.addEventListener('change', onMotion);
    return () => { alive = false; light.removeEventListener('change', onLight); motion.removeEventListener('change', onMotion); };
  }, []);
  useEffect(() => {
    const resolved = settings.theme === 'system' ? (systemLight ? 'light' : 'dark') : settings.theme;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.reduceMotion = String(settings.reduceMotion || systemReduced);
  }, [settings.theme, settings.reduceMotion, systemLight, systemReduced]);
  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch };
      putStoredSettings(next).catch(() => { /* surfaced by settings page storage estimate; local UI still works */ });
      return next;
    });
  }, []);
  const replaceSettings = useCallback((next: AppSettings) => setSettings({ ...DEFAULT_SETTINGS, ...next }), []);
  const value = useMemo(() => ({ settings, loaded, loadedError, updateSettings, replaceSettings }), [settings, loaded, loadedError, updateSettings, replaceSettings]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside SettingsProvider');
  return value;
}
