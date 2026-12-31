import { useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from 'date-fns';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type DateRangePreset = 'today' | '7d' | 'thisMonth' | 'lastMonth' | 'all';

export interface DateRangeInputProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  placeholder?: string;
  className?: string;
}

const SHORT_MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
const WEEKDAYS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const PRESETS: { preset: DateRangePreset; label: string }[] = [
  { preset: 'today', label: 'Hari Ini' },
  { preset: '7d', label: '7 Hari' },
  { preset: 'thisMonth', label: 'Bulan Ini' },
  { preset: 'lastMonth', label: 'Bulan Lalu' },
  { preset: 'all', label: 'Semua' },
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function parseIsoDate(value: string): Date | null {
  if (!value || !ISO_DATE_RE.test(value)) return null;
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(year, month - 1, day);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function toIsoDate(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatShortDateId(value: string): string {
  const date = parseIsoDate(value);
  if (!date) return value;
  const month = SHORT_MONTHS_ID[date.getMonth()];
  return `${pad2(date.getDate())} ${month} ${date.getFullYear()}`;
}

export function formatDateRangeLabel(from: string, to: string): string {
  if (from && to) {
    return from === to ? formatShortDateId(from) : `${formatShortDateId(from)} – ${formatShortDateId(to)}`;
  }
  if (from) return `Dari ${formatShortDateId(from)}`;
  if (to) return `Sampai ${formatShortDateId(to)}`;
  return '';
}

export function getPresetRange(preset: DateRangePreset, now: Date = new Date()): { from: string; to: string } {
  const today = startOfDay(now);
  switch (preset) {
    case 'today':
      return { from: toIsoDate(today), to: toIsoDate(today) };
    case '7d':
      return { from: toIsoDate(subDays(today, 6)), to: toIsoDate(today) };
    case 'thisMonth':
      return { from: toIsoDate(startOfMonth(today)), to: toIsoDate(today) };
    case 'lastMonth': {
      const lastMonth = subMonths(today, 1);
      return {
        from: toIsoDate(startOfMonth(lastMonth)),
        to: toIsoDate(endOfMonth(lastMonth)),
      };
    }
    case 'all':
    default:
      return { from: '', to: '' };
  }
}

export function resolveRangeClick(
  currentFrom: string,
  _currentTo: string,
  clicked: string,
  pickingEnd: boolean,
): { from: string; to: string; pickingEnd: boolean } {
  if (!pickingEnd) {
    return { from: clicked, to: '', pickingEnd: true };
  }
  const [start, end] = clicked < currentFrom ? [clicked, currentFrom] : [currentFrom, clicked];
  return { from: start, to: end, pickingEnd: false };
}

export function DateRangeInput({
  from,
  to,
  onChange,
  placeholder = 'Pilih periode',
  className,
}: DateRangeInputProps) {
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const parsed = parseIsoDate(from);
    return parsed ? startOfMonth(parsed) : startOfMonth(new Date());
  });
  const [pickingEnd, setPickingEnd] = useState(false);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const todayKey = toIsoDate(new Date());
  const label = formatDateRangeLabel(from, to);
  const hasValue = Boolean(from || to);

  const activePreset = useMemo(() => {
    return PRESETS.find(({ preset }) => {
      const range = getPresetRange(preset);
      return range.from === from && range.to === to;
    })?.preset;
  }, [from, to]);

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(viewMonth), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(viewMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [viewMonth]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setPickingEnd(false);
      setHoverDate(null);
      const parsedFrom = parseIsoDate(from);
      const parsedTo = parseIsoDate(to);
      if (parsedFrom || parsedTo) {
        setViewMonth(startOfMonth(parsedFrom ?? parsedTo!));
      } else {
        setViewMonth(startOfMonth(new Date()));
      }
    } else {
      setPickingEnd(false);
      setHoverDate(null);
    }
  };

  const handleClear = (event: React.MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
    setPickingEnd(false);
    setHoverDate(null);
    onChange('', '');
  };

  const handlePresetClick = (preset: DateRangePreset) => {
    const range = getPresetRange(preset);
    const parsedFrom = parseIsoDate(range.from);
    setViewMonth(startOfMonth(parsedFrom ?? new Date()));
    setPickingEnd(false);
    setHoverDate(null);
    onChange(range.from, range.to);
    setOpen(false);
  };

  const handleDayClick = (clicked: string) => {
    const result = resolveRangeClick(from, to, clicked, pickingEnd);
    onChange(result.from, result.to);
    setPickingEnd(result.pickingEnd);
    setHoverDate(null);
    if (!result.pickingEnd) {
      setOpen(false);
    }
  };

  let rangeStart = from;
  let rangeEnd = to;
  if (pickingEnd) {
    rangeEnd = '';
    if (hoverDate) {
      const preview = resolveRangeClick(from, '', hoverDate, true);
      rangeStart = preview.from;
      rangeEnd = preview.to;
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-md border border-input bg-background px-3 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
        >
          <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className={cn('min-w-0 flex-1 truncate text-left', !label && 'text-muted-foreground')}>
            {label || placeholder}
          </span>
          {hasValue && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Hapus periode"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={handleClear}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  setPickingEnd(false);
                  setHoverDate(null);
                  onChange('', '');
                }
              }}
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-3">
        <div className="flex flex-wrap gap-1">
          {PRESETS.map(({ preset, label: presetLabel }) => {
            const isActive = activePreset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handlePresetClick(preset)}
                className={cn(
                  'rounded-full border px-2 py-1 text-xs font-medium transition-colors',
                  isActive
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground',
                )}
              >
                {presetLabel}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            onClick={() => setViewMonth((prev) => startOfMonth(subMonths(prev, 1)))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="text-sm font-medium">
            {MONTHS_ID[viewMonth.getMonth()]} {viewMonth.getFullYear()}
          </div>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            onClick={() => setViewMonth((prev) => startOfMonth(addMonths(prev, 1)))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2 grid grid-cols-7 gap-y-1">
          {WEEKDAYS_ID.map((weekday) => (
            <div key={weekday} className="py-1 text-center text-[11px] font-medium text-muted-foreground">
              {weekday}
            </div>
          ))}
          {days.map((day) => {
            const key = toIsoDate(day);
            const outsideMonth = day.getMonth() !== viewMonth.getMonth();
            const isStart = Boolean(rangeStart) && key === rangeStart;
            const isEnd = Boolean(rangeEnd) && key === rangeEnd;
            const isEndpoint = isStart || isEnd;
            const isInRange = Boolean(rangeStart && rangeEnd) && key > rangeStart && key < rangeEnd;
            const isToday = key === todayKey;

            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDayClick(key)}
                onMouseEnter={() => setHoverDate(key)}
                onMouseLeave={() => setHoverDate(null)}
                className={cn(
                  'inline-flex h-8 w-full items-center justify-center text-sm transition-colors',
                  outsideMonth && 'text-muted-foreground/40',
                  !isEndpoint && !isInRange && 'hover:bg-accent hover:text-accent-foreground',
                  isInRange && 'bg-primary/10 text-primary dark:bg-primary/20',
                  isEndpoint && 'rounded-md bg-primary font-medium text-primary-foreground',
                  isToday && !isEndpoint && !isInRange && 'ring-1 ring-primary/50',
                )}
              >
                {day.getDate()}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between border-t pt-3">
          <span className="text-xs text-muted-foreground">
            {pickingEnd ? 'Pilih tanggal akhir' : 'Pilih tanggal mulai & akhir'}
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex h-7 items-center justify-center rounded-md border border-input bg-background px-2.5 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            Tutup
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
