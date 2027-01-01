import { useCallback, useEffect, useRef, useState } from 'react';

export const SEARCH_DEBOUNCE_MS = 500;

export function useDebouncedValue<T>(
  value: T,
  delayMs: number = SEARCH_DEBOUNCE_MS,
  immediateWhen?: (value: T) => boolean,
): [T, () => void] {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latestValueRef = useRef(value);
  const immediateWhenRef = useRef(immediateWhen);

  useEffect(() => {
    latestValueRef.current = value;
    immediateWhenRef.current = immediateWhen;
  });

  useEffect(() => {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
    }
    if (immediateWhenRef.current?.(value)) {
      setDebouncedValue(value);
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = undefined;
      setDebouncedValue(value);
    }, delayMs);
    return () => {
      if (timerRef.current !== undefined) {
        clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
    };
  }, [value, delayMs]);

  const flush = useCallback(() => {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    setDebouncedValue(latestValueRef.current);
  }, []);

  return [debouncedValue, flush];
}
