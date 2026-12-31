import { describe, it, expect } from 'vitest';
import {
  parseIsoDate,
  toIsoDate,
  formatShortDateId,
  formatDateRangeLabel,
  getPresetRange,
  resolveRangeClick,
} from './DateRangeInput';

describe('parseIsoDate', () => {
  it('parses a valid YYYY-MM-DD date into a local Date', () => {
    const date = parseIsoDate('2026-12-01');
    expect(date).not.toBeNull();
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(11);
    expect(date?.getDate()).toBe(1);
  });

  it('returns null for invalid or empty values', () => {
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('')).toBeNull();
    expect(parseIsoDate('not-a-date')).toBeNull();
  });

  it('round-trips with toIsoDate', () => {
    expect(toIsoDate(new Date(2026, 11, 1))).toBe('2026-12-01');
    expect(toIsoDate(new Date(2026, 7, 17))).toBe('2026-08-17');
    const iso = '2026-12-15';
    const parsed = parseIsoDate(iso);
    expect(parsed).not.toBeNull();
    expect(toIsoDate(parsed as Date)).toBe(iso);
  });
});

describe('formatShortDateId', () => {
  it('formats dates using Indonesian short month names', () => {
    expect(formatShortDateId('2026-12-01')).toBe('01 Des 2026');
    expect(formatShortDateId('2026-08-17')).toBe('17 Agu 2026');
  });
});

describe('formatDateRangeLabel', () => {
  it('formats both dates with an en dash', () => {
    expect(formatDateRangeLabel('2026-12-01', '2026-12-31')).toBe('01 Des 2026 – 31 Des 2026');
  });

  it('formats the same date once', () => {
    expect(formatDateRangeLabel('2026-12-15', '2026-12-15')).toBe('15 Des 2026');
  });

  it('formats from-only with Dari prefix', () => {
    expect(formatDateRangeLabel('2026-12-01', '')).toBe('Dari 01 Des 2026');
  });

  it('formats to-only with Sampai prefix', () => {
    expect(formatDateRangeLabel('', '2026-12-31')).toBe('Sampai 31 Des 2026');
  });

  it('returns an empty string when both are empty', () => {
    expect(formatDateRangeLabel('', '')).toBe('');
  });
});

describe('getPresetRange', () => {
  const now = new Date(2026, 11, 15);

  it('today returns the current day', () => {
    expect(getPresetRange('today', now)).toEqual({
      from: '2026-12-15',
      to: '2026-12-15',
    });
  });

  it('7d returns the last seven days inclusive', () => {
    expect(getPresetRange('7d', now)).toEqual({
      from: '2026-12-09',
      to: '2026-12-15',
    });
  });

  it('thisMonth returns the first of the month through today', () => {
    expect(getPresetRange('thisMonth', now)).toEqual({
      from: '2026-12-01',
      to: '2026-12-15',
    });
  });

  it('lastMonth returns the full previous month', () => {
    expect(getPresetRange('lastMonth', now)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('all returns an empty range', () => {
    expect(getPresetRange('all', now)).toEqual({
      from: '',
      to: '',
    });
  });
});

describe('resolveRangeClick', () => {
  it('starts picking end on the first click', () => {
    expect(resolveRangeClick('', '', '2026-12-10', false)).toEqual({
      from: '2026-12-10',
      to: '',
      pickingEnd: true,
    });
  });

  it('orders forward clicks chronologically and finishes picking', () => {
    expect(resolveRangeClick('2026-12-10', '', '2026-12-15', true)).toEqual({
      from: '2026-12-10',
      to: '2026-12-15',
      pickingEnd: false,
    });
  });

  it('swaps clicks before the start into chronological order', () => {
    expect(resolveRangeClick('2026-12-15', '', '2026-12-10', true)).toEqual({
      from: '2026-12-10',
      to: '2026-12-15',
      pickingEnd: false,
    });
  });

  it('sets a single-day range when clicking the same date twice', () => {
    expect(resolveRangeClick('2026-12-15', '', '2026-12-15', true)).toEqual({
      from: '2026-12-15',
      to: '2026-12-15',
      pickingEnd: false,
    });
  });
});
