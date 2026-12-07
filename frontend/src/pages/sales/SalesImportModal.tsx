import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Download, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ImportDialog,
  ImportDropzone,
  ImportFooter,
  ImportNotice,
  saveBlob,
} from '@/components/shared';
import { toast } from 'sonner';
import { salesService } from '../../services/sales.service';
import type {
  SalesDuplicateMode,
  SalesImportPreview,
  SalesImportResult,
} from '../../services/sales.service';

/**
 * Import Excel transaksi penjualan — 3 langkah: Upload → Validasi → Import.
 * Shell bersama (ImportDialog/Dropzone/Footer/Notice) sama seperti
 * CustomerImportModal; logika domain (kolom transaksi, dedup no. faktur)
 * tetap di sini. Hanya baris error yang ditampilkan; tiap masalah
 * dirender per-baris <li>. Import membuat transaksi completed.
 */
export default function SalesImportModal({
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
  // Skip is default: re-importing the same faktur must never double-sell stock.
  const [duplicateMode, setDuplicateMode] = useState<SalesDuplicateMode>('skip');
  // Historical import: deposit balance is not checked (may go negative, flagged in audit).
  const [bypassDeposit, setBypassDeposit] = useState(true);
  const [preview, setPreview] = useState<SalesImportPreview | null>(null);
  const [result, setResult] = useState<SalesImportResult | null>(null);
  const [busyTemplate, setBusyTemplate] = useState(false);

  const reset = () => {
    setStep(1);
    setFile(null);
    setDuplicateMode('skip');
    setBypassDeposit(true);
    setPreview(null);
    setResult(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const downloadTemplate = async () => {
    setBusyTemplate(true);
    try {
      const blob = await salesService.downloadSalesImportTemplate();
      saveBlob(blob, 'template-import-transaksi.xlsx');
    } catch {
      toast.error('Gagal mengunduh template');
    } finally {
      setBusyTemplate(false);
    }
  };

  const previewMutation = useMutation({
    mutationFn: () => salesService.previewSalesImport(file!),
    onSuccess: (data) => {
      setPreview(data);
      setStep(2);
    },
    onError: (e: any) => {
      toast.error(e.response?.data?.message || 'File tidak valid — periksa format .xlsx');
    },
  });

  const confirmMutation = useMutation({
    mutationFn: () => {
      const rows = (preview?.rows || [])
        .filter((r) => !r.skipped && r.errors.length === 0)
        .filter((r) => (duplicateMode === 'skip' ? !r.isUpdate : true))
        .map((r) => ({
          rowNumbers: r.rowNumbers ?? [r.rowNumber],
          transactionNumber: r.transactionNumber || undefined,
          customerCode: r.customerCode || undefined,
          barcode: r.barcode || undefined,
          detail: r.preview,
        }));
      return salesService.confirmSalesImport({
        fileName: file?.name || 'import.xlsx',
        rows,
        duplicateMode,
        bypassDepositBalance: bypassDeposit,
      });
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
      ? (preview?.rows || []).filter((r) => r.errors.length === 0 && r.isUpdate).length
      : 0;
  const importableCount = validCount - skippedDupes;
  const importDisabled =
    !preview || errorCount > 0 || importableCount === 0 || confirmMutation.isPending;

  const handleImport = () => {
    if (importableCount === 0) {
      toast.error('Tidak ada baris valid untuk diimport');
      return;
    }
    confirmMutation.mutate();
  };

  return (
    <ImportDialog
      open={open}
      onClose={close}
      title="Import Excel Transaksi"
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
              setStep(1);
              setPreview(null);
            }}
            onPrimary={handleImport}
            primaryLabel={`Import ${importableCount} Transaksi`}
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

          <ImportNotice tone="info">
            <span className="block font-semibold mb-1">Aturan import:</span>
            <span className="block">1. Satu No Faktur = satu transaksi. Untuk faktur multi-barang, ulang No Faktur di tiap baris (sistem mengelompokkan otomatis).</span>
            <span className="block mt-1">3. Retur tidak diimport — hanya transaksi sukses yang dibuat. Tipe Service (pemakaian internal) juga dilewati; keduanya dilaporkan sebagai dilewati, bukan error.</span>
            <span className="block mt-1">Stok berkurang dan jurnal tercatat (CoA dari kolom Kode CoA bila diisi, bila kosong pakai default). Nomor faktur yang sudah ada dideteksi sebagai duplikat.</span>
          </ImportNotice>

          <div>
            <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Mode duplikat (no. faktur sudah ada)</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDuplicateMode('skip')}
                className={`rounded-lg border p-3 text-left text-sm ${duplicateMode === 'skip' ? 'border-primary-600 bg-primary-50 dark:bg-primary-950 ring-1 ring-primary-600' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'}`}
              >
                <span className="font-semibold text-gray-900 dark:text-gray-100">Skip</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">Lewati faktur yang sudah ada (aman)</span>
              </button>
              <button
                type="button"
                onClick={() => setDuplicateMode('overwrite')}
                className={`rounded-lg border p-3 text-left text-sm ${duplicateMode === 'overwrite' ? 'border-primary-600 bg-primary-50 dark:bg-primary-950 ring-1 ring-primary-600' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'}`}
              >
                <span className="font-semibold text-gray-900 dark:text-gray-100">Overwrite</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">Update transaksi lama</span>
              </button>
            </div>
          </div>

          <div>
            <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Deposit historis</p>
            <button
              type="button"
              onClick={() => setBypassDeposit(!bypassDeposit)}
              className={`rounded-lg border p-3 text-left text-sm w-full ${bypassDeposit ? 'border-primary-600 bg-primary-50 dark:bg-primary-950 ring-1 ring-primary-600' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'}`}
            >
              <span className="font-semibold text-gray-900 dark:text-gray-100">{bypassDeposit ? 'Bypass aktif (default)' : 'Bypass nonaktif'}</span>
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">Saldo deposit tidak dicek saat import — pemakaian dicatat import-bypass (bisa minus). Akun jurnal dari Kode CoA (sheet Master Data).</span>
            </button>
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
            {(preview.skippedRetur || 0) > 0 && (
              <span className="rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 px-3 py-1 font-medium">
                Retur dilewati: {preview.skippedRetur} (tidak diimport)
              </span>
            )}
            {(preview.skippedService || 0) > 0 && (
              <span className="rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 px-3 py-1 font-medium">
                Service dilewati: {preview.skippedService} (tidak diimport)
              </span>
            )}
          </div>

          {errorCount > 0 && (
            <ImportNotice tone="bad">
              Import diblokir — perbaiki {errorCount} error dulu
            </ImportNotice>
          )}

          {errorRows.length > 0 ? (
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-950 text-left text-xs text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2">Baris</th>
                    <th className="px-3 py-2">Faktur / Pelanggan</th>
                    <th className="px-3 py-2">Masalah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {errorRows.map((r, i) => (
                    <tr key={i} className="bg-red-50 dark:bg-red-950">
                      <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{(r.rowNumbers ?? [r.rowNumber]).join(', ')}</td>
                      <td className="px-3 py-2">
                        <span className="block text-gray-900 dark:text-gray-100">{r.transactionNumber || '—'}</span>
                        <span className="block font-mono text-xs text-gray-500 dark:text-gray-400">{r.customerCode || r.barcode || ''}</span>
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
            Import selesai — {result.created} dibuat
            {result.updated > 0 ? `, ${result.updated} diupdate` : ''}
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
