import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

export const IMPORT_STEPS = ['Upload', 'Validasi', 'Import'] as const;

/** Stepper dots. Quiet chrome, red marks done/active (current primary kept). */
export function ImportStepper({
  step,
  steps = IMPORT_STEPS as unknown as string[],
}: {
  step: 1 | 2 | 3;
  steps?: string[];
}) {
  return (
    <div className="flex items-center gap-2">
      {steps.map((label, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        const done = n < step;
        const active = n === step;
        return (
          <div key={label} className="flex items-center gap-2">
            {i > 0 && <div className={cn('h-px w-6', done || active ? 'bg-primary' : 'bg-gray-200 dark:bg-gray-700')} />}
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
                active ? 'bg-primary text-primary-foreground' : done ? 'bg-primary/10 text-primary' : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400',
              )}
            >
              <span
                className={cn(
                  'flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold',
                  active ? 'bg-primary-foreground text-primary' : done ? 'bg-primary text-primary-foreground' : 'bg-gray-300 dark:bg-gray-600 text-white',
                )}
              >
                {done ? '✓' : n}
              </span>
              {label}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ImportNotice({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'good' | 'warn' | 'bad';
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2 text-sm',
        tone === 'good' && 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950 text-green-800 dark:text-green-200',
        tone === 'warn' && 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-200',
        tone === 'bad' && 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200',
        tone === 'info' && 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 text-gray-700 dark:text-gray-300',
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface ImportErrorEntry {
  row: number | string;
  error: string;
  label?: string;
  sublabel?: string;
}

export function formatImportErrorRow(row: number | string): string {
  const cleaned = String(row ?? '').trim().replace(/^baris\s+/i, '');
  return cleaned || '—';
}

const IMPORT_FIELD_LABELS: Record<string, string> = {
  sellingPrice: 'Harga Jual',
  costPrice: 'Harga Modal',
  name: 'Nama',
  barcode: 'Barcode',
  categoryId: 'Kategori',
  unitId: 'Satuan',
  grade: 'Grade',
  gradeId: 'Grade',
  stocks: 'Stok',
  quantity: 'Jumlah Stok',
  memberPricing: 'Harga Tier',
  warrantyByTier: 'Masa Garansi',
  code: 'Kode',
  phone: 'No. HP',
};

export function parseImportBatchError<T extends { rowNumbers?: number[] }>(
  err: any,
  chunk: T[],
  options?: {
    fieldLabels?: Record<string, string>;
    getLabel?: (row: T) => string | undefined;
    getSublabel?: (row: T) => string | undefined;
  },
): ImportErrorEntry[] {
  const status = err?.response?.status;
  const message = Array.isArray(err?.response?.data?.message)
    ? err.response.data.message.join(', ')
    : err?.response?.data?.message;

  const rowNumbers = chunk.flatMap((r) => r.rowNumbers ?? []);
  const batchRange = rowNumbers.length === 0
    ? 'Batch'
    : Math.min(...rowNumbers) === Math.max(...rowNumbers)
      ? String(Math.min(...rowNumbers))
      : `${Math.min(...rowNumbers)}–${Math.max(...rowNumbers)}`;

  if (typeof message === 'string' && /\brows\.\d+\.[^\s:,]+\s*:\s*/.test(message)) {
    const re = /\brows\.(\d+)\.([^\s:,]+)\s*:\s*/g;
    const matches: Array<{ idx: number; fieldPath: string; start: number; index: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(message)) !== null) {
      matches.push({
        idx: Number(m[1]),
        fieldPath: m[2],
        start: m.index + m[0].length,
        index: m.index,
      });
    }
    const grouped = new Map<number, string[]>();
    matches.forEach((match, i) => {
      const next = matches[i + 1];
      let reason = message.slice(match.start, next ? next.index : message.length).trim();
      reason = reason.replace(/,\s*$/, '').trim();
      const leaf = match.fieldPath.split('.').pop() || match.fieldPath;
      const fieldLabel =
        options?.fieldLabels?.[match.fieldPath] ??
        options?.fieldLabels?.[leaf] ??
        IMPORT_FIELD_LABELS[match.fieldPath] ??
        IMPORT_FIELD_LABELS[leaf] ??
        match.fieldPath;
      const entry = grouped.get(match.idx) ?? [];
      entry.push(`${fieldLabel}: ${reason}`);
      grouped.set(match.idx, entry);
    });

    const errors: ImportErrorEntry[] = [];
    grouped.forEach((messages, idx) => {
      const sourceRow = chunk[idx];
      const displayRow = sourceRow?.rowNumbers?.length ? sourceRow.rowNumbers.join(', ') : idx + 1;
      const label = sourceRow ? options?.getLabel?.(sourceRow) : undefined;
      const sublabel = sourceRow ? options?.getSublabel?.(sourceRow) : undefined;
      errors.push({
        row: displayRow,
        label,
        sublabel,
        error: messages.join('; '),
      });
    });

    const failingRowCount = grouped.size;
    if (failingRowCount < chunk.length) {
      errors.push({
        row: batchRange,
        label: 'Batch ditolak',
        error: `${chunk.length - failingRowCount} baris lain dalam batch ini tidak diproses karena batch ditolak validasi server`,
      });
    }
    return errors;
  }

  let humanMessage: string;
  if (status === 502 || status === 504) {
    humanMessage = 'Server tidak merespons (timeout). Coba lagi beberapa saat.';
  } else if (!err?.response) {
    humanMessage = 'Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.';
  } else if (typeof message === 'string' && message.trim()) {
    humanMessage = message.trim();
  } else {
    humanMessage = 'Batch gagal diproses oleh server';
  }

  return [
    {
      row: batchRange,
      label: `Batch (${chunk.length} baris)`,
      error: humanMessage,
    },
  ];
}

export function ImportResultSummary({
  created,
  updated,
  skipped,
  failed,
  errors,
  itemHeader,
}: {
  created: number;
  updated?: number;
  skipped?: number;
  failed: number;
  errors: ImportErrorEntry[];
  itemHeader?: string;
}) {
  const succeeded = created + (updated ?? 0);
  const tone = failed === 0 ? 'good' : succeeded === 0 ? 'bad' : 'warn';
  const Icon = tone === 'good' ? CheckCircle2 : tone === 'warn' ? AlertTriangle : XCircle;
  const heading =
    tone === 'good'
      ? 'Import selesai'
      : tone === 'warn'
        ? 'Import selesai dengan error'
        : 'Import gagal';

  const counts = [
    `${created} dibuat`,
    ...(updated !== undefined ? [`${updated} diupdate`] : []),
    ...((skipped ?? 0) > 0 ? [`${skipped} dilewati`] : []),
    ...(failed > 0 ? [`${failed} gagal`] : []),
  ];

  const showItemColumn =
    Boolean(itemHeader) || errors.some((e) => Boolean(e.label || e.sublabel));

  return (
    <div className="space-y-3">
      <ImportNotice tone={tone}>
        <p className="flex items-center gap-2 font-semibold">
          <Icon className="w-5 h-5 shrink-0" />
          {heading} — {counts.join(', ')}
        </p>
      </ImportNotice>
      {errors.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-gray-600 dark:text-gray-400">
            Detail error ({errors.length})
          </p>
          <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-950 text-left text-xs text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-3 py-2">Baris</th>
                  {showItemColumn && <th className="px-3 py-2">{itemHeader || 'Item'}</th>}
                  <th className="px-3 py-2">Masalah</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {errors.map((e, i) => (
                  <tr key={i} className="bg-red-50 dark:bg-red-950">
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400">
                      {formatImportErrorRow(e.row)}
                    </td>
                    {showItemColumn && (
                      <td className="px-3 py-2">
                        {e.sublabel && (
                          <span className="block font-mono text-xs">{e.sublabel}</span>
                        )}
                        <span className="text-gray-900 dark:text-gray-100">
                          {e.label || '—'}
                        </span>
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <span className="flex items-start gap-1 text-xs text-red-700 dark:text-red-300">
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="break-words">{e.error}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

interface ImportDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  step: 1 | 2 | 3;
  steps?: string[];
  headerActions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'lg' | 'xl';
}

/**
 * Shared import dialog shell (IGDERP-279, mock v2d-red).
 * Fixed-size scrollable body, sticky header/footer via flex column.
 * Domain logic (preview tables, pickers, mutations) stays in the page;
 * this shell owns Dialog chrome, stepper, and layout only.
 * Labels stay exact: Import / Export / Batal / Simpan. State text lives
 * in ImportNotice above the table, never on the button.
 */
export function ImportDialog({
  open,
  onClose,
  title,
  step,
  steps,
  headerActions,
  children,
  footer,
  size = 'xl',
}: ImportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        className={cn(
          'flex flex-col',
          size === 'xl' ? 'h-[80vh] max-h-[80vh] w-[75vw] max-w-[75vw]' : 'max-h-[80vh]',
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            {title}
          </DialogTitle>
        </DialogHeader>
        <ImportStepper step={step} steps={steps} />
        {headerActions}
        <div className="flex-1 space-y-4 overflow-y-auto pr-1">{children}</div>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

interface ImportDropzoneProps {
  file: File | null;
  onFile: (f: File | null) => void;
  hint?: string;
}

/** Shared xlsx dropzone. Rejects non-xlsx with a toast. */
export function ImportDropzone({ file, onFile, hint }: ImportDropzoneProps) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (f: File | null) => {
    if (!f) return;
    if (!/\.xlsx?$/i.test(f.name)) {
      toast.error('File harus .xlsx');
      return;
    }
    onFile(f);
  };

  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        pick(e.dataTransfer.files?.[0] || null);
      }}
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors',
        dragOver ? 'border-primary bg-primary/5' : 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-950 hover:border-primary/60',
      )}
    >
      <Upload className="mb-2 h-8 w-8 text-gray-400 dark:text-gray-500" />
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{file ? file.name : (hint ?? 'Seret file .xlsx ke sini atau klik untuk pilih')}</p>
      {file && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{(file.size / 1024).toFixed(2)} KB</p>}
      <input ref={inputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => pick(e.target.files?.[0] || null)} />
    </div>
  );
}

interface ImportFooterProps {
  onCancel: () => void;
  onPrimary: () => void;
  primaryLabel?: string;
  primaryDisabled?: boolean;
  primaryBusy?: boolean;
  cancelLabel?: string;
}

/** Shared footer: Batal (ghost) + primary action with exact label kept. */
export function ImportFooter({
  onCancel,
  onPrimary,
  primaryLabel = 'Import',
  primaryDisabled,
  primaryBusy,
  cancelLabel = 'Batal',
}: ImportFooterProps) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button type="button" onClick={onPrimary} disabled={primaryDisabled || primaryBusy}>
        {primaryLabel}
      </Button>
    </div>
  );
}

/** Shared chunked-import progress bar (dev2-346). FE sends previewed rows
 * in sequential batches; this renders done/total + % so long confirms
 * don't look frozen. Pure presentational — page owns the loop. */
export function ImportProgress({
  done,
  total,
  label,
}: {
  done: number;
  total: number;
  label?: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="rounded-lg border border-primary-300 dark:border-primary-700 bg-primary-50/50 dark:bg-primary-950/50 px-3 py-2">
      <div className="flex items-center justify-between text-xs font-medium text-gray-700 dark:text-gray-300">
        <span>{label ?? `Mengimpor ${done}/${total}…`}</span>
        <span className="tabular-nums">{pct}%</span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
      >
        <div
          className="h-2 rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
