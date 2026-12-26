import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Download, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ImportDialog,
  ImportDropzone,
  ImportFooter,
  ImportNotice,
  ImportProgress,
  saveBlob,
} from '@/components/shared';
import { toast } from 'sonner';
import { colorsService } from '../../services/colors.service';
import type {
  ColorDuplicateMode,
  ColorImportPreview,
  ColorImportResult,
} from '../../services/colors.service';

/**
 * Import Excel warna — 3 langkah: Upload → Validasi → Import.
 * Shell bersama (ImportDialog/Dropzone/Footer/Notice/Progress) sama seperti
 * ProductImportModal; logika domain (template 4 kolom, preview read-only,
 * confirm menulis, blokir selama ada error) tetap di sini.
 */
export default function ColorImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<File | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<ColorDuplicateMode>('overwrite');
  const [preview, setPreview] = useState<ColorImportPreview | null>(null);
  const [result, setResult] = useState<ColorImportResult | null>(null);
  const [busyTemplate, setBusyTemplate] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [confirmBox, setConfirmBox] = useState(false);

  const reset = () => {
    setStep(1);
    setFile(null);
    setDuplicateMode('overwrite');
    setPreview(null);
    setResult(null);
    setProgress(null);
    setConfirmBox(false);
  };

  const close = () => {
    reset();
    onClose();
  };

  const downloadTemplate = async () => {
    setBusyTemplate(true);
    try {
      const blob = await colorsService.downloadImportTemplate();
      saveBlob(blob, 'template-warna.xlsx');
    } catch {
      toast.error('Gagal mengunduh template');
    } finally {
      setBusyTemplate(false);
    }
  };

  const previewMutation = useMutation({
    mutationFn: () => colorsService.previewImport(file!, duplicateMode),
    onSuccess: (data) => {
      setPreview(data);
      setStep(2);
    },
    onError: (e: any) => {
      const status = e?.response?.status;
      const msg = typeof e?.response?.data?.message === 'string' ? e.response.data.message : null;
      if (msg) toast.error(msg);
      else if (status === 504 || status === 502)
        toast.error(
          'Validasi melebihi batas waktu server. Coba lagi — bila file sangat besar, bagi menjadi beberapa bagian.',
        );
      else if (!e?.response)
        toast.error('Tidak dapat menghubungi server — periksa koneksi lalu coba lagi.');
      else toast.error('File tidak valid — periksa format .xlsx');
    },
  });

  const IMPORT_CHUNK_SIZE = 50;
  const confirmMutation = useMutation({
    mutationFn: async (): Promise<ColorImportResult> => {
      const rows = (preview?.rows || [])
        .filter((r) => r.errors.length === 0)
        .map((r) => ({
          rowNumbers: r.rowNumbers?.length ? r.rowNumbers : [r.rowNumber],
          name: r.name,
          code: r.code || undefined,
          notes: r.notes || undefined,
          isActive: r.isActive !== undefined ? r.isActive : true,
        }));
      const total = rows.length;
      setProgress({ done: 0, total });
      let created = 0;
      let updated = 0;
      let skipped = 0;
      let failed = 0;
      const errors: ColorImportResult['errors'] = [];
      for (let i = 0; i < rows.length; i += IMPORT_CHUNK_SIZE) {
        const chunk = rows.slice(i, i + IMPORT_CHUNK_SIZE);
        try {
          const r = await colorsService.confirmImport({
            fileName: file?.name || 'import.xlsx',
            rows: chunk,
            duplicateMode,
          });
          created += r.created;
          updated += r.updated;
          skipped += r.skipped;
          failed += r.failed;
          errors.push(...r.errors);
        } catch (e: any) {
          const msg = e?.response?.data?.message || 'Batch gagal — lanjut ke batch berikut';
          failed += chunk.length;
          for (const c of chunk) {
            errors.push({ row: (c.rowNumbers || []).join(','), error: String(msg) });
          }
        }
        setProgress({ done: Math.min(i + IMPORT_CHUNK_SIZE, total), total });
      }
      return { created, updated, skipped, failed, errors };
    },
    onSuccess: (data) => {
      setResult(data);
      setStep(3);
      onImported();
    },
    onError: (e: any) => {
      toast.error(e.response?.data?.message || 'Konfirmasi import gagal');
    },
  });

  const errorRows = (preview?.rows || []).filter((r) => r.errors.length > 0);
  const errorCount = preview?.errorCount ?? 0;
  const validCount = preview?.validCount ?? 0;
  const skippedDupes =
    duplicateMode === 'skip'
      ? (preview?.rows || []).filter(
          (r) =>
            r.errors.length === 0 &&
            (r.action === 'skip' || r.action === 'update'),
        ).length
      : 0;
  const importableCount = validCount - skippedDupes;
  const importDisabled =
    !preview || errorCount > 0 || importableCount === 0 || confirmMutation.isPending;

  const handleImport = () => {
    if (importableCount === 0) {
      toast.error('Tidak ada baris valid untuk diimport');
      return;
    }
    setConfirmBox(true);
  };

  return (
    <ImportDialog
      open={open}
      onClose={close}
      title="Import Warna"
      step={step}
      footer={
        step === 1 ? (
          <ImportFooter
            onCancel={close}
            onPrimary={() => previewMutation.mutate()}
            primaryLabel="Validasi"
            primaryDisabled={!file || previewMutation.isPending}
            primaryBusy={previewMutation.isPending}
            cancelLabel="Batal"
          />
        ) : step === 2 ? (
          <ImportFooter
            onCancel={() => {
              if (confirmMutation.isPending) return;
              setStep(1);
              setPreview(null);
              setProgress(null);
              setConfirmBox(false);
            }}
            onPrimary={handleImport}
            primaryLabel={`Import ${importableCount} Warna`}
            primaryDisabled={importDisabled}
            primaryBusy={confirmMutation.isPending}
            cancelLabel="Kembali"
          />
        ) : (
          <div className="flex justify-end">
            <Button type="button" onClick={close}>
              Tutup
            </Button>
          </div>
        )
      }
    >
      {step === 1 && (
        <>
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={busyTemplate}
              onClick={downloadTemplate}
            >
              {busyTemplate ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Download className="w-4 h-4 mr-2" />
              )}
              Unduh Template
            </Button>
          </div>

          <ImportDropzone file={file} onFile={setFile} hint="Seret file .xlsx ke sini atau klik untuk pilih" />

          <div>
            <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Mode duplikat nama / kode warna
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDuplicateMode('overwrite')}
                className={`rounded-lg border p-3 text-left text-sm ${duplicateMode === 'overwrite' ? 'border-primary-600 bg-primary-50 dark:bg-primary-950 ring-1 ring-primary-600' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'}`}
              >
                <span className="font-semibold text-gray-900 dark:text-gray-100">Overwrite</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">Update warna lama</span>
              </button>
              <button
                type="button"
                onClick={() => setDuplicateMode('skip')}
                className={`rounded-lg border p-3 text-left text-sm ${duplicateMode === 'skip' ? 'border-primary-600 bg-primary-50 dark:bg-primary-950 ring-1 ring-primary-600' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'}`}
              >
                <span className="font-semibold text-gray-900 dark:text-gray-100">Skip</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">Lewati duplikat</span>
              </button>
            </div>
          </div>
        </>
      )}

      {step === 2 && preview && (
        <>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 px-3 py-1 font-medium">
              Valid: {validCount}
            </span>
            {errorCount > 0 && (
              <span className="rounded-full bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 px-3 py-1 font-medium">
                Error: {errorCount}
              </span>
            )}
            {skippedDupes > 0 && (
              <span className="rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 px-3 py-1 font-medium">
                Duplikat dilewati: {skippedDupes}
              </span>
            )}
          </div>

          {errorCount > 0 && (
            <ImportNotice tone="bad">
              Import diblokir — perbaiki {errorCount} error dulu
            </ImportNotice>
          )}

          {confirmBox && (
            <div className="rounded-lg border border-primary-300 dark:border-primary-700 bg-primary-50 dark:bg-primary-950 p-4 text-sm">
              <p className="font-medium text-gray-900 dark:text-gray-100">
                Import {importableCount} warna?
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                Baris valid diimport dalam batch 50. Duplikat nama / kode{' '}
                {duplicateMode === 'skip' ? 'dilewati' : 'dioverwrite'}.
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-2 font-medium">
                Import berjalan bertahap dan tidak dapat dibatalkan — menutup dialog tidak menghentikannya.
              </p>
              <div className="flex gap-2 mt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmBox(false)}
                  disabled={confirmMutation.isPending}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={() => confirmMutation.mutate()}
                  disabled={confirmMutation.isPending}
                >
                  {confirmMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  Ya, Import Sekarang
                </Button>
              </div>
            </div>
          )}

          {confirmMutation.isPending && progress && (
            <ImportProgress
              done={progress.done}
              total={progress.total}
              label={`Mengimpor ${progress.done}/${progress.total} warna…`}
            />
          )}

          {errorRows.length > 0 ? (
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-950 text-left text-xs text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2">Baris</th>
                    <th className="px-3 py-2">Nama / Kode</th>
                    <th className="px-3 py-2">Masalah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {errorRows.map((r, i) => (
                    <tr key={i} className="bg-red-50 dark:bg-red-950">
                      <td className="px-3 py-2 text-gray-500 dark:text-gray-400">
                        {(r.rowNumbers?.length ? r.rowNumbers : [r.rowNumber]).join(', ')}
                      </td>
                      <td className="px-3 py-2">
                        {r.code && (
                          <span className="block font-mono text-xs">{r.code}</span>
                        )}
                        <span className="text-gray-900 dark:text-gray-100">
                          {r.name || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-start gap-1 text-xs text-red-700 dark:text-red-300">
                          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <ul className="list-disc pl-4 space-y-0.5">
                            {r.errors.map((e, j) => (
                              <li key={j}>{e}</li>
                            ))}
                          </ul>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ImportNotice tone="good">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-5 h-5" />
                Semua {validCount} baris valid — siap diimport
                {duplicateMode === 'skip' && skippedDupes > 0
                  ? ` (${importableCount} baru, ${skippedDupes} duplikat dilewati)`
                  : ''}
                .
              </p>
            </ImportNotice>
          )}
        </>
      )}

      {step === 3 && result && (
        <ImportNotice tone="good">
          <p className="font-semibold text-green-900 dark:text-green-100 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            Import selesai — {result.created} dibuat, {result.updated} diupdate
            {result.skipped > 0 ? `, ${result.skipped} dilewati` : ''}
            {result.failed > 0 ? `, ${result.failed} gagal` : ''}
          </p>
          {result.errors.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-green-900 dark:text-green-100">
              {result.errors.slice(0, 10).map((e, i) => (
                <li key={i}>
                  Baris {e.row}: {e.error}
                </li>
              ))}
            </ul>
          )}
        </ImportNotice>
      )}
    </ImportDialog>
  );
}
