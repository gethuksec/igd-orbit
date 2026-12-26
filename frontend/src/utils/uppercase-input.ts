import type { ChangeEvent, ChangeEventHandler } from 'react';

export interface UppercaseInputProps {
  type?: string;
  inputMode?: string;
  readOnly?: boolean;
  disabled?: boolean;
  'data-caps'?: string;
}

/**
 * CAPSLOCK rule for text inputs/textareas. Plain text defaults to forced
 * uppercase; explicitly disabled types/modes and read-only/disabled fields
 * are left alone.
 */
export function shouldForceUppercase(props: UppercaseInputProps): boolean {
  if (props['data-caps'] === 'off') return false;
  if (props.readOnly || props.disabled) return false;
  if (props.inputMode === 'numeric' || props.inputMode === 'decimal') return false;
  if (props.type && props.type !== 'text') return false;
  return true;
}

/**
 * Uppercase the current input value while preserving the caret/selection.
 * Uppercasing can change string length (e.g. "ß" -> "SS"), so the caret is
 * mapped through the length of the uppercased prefix.
 */
export function handleUppercaseChange<T extends HTMLInputElement | HTMLTextAreaElement>(
  e: ChangeEvent<T>,
  onChange?: ChangeEventHandler<T>,
): void {
  const target = e.target;
  const raw = target.value;
  const upper = raw.toUpperCase();
  const start = target.selectionStart;
  const end = target.selectionEnd;

  if (upper !== raw) {
    target.value = upper;
  }

  if (start !== null && end !== null) {
    const nextStart = Math.min(upper.length, raw.slice(0, start).toUpperCase().length);
    const nextEnd = Math.min(upper.length, raw.slice(0, end).toUpperCase().length);
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => {
        if (typeof target.setSelectionRange === 'function') {
          target.setSelectionRange(nextStart, nextEnd);
        }
      });
    } else {
      target.setSelectionRange(nextStart, nextEnd);
    }
  }

  onChange?.(e);
}

/**
 * Human-readable wilayah label used by customer dropdowns/legacy rows.
 * Examples: "Patrang (Kabupaten Jember - Jawa Timur)", "Patrang (Kabupaten Jember)", "Patrang".
 */
export function formatWilayahLabel(
  subdistrict?: string | null,
  city?: string | null,
  province?: string | null,
): string {
  const district = (subdistrict ?? '').trim();
  const cityName = (city ?? '').trim();
  const provinceName = (province ?? '').trim();
  if (!district) return '';
  if (cityName && provinceName) return `${district} (${cityName} - ${provinceName})`;
  if (cityName) return `${district} (${cityName})`;
  return district;
}
