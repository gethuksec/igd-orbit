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

export type WilayahPartKind = 'province' | 'city' | 'district';

const WILAYAH_PREFIX: Record<WilayahPartKind, RegExp> = {
  province: /^(?:provinsi|prov\.?)\s+/i,
  city: /^(?:kabupaten|kab\.?)\s+/i,
  district: /^(?:kecamatan|kec\.?)\s+/i,
};

/**
 * Uppercase a wilayah part and strip its administrative prefix (without
 * touching "Kota", which is part of the regency name).
 */
export function normalizeWilayahPart(raw?: string | null, kind: WilayahPartKind = 'district'): string {
  const collapsed = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  return collapsed.replace(WILAYAH_PREFIX[kind], '').trim().toUpperCase();
}

/**
 * Human-readable wilayah label used by customer dropdowns/legacy rows.
 * Examples: "PATRANG (JEMBER - JAWA TIMUR)", "PATRANG (KOTA SURABAYA - JAWA TIMUR)", "PATRANG (JEMBER)", "PATRANG".
 */
export function formatWilayahLabel(
  subdistrict?: string | null,
  city?: string | null,
  province?: string | null,
): string {
  const district = normalizeWilayahPart(subdistrict, 'district');
  const cityName = normalizeWilayahPart(city, 'city');
  const provinceName = normalizeWilayahPart(province, 'province');
  if (!district) return '';
  if (cityName && provinceName) return `${district} (${cityName} - ${provinceName})`;
  if (cityName) return `${district} (${cityName})`;
  return district;
}
