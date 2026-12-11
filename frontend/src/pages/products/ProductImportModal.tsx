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
import { productsService } from '../../services/products.service';
import type {
  ProductDuplicateMode,
  ProductImportPreview,
  ProductImportResult,
} from '../../services/products.service';

/**
 * Import Excel produk — 3 langkah: Upload → Validasi → Import.
 * Shell bersama (ImportDialog/Dropzone/Footer/Notice) sama seperti
 * ContractImportDialog; logika domain (template 29 kolom, preview
 * read-only, confirm menulis, blokir selama ada error) tetap di sini.
 * Hanya baris error yang ditampilkan; tiap masalah dirender per-baris <li>.
 */
export default function ProductImportModal({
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
  const [duplicateMode, setDuplicateMode] = useState<ProductDuplicateMode>('overwrite');
  const [preview, setPreview] = useState<ProductImportPreview | null>(null);
  const [result, setResult] = useState<ProductImportResult | null>(null);
  const [busyTemplate, setBusyTemplate] = useState(false);
  // Chunked confirm progress (dev2-346): done/total rows sent so far.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Pre-import confirmation (dev2-346): warns the run continues in background.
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
      const blob = await productsService.downloadProductImportTemplate();
      saveBlob(blob, 'template-produk.xlsx');
    } catch {
      toast.error('Gagal mengunduh template');
    } finally {
      setBusyTemplate(false);
    }
  };

  const previewMutation = useMutation({
    mutationFn: () => productsService.previewProductImport(file!),
    onSuccess: (data) => {
      setPreview(data);
      setStep(2);
    },
    onError: (e: any) => {
      // A gateway timeout (nginx 504) / bad gateway returns HTML, so
      // `data.message` is undefined — reporting "File tidak valid" there sent
      // users hunting for a corrupt workbook when the server was just slow.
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

  // Chunked confirm (dev2-346): the old single-POST confirm held one HTTP
  // request open for the whole file (sequential row-by-row writes
  // server-side) — long files looked frozen on a spinner and risked proxy
  // timeouts. Rows now go in sequential 50-row batches with a real bar;
  // per-chunk results are aggregated. Sequential (not parallel) so
  // find-or-create masters (merek/warna) can't race each other.
  const IMPORT_CHUNK_SIZE = 50;
  const confirmMutation = useMutation({
    mutationFn: async (): Promise<ProductImportResult> => {
      const rows = (preview?.rows || [])
        .filter((r) => r.errors.length === 0)
        .filter((r) => (duplicateMode === 'skip' ? r.action !== 'update' : true));
      const total = rows.length;
      setProgress({ done: 0, total });
      let created = 0;
      let updated = 0;
      let failed = 0;
      const errors: ProductImportResult['errors'] = [];
      const productIds: string[] = [];
      for (let i = 0; i < rows.length; i += IMPORT_CHUNK_SIZE) {
        const chunk = rows.slice(i, i + IMPORT_CHUNK_SIZE);
        try {
          const r = await productsService.confirmProductImport({
            fileName: file?.name || 'import.xlsx',
            rows: chunk,
            duplicateMode,
          });
          created += r.created;
          updated += r.updated;
          failed += r.failed;
          errors.push(...r.errors);
          productIds.push(...(r.productIds || []));
        } catch (e: any) {
          const msg =
            e?.response?.data?.message || 'Batch gagal — lanjut ke batch berikut';
          failed += chunk.length;
          for (const c of chunk) {
            errors.push({ row: (c.rowNumbers || []).join(','), error: String(msg) });
          }
        }
        setProgress({ done: Math.min(i + IMPORT_CHUNK_SIZE, total), total });
      }
      return { created, updated, failed, errors, productIds };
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
      ? (preview?.rows || []).filter((r) => r.errors.length === 0 && r.action === 'update').length
      : 0;
  const importableCount = validCount - skippedDupes;
  const importDisabled =
    !preview || errorCount > 0 || importableCount === 0 || confirmMutation.isPending;

  const handleImport = () => {
    if (importableCount === 0) {
      toast.error('Tidak ada baris valid untuk diimport');
      return;
    }
    // Open the background-run confirmation box (Ya button starts the batches).
    setConfirmBox(true);
  };

  return (
    <ImportDialog
      open={open}
      onClose={close}
      title="Import Product"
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
              // Guard: going back mid-confirm would orphan in-flight batches.
              if (confirmMutation.isPending) return;
              setStep(1);
              setPreview(null);
              setProgress(null);
            }}
            onPrimary={handleImport}
            primaryLabel={`Import ${importableCount} Produk`}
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
              {busyTemplate ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
              Unduh Template
            </Button>
          </div>

          <ImportDropzone file={file} onFile={setFile} hint="Seret file .xlsx ke sini atau klik untuk pilih" />

          <div>
            <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Mode duplikat barcode</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDuplicateMode('overwrite')}
                className={`rounded-lg border p-3 text-left text-sm ${duplicateMode === 'overwrite' ? 'border-primary-600 bg-primary-50 dark:bg-primary-950 ring-1 ring-primary-600' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'}`}
              >
                <span className="font-semibold text-gray-900 dark:text-gray-100">Overwrite</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">Update produk lama</span>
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
                Import {importableCount} produk?
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                Baris valid diimport dalam batch 50. Duplikat barcode{' '}
                {duplicateMode === 'skip' ? 'dilewati' : 'dioverwrite'}.
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-2 font-medium">
                Import berjalan di background dan tidak dapat dibatalkan — menutup dialog tidak menghentikannya.
              </p>
              <div className="flex gap-2 mt-3">
                <Button type="button" variant="outline" onClick={() => setConfirmBox(false)} disabled={confirmMutation.isPending}>
                  Batal
                </Button>
                <Button type="button" onClick={() => confirmMutation.mutate()} disabled={confirmMutation.isPending}>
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
              label={`Mengimpor ${progress.done}/${progress.total} produk…`}
            />
          )}

          {errorRows.length > 0 ? (
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-950 text-left text-xs text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2">Baris</th>
                    <th className="px-3 py-2">Barcode / Item</th>
                    <th className="px-3 py-2">Masalah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {errorRows.map((r, i) => (
                    <tr key={i} className="bg-red-50 dark:bg-red-950">
                      <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{r.rowNumbers.join(', ')}</td>
                      <td className="px-3 py-2">
                        {r.barcode && <span className="block font-mono text-xs">{r.barcode}</span>}
                        <span className="text-gray-900 dark:text-gray-100">{r.name || '—'}</span>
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
                {duplicateMode === 'skip' && skippedDupes > 0 ? ` (${importableCount} baru, ${skippedDupes} duplikat dilewati)` : ''}.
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
