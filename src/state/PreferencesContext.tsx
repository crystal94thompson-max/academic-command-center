import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { db } from '../db/database';
import { normalizePreferences, updatePreferences } from '../db/preferences';
import type { UserPreferences } from '../db/schema';

type Patch = Partial<Omit<UserPreferences, 'id'>>;
interface Ctx {
  prefs: UserPreferences;
  ready: boolean;
  update: (patch: Patch) => Promise<void>;
}

const PreferencesContext = createContext<Ctx | null>(null);

const merge = (a: Patch | null, b: Patch): Patch => ({
  ...(a ?? {}),
  ...b,
  ...(a?.reminders || b.reminders ? { reminders: { ...(a?.reminders ?? {}), ...(b.reminders ?? {}) } as UserPreferences['reminders'] } : {}),
  ...(a?.collapsed || b.collapsed ? { collapsed: { ...(a?.collapsed ?? {}), ...(b.collapsed ?? {}) } } : {}),
  ...(a?.learning || b.learning ? { learning: { ...(a?.learning ?? {}), ...(b.learning ?? {}) } as UserPreferences['learning'] } : {}),
});

/**
 * Loads preferences live from the database and mirrors them onto <html> for
 * CSS. Changes show instantly (optimistically) and are saved in the background.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const stored = useLiveQuery(() => db.preferences.get('user').then((p) => p ?? null), []);
  const [pending, setPending] = useState<Patch | null>(null);
  const inFlight = useRef(0);
  const ready = stored !== undefined;

  const base = normalizePreferences(stored ?? undefined);
  const prefs = pending
    ? normalizePreferences({ ...merge(base, pending), id: 'user' } as UserPreferences)
    : base;

  // Once every write has landed and the database reflects it, drop the optimistic layer.
  useEffect(() => {
    if (inFlight.current === 0) setPending(null);
  }, [stored]);

  const update = useCallback(async (patch: Patch) => {
    setPending((p) => merge(p, patch));
    inFlight.current++;
    try {
      await updatePreferences(patch);
    } finally {
      inFlight.current--;
    }
  }, []);

  useEffect(() => {
    const el = document.documentElement;
    el.dataset.mode = prefs.interfaceMode;
    el.dataset.textSize = prefs.textSize;
    el.dataset.font = prefs.bodyFont;
    el.dataset.motion = prefs.reduceMotion === 'always' ? 'reduce' : 'system';
    el.dataset.contrast = prefs.highContrast ? 'high' : 'normal';
    el.dataset.spacing = prefs.comfortableSpacing ? 'comfortable' : 'normal';
    el.dataset.focus = prefs.focusMode ? 'on' : 'off';
  }, [prefs.interfaceMode, prefs.textSize, prefs.bodyFont, prefs.reduceMotion, prefs.highContrast, prefs.comfortableSpacing, prefs.focusMode]);

  return <PreferencesContext.Provider value={{ prefs, ready, update }}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider');
  return ctx;
}
