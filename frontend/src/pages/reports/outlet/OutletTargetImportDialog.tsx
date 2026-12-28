import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  ImportDialog,
  ImportDropzone,
  ImportFooter,
  ImportNotice,
} from '@/components/shared/ImportDialog';
import { saveBlob } from '@/components/shared/file';
import {
  outletTargetsService,
  type ImportPreviewResponse,
  type ImportPreviewRow,
  type UpsertOutletTargetItem,
} from '@/services/outlet-targets.service';
import { formatCurrency, formatNumber } from '@/utils/format';

interface OutletTargetImportDialogProps {
  open: boolean;
  onClose: () => void;
  branchId: string;
  branchName: string;
  year: number;
  onImported: () => void;
}

type PreviewData = ImportPreviewResponse;
type ConfirmData = Awaited<ReturnType<typeof outletTargetsService.confirmImport>>;

const MONTH_NAMES = [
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

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatStream(value: unknown): string {
  const normalized = String(value ?? '').toUpperCase();
  if (normalized === 'SERVICE') return 'Service';
  if (normalized === 'SPAREPART') return 'Sparepart';
  return value ? String(value) : '-';
}

function formatMetric(value: unknown): string {
  const normalized = String(value ?? '').toUpperCase();
  if (normalized === 'OMZET') return 'Omzet';
  if (normalized === 'TRANSAKSI') return 'Transaksi';
  if (normalized === 'CUSTOMER') return 'Customer';
  return value ? String(value) : '-';
}

function formatMonth(value: unknown): string {
  const month = Math.trunc(toNumber(value));
  if (month >= 1 && month <= 12) return MONTH_NAMES[month - 1];
  return value ? String(value) : '-';
}

function rowLabel(row: ImportPreviewRow): string {
  const parts = [
    row.stream ? formatStream(row.stream) : null,
    row.metric ? formatMetric(row.metric) : null,
    row.month !== null ? formatMonth(row.month) : null,
  ].filter(Boolean);
  return parts.join(' · ') || '-';
}

interface ErrorDisplayRow {
  key: string;
  rowNumber: string;
  label: string;
  messages: string[];
}

function buildErrorRows(preview: PreviewData | null): ErrorDisplayRow[] {
  if (!preview) return [];

  const messagesByRow = new Map<number, string[]>();
  for (const error of preview.errors) {
    const message = error.field ? `${error.field}: ${error.message}` : error.message;
    const list = messagesByRow.get(error.rowNumber) ?? [];
    list.push(message);
    messagesByRow.set(error.rowNumber, list);
  }

  const entries: ErrorDisplayRow[] = [];
  for (const row of preview.rows) {
    const rowMessages = Array.isArray(row.errors) ? row.errors : [];
    const messages = messagesByRow.get(row.rowNumber) ?? rowMessages;
    if (row.valid && messages.length === 0) continue;
    entries.push({
      key: `row-${row.rowNumber}`,
      rowNumber: String(row.rowNumber),
      label: rowLabel(row),
      messages: messages.length > 0 ? messages : ['Baris tidak valid'],
    });
    messagesByRow.delete(row.rowNumber);
  }

  for (const [rowNumber, messages] of messagesByRow.entries()) {
    entries.push({
      key: `error-${rowNumber}`,
      rowNumber: String(rowNumber),
      label: '-',
      messages,
    });
  }

  return entries;
}

export default function OutletTargetImportDialog({
  open,
  onClose,
  branchId,
  branchName,
  year,
  onImported,
}: OutletTargetImportDialogProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [result, setResult] = useState<ConfirmData | null>(null);
  const [busyTemplate, setBusyTemplate] = useState(false);
  const [busyValidate, setBusyValidate] = useState(false);
  const [busyImport, setBusyImport] = useState(false);

  const reset = () => {
    setStep(1);
    setFile(null);
    setPreview(null);
    setResult(null);
    setBusyTemplate(false);
    setBusyValidate(false);
    setBusyImport(false);
  };

  useEffect(() => {
    if (!open) {
      reset();
    }
  }, [open]);

  const close = () => {
    reset();
    onClose();
  };

  const handleDone = () => {
    onImported();
    close();
  };

  const handleDownloadTemplate = async () => {
    setBusyTemplate(true);
    try {
      const blob = await outletTargetsService.downloadTemplate({ branchId, year });
      saveBlob(blob, `template-target-outlet-${year}.xlsx`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Gagal mengunduh template');
    } finally {
      setBusyTemplate(false);
    }
  };

  const handleValidate = async () => {
    if (!file) return;
    setBusyValidate(true);
    try {
      const data = await outletTargetsService.previewImport({ file, branchId, year });
      setPreview(data);
      setStep(2);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Gagal memvalidasi file import');
    } finally {
      setBusyValidate(false);
    }
  };

  const handleBack = () => {
    setStep(1);
    setPreview(null);
  };

  const rows = preview?.rows ?? [];
  const errorCount = preview?.errorCount ?? 0;
  const validCount = preview?.validCount ?? 0;
  const errorRows = buildErrorRows(preview);
  const detectedFormat =
    preview?.detectedFormat === 'GOOGLE_SHEET'
      ? 'Google Sheet Target Store'
      : 'Template ORBIT';
  const savedCount = result?.savedCount ?? 0;

  const handleImport = async () => {
    if (!preview || preview.errorCount > 0 || preview.validCount === 0) return;
    const confirmRows: UpsertOutletTargetItem[] = preview.rows
      .filter((row) => row.valid)
      .map((row) => ({
        month: Number(row.month),
        stream: row.stream!,
        metric: row.metric!,
        target: Number(row.target),
        kontribusi: Number(row.kontribusi),
      }));
    if (confirmRows.length === 0) return;
    setBusyImport(true);
    try {
      const data = await outletTargetsService.confirmImport({
        branchId,
        year,
        rows: confirmRows,
      });
      setResult(data);
      setStep(3);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Gagal mengimpor target outlet');
    } finally {
      setBusyImport(false);
    }
  };

  return (
    <ImportDialog
      open={open}
      onClose={close}
      title="Import Target Outlet"
      step={step}
      headerActions={
        step === 1 ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyTemplate}
              onClick={handleDownloadTemplate}
            >
              {busyTemplate ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Unduh Template .xlsx
            </Button>
          </div>
        ) : undefined
      }
      footer={
        step === 1 ? (
          <ImportFooter
            onCancel={close}
            onPrimary={handleValidate}
            primaryLabel="Validasi"
            primaryDisabled={!file || busyValidate}
            primaryBusy={busyValidate}
            cancelLabel="Batal"
          />
        ) : step === 2 ? (
          <ImportFooter
            onCancel={handleBack}
            onPrimary={handleImport}
            primaryLabel="Import"
            primaryDisabled={!preview || errorCount > 0 || validCount === 0 || busyImport}
            primaryBusy={busyImport}
            cancelLabel="Kembali"
          />
        ) : (
          <div className="flex justify-end">
            <Button type="button" onClick={handleDone}>
              Tutup
            </Button>
          </div>
        )
      }
    >
      {step === 1 && (
        <>
          <ImportNotice>
            Menerima <strong>Template ORBIT (.xlsx)</strong> maupun hasil export{' '}
            <strong>Google Sheet &apos;Target Store&apos; (.xlsx)</strong>. Hanya kolom{' '}
            <strong>Target &amp; Kontribusi</strong> yang diimpor.
          </ImportNotice>
          <ImportDropzone
            file={file}
            onFile={setFile}
            hint="Seret file Target Store (.xlsx) ke sini atau klik untuk pilih"
          />
        </>
      )}

      {step === 2 && preview && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-muted-foreground">Format terdeteksi:</span>
            <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
              {detectedFormat}
            </span>
            <span className="text-muted-foreground">Valid: {validCount}</span>
            {errorCount > 0 && (
              <span className="font-medium text-red-600 dark:text-red-400">
                Error: {errorCount}
              </span>
            )}
          </div>

          <ImportNotice tone={errorCount === 0 ? 'good' : 'bad'}>
            {errorCount === 0 ? (
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-5 w-5" />
                Semua {validCount} baris valid — siap diimport.
              </p>
            ) : (
              <p className="flex items-center gap-2 font-semibold">
                <XCircle className="h-5 w-5" />
                Import diblokir — perbaiki {errorCount} error di file lalu unggah ulang.
              </p>
            )}
          </ImportNotice>

          {errorCount > 0 ? (
            <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Baris</th>
                    <th className="px-3 py-2 font-medium">Data</th>
                    <th className="px-3 py-2 font-medium">Masalah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {errorRows.map((entry) => (
                    <tr key={entry.key} className="bg-red-50 dark:bg-red-950">
                      <td className="px-3 py-2 align-top text-gray-500 dark:text-gray-400">
                        {entry.rowNumber}
                      </td>
                      <td className="px-3 py-2 align-top text-gray-900 dark:text-gray-100">
                        {entry.label}
                      </td>
                      <td className="px-3 py-2 align-top">
                        <ul className="list-disc space-y-0.5 pl-4 text-xs text-red-700 dark:text-red-300">
                          {entry.messages.map((message, index) => (
                            <li key={index}>{message}</li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Stream</th>
                    <th className="px-3 py-2 font-medium">Metrik</th>
                    <th className="px-3 py-2 font-medium">Bulan</th>
                    <th className="px-3 py-2 text-right font-medium">Target</th>
                    <th className="px-3 py-2 text-right font-medium">Kontribusi %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {rows.map((row, index) => {
                    const metric = String(row.metric ?? '').toUpperCase();
                    const target = toNumber(row.target);
                    const kontribusi = toNumber(row.kontribusi);
                    return (
                      <tr key={index}>
                        <td className="px-3 py-2 text-gray-900 dark:text-gray-100">
                          {formatStream(row.stream)}
                        </td>
                        <td className="px-3 py-2 text-gray-900 dark:text-gray-100">
                          {formatMetric(row.metric)}
                        </td>
                        <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                          {formatMonth(row.month)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-900 dark:text-gray-100">
                          {metric === 'OMZET' ? formatCurrency(target) : formatNumber(target)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-900 dark:text-gray-100">
                          {formatNumber(kontribusi)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {step === 3 && result && (
        <ImportNotice tone="good">
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-5 w-5" />
            Import selesai — {savedCount} baris target tersimpan untuk {branchName} tahun {year}.
          </p>
        </ImportNotice>
      )}
    </ImportDialog>
  );
}
