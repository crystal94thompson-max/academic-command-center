import { useCallback, useEffect, useRef, useState } from 'react';
import { clearDraft, loadDraft, saveDraft } from '../db/drafts';

/**
 * Form state that saves itself as you type. Leave the page halfway through and
 * your entries are waiting when you come back.
 */
export function useDraft<T extends object>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [restored, setRestored] = useState(false);
  const loaded = useRef(false);
  const initialRef = useRef(initial);

  useEffect(() => {
    let alive = true;
    loaded.current = false;
    loadDraft<T>(key).then((d) => {
      if (!alive) return;
      if (d) {
        setValue({ ...initialRef.current, ...d });
        setRestored(true);
      }
      loaded.current = true;
    });
    return () => {
      alive = false;
    };
  }, [key]);

  useEffect(() => {
    if (!loaded.current) return;
    const isEmpty = JSON.stringify(value) === JSON.stringify(initialRef.current);
    const t = window.setTimeout(() => (isEmpty ? clearDraft(key) : saveDraft(key, value)), 300);
    return () => window.clearTimeout(t);
  }, [key, value]);

  const reset = useCallback(async () => {
    setValue(initialRef.current);
    setRestored(false);
    await clearDraft(key);
  }, [key]);

  return { value, setValue, restored, reset };
}
