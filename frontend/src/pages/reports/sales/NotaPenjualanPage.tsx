import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Copy, FileDown, Printer, RotateCcw, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { salesReportsService } from '@/services/sales-reports.service';
import { ExportButton, StatusDot } from '@/components/shared';
import { saveBlob } from '@/components/shared/file';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateId, formatQty, formatRupiah } from './sales-report-utils';

function SummaryRow({
  label,
  value,
  bold = false,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span
        className={
          bold
            ? 'font-semibold text-foreground print:text-black'
            : 'text-muted-foreground print:text-black'
        }
      >
        {label}
      </span>
      <span
        className={
          bold
            ? 'font-mono font-semibold tabular-nums text-foreground print:text-black'
            : 'font-mono tabular-nums text-foreground print:text-black'
        }
      >
        {value}
      </span>
    </div>
  );
}

export function NotaPenjualanPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['sales-invoice-nota', id],
    queryFn: () => salesReportsService.getInvoice(id!),
    enabled: !!id,
  });

  const backToReport = () => navigate(`/reports/sales${location.search}`);

  const handleDuplicateSale = () => {
    if (!data) return;
    navigate('/pos', {
      state: {
        duplicateSale: {
          branchId: data.branch.id,
          warehouseId: data.warehouseId,
          customerId: data.customer.id,
          customerName: data.customer.name,
          isShipped: data.isShipped,
          expeditionId: data.expeditionId,
          shippingCost: data.shippingCost,
          shippingBearer: data.shippingBearer,
          trackingNumber: data.trackingNumber,
          shippingAddress: data.shippingAddress,
          items: data.items.map((i) => ({
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            barcode: i.barcode,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            discountAmount: i.discountAmount,
          })),
        },
      },
    });
  };

  const handlePrint = () => window.print();

  const handleShare = async () => {
    const url = window.location.href;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Nota Penjualan ${data?.invoiceNumber || ''}`.trim(),
          url,
        });
      } catch {
        // share dismissed — ignore
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Tautan nota disalin');
    } catch {
      toast.error('Gagal menyalin tautan');
    }
  };

  const handleDownloadPdf = async () => {
    if (!id || downloading) return;
    setDownloading(true);
    try {
      const { blob, filename } = await salesReportsService.exportInvoicePdf(id);
      saveBlob(blob, filename);
    } catch {
      toast.error('Gagal mengunduh PDF nota');
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen w-full bg-muted/40 px-3 py-4 dark:bg-background sm:px-6 print:bg-white print:p-0">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2 shadow-sm print:hidden">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="ml-auto h-8 w-20" />
          </div>
          <div className="mx-auto max-w-4xl rounded-xl border bg-card p-5 shadow-sm sm:p-8">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
              <div className="space-y-2">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-64" />
              </div>
              <div className="space-y-2">
                <Skeleton className="ml-auto h-4 w-32" />
                <Skeleton className="ml-auto h-6 w-40" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 border-b border-border py-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-4 w-40" />
              </div>
              <div className="space-y-2 sm:ml-auto sm:w-56">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
              </div>
            </div>
            <div className="space-y-2 py-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="min-h-screen w-full bg-muted/40 px-3 py-4 dark:bg-background sm:px-6 print:bg-white print:p-0">
        <div className="mx-auto max-w-4xl">
          <div className="rounded-xl border bg-card p-8 text-center text-card-foreground shadow-sm">
            <p className="text-base font-semibold text-foreground">
              Nota penjualan tidak ditemukan
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Data faktur tidak tersedia atau gagal dimuat.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={backToReport}
            >
              <ArrowLeft className="h-4 w-4" />
              Kembali ke Laporan Penjualan
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const branch = data.branch as typeof data.branch & {
    printHeaderTitle?: string | null;
    printHeaderSubtitle?: string | null;
    printLogoContentUrl?: string | null;
  };
  const signer = data.salesPersonName || data.cashierName || '';
  const shippingCost = Number(data.shippingCost ?? 0);
  const shippingBearerLabel = data.shippingBearer === 'BUYER' ? 'Ditanggung Pembeli' : data.shippingBearer === 'NONE' ? 'Tanpa Ongkir' : null;
  const showShipping = data.isShipped || data.expeditionName || shippingCost > 0 || !!shippingBearerLabel;
  const returns: Array<{
    id: string;
    returnNumber?: string;
    createdAt?: string | null;
    totalReturned?: number;
    refundAmount?: number;
    settlementType?: string;
  }> = Array.isArray((data as any).returns) ? (data as any).returns : [];
  const isRetur = data.status === 'retur' || returns.length > 0;
  const settlementLabel = (type?: string) =>
    type === 'cash'
      ? 'Tunai'
      : type === 'exchange'
        ? 'Tukar Barang'
        : type === 'deposit'
          ? 'Deposit'
          : type === 'credit'
            ? 'Kredit'
            : type || '-';

  return (
    <div className="min-h-screen w-full bg-muted/40 px-3 py-4 dark:bg-background sm:px-6 print:min-h-0 print:bg-white print:p-0">
      <style>{`
        @media print {
          @page { size: A5 landscape; margin: 6mm 8mm; }
          html { color-scheme: light !important; }
          html, body { height: auto !important; min-height: 0 !important; background: #fff !important; color: #000 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          #root { background: #fff !important; }
          .nota-a5-sheet { padding: 0 !important; max-width: none !important; border: 0 !important; box-shadow: none !important; font-size: 10px !important; line-height: 1.25 !important; }
          .nota-a5-sheet > div { padding-top: 6px !important; padding-bottom: 6px !important; margin-top: 0 !important; gap: 8px !important; }
          .nota-a5-sheet h2 { font-size: 13px !important; line-height: 1.2 !important; }
          .nota-a5-sheet p { margin-top: 1px !important; }
          .nota-a5-sheet table th, .nota-a5-sheet table td { padding: 3px 6px !important; height: auto !important; font-size: 10px !important; line-height: 1.25 !important; }
          .nota-a5-sheet .nota-sign-gap { height: 28px !important; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>
      <div className="sticky top-0 z-20 mx-auto mb-4 flex max-w-4xl flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 p-2 shadow-sm backdrop-blur print:hidden">
        <Button type="button" size="sm" onClick={handleDuplicateSale}>
          <Copy className="h-4 w-4" />
          Duplikasi Penjualan
        </Button>
        <ExportButton
          label="Excel"
          filename={() => `nota-penjualan-${data?.invoiceNumber || 'faktur'}.xlsx`}
          onExport={() => salesReportsService.exportInvoice(id!)}
        />
        <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          Print
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={handleShare}>
          <Share2 className="h-4 w-4" />
          Share Nota
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleDownloadPdf}
          disabled={downloading}
        >
          <FileDown className="h-4 w-4" />
          PDF
        </Button>
        <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={backToReport}>
          <X className="h-4 w-4" />
          Tutup
        </Button>
      </div>

      <div className="nota-a5-sheet mx-auto max-w-4xl rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-8 print:max-w-none print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black print:shadow-none print:leading-tight">
        {/* Header */}
        <div className="flex flex-col gap-4 border-b border-border pb-5 print:flex-row print:items-start print:justify-between print:gap-2 print:border-black/20 print:pb-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            {branch.printLogoContentUrl && (
              <img
                src={branch.printLogoContentUrl}
                alt="Logo outlet"
                className="h-10 w-auto max-w-[120px] shrink-0 object-contain print:h-9"
              />
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-foreground print:text-base print:text-black">
                {branch.printHeaderTitle || branch.name}
              </h2>
              {branch.printHeaderSubtitle && (
                <p className="mt-0.5 text-sm text-muted-foreground print:text-[10px] print:text-black">
                  {branch.printHeaderSubtitle}
                </p>
              )}
              {branch.phone && (
                <p className="mt-0.5 text-sm text-muted-foreground print:text-[10px] print:text-black">
                  {branch.phone}
                </p>
              )}
              {branch.address && (
                <p className="mt-0.5 max-w-md text-sm text-muted-foreground print:text-[10px] print:text-black">
                  {branch.address}
                </p>
              )}
            </div>
          </div>
          <div className="shrink-0 sm:text-right">
            <p className="text-sm font-semibold uppercase tracking-wide text-foreground print:text-black">
              NOTA PENJUALAN
            </p>
            <p className="font-mono text-lg font-semibold text-foreground print:text-base print:text-black">
              {data.invoiceNumber}
            </p>
          </div>
        </div>

        {isRetur && (
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 print:mt-2 print:px-2 print:py-1 print:text-[10px]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <StatusDot tone="warn">Retur</StatusDot>
              <span>Faktur ini telah diretur.</span>
            </div>
            {returns.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {returns.map((ret) => {
                  const amount = Number(ret.totalReturned ?? ret.refundAmount ?? 0);
                  return (
                    <Link
                      key={ret.id}
                      to={`/sales/returns/${ret.id}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white/70 px-2 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span className="font-mono">{ret.returnNumber || 'Retur'}</span>
                      {ret.createdAt && (
                        <span className="text-amber-700">{formatDateId(ret.createdAt)}</span>
                      )}
                      {amount > 0 && (
                        <span className="font-mono tabular-nums">{formatRupiah(amount)}</span>
                      )}
                      {ret.settlementType && (
                        <span className="text-amber-700">· {settlementLabel(ret.settlementType)}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Customer + invoice info */}
        <div className="grid grid-cols-1 gap-5 border-b border-border py-5 text-sm print:grid-cols-2 print:gap-2 print:border-black/20 print:py-2 print:text-[10px] sm:grid-cols-2">
          <div className="space-y-1.5">
            <p>
              <span className="text-muted-foreground print:text-black">Kepada Yth:</span>{' '}
              <span className="font-medium text-foreground print:text-black">
                {data.customer.name}
              </span>
            </p>
            <p className="text-muted-foreground print:text-black">
              Telp.: {data.customer.phone || '-'}
            </p>
            {data.customer.address && (
              <p className="text-muted-foreground print:text-black">{data.customer.address}</p>
            )}
          </div>
          <div className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-1.5 sm:ml-auto">
            <span className="text-muted-foreground print:text-black">Tanggal</span>
            <span className="text-foreground print:text-black">{formatDateId(data.date)}</span>
            <span className="text-muted-foreground print:text-black">Sales</span>
            <span className="text-foreground print:text-black">
              {data.salesPersonName || data.cashierName || '-'}
            </span>
            <span className="text-muted-foreground print:text-black">Termin</span>
            <span className="text-foreground print:text-black">
              {data.paymentTermName || '-'}
            </span>
            <span className="text-muted-foreground print:text-black">Jatuh Tempo</span>
            <span className="text-foreground print:text-black">{formatDateId(data.dueDate)}</span>
            {showShipping && (
              <>
                <span className="text-muted-foreground print:text-black">Ekspedisi</span>
                <span className="text-foreground print:text-black">
                  {data.expeditionName || data.expeditionCode || '-'}
                </span>
                {shippingBearerLabel && (
                  <>
                    <span className="text-muted-foreground print:text-black">Ongkir</span>
                    <span className="text-foreground print:text-black">{shippingBearerLabel}</span>
                  </>
                )}
                {data.trackingNumber && (
                  <>
                    <span className="text-muted-foreground print:text-black">No. Resi</span>
                    <span className="font-mono text-foreground print:text-black">
                      {data.trackingNumber}
                    </span>
                  </>
                )}
                {data.shippingAddress && (
                  <>
                    <span className="text-muted-foreground print:text-black">Alamat Kirim</span>
                    <span className="whitespace-pre-wrap text-foreground print:text-black">
                      {data.shippingAddress}
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Items */}
        <div className="overflow-x-auto py-4 print:overflow-visible print:py-1.5">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12 whitespace-nowrap text-center print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">No</TableHead>
                <TableHead className="whitespace-nowrap text-center print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">Barcode</TableHead>
                <TableHead className="whitespace-nowrap print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">Nama Produk</TableHead>
                <TableHead className="whitespace-nowrap text-center print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">Qty</TableHead>
                <TableHead className="whitespace-nowrap text-center print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">Harga</TableHead>
                <TableHead className="whitespace-nowrap text-center print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">Diskon</TableHead>
                <TableHead className="whitespace-nowrap text-center print:h-auto print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">Sub Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={7}
                    className="p-4 text-center text-sm text-muted-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black"
                  >
                    Tidak ada item
                  </TableCell>
                </TableRow>
              ) : (
                data.items.map((item, index) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-center font-mono text-xs tabular-nums text-muted-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {index + 1}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-center font-mono text-xs text-muted-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {item.barcode || item.sku || '-'}
                    </TableCell>
                    <TableCell className="font-medium text-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {item.productName}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-center font-mono tabular-nums text-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {formatQty(item.quantity, item.unitName || undefined)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-center font-mono tabular-nums text-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {formatRupiah(item.unitPrice)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-center font-mono tabular-nums text-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {formatRupiah(item.discountAmount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-center font-mono font-semibold tabular-nums text-foreground print:border-black/20 print:px-2 print:py-1 print:text-[10px] print:text-black">
                      {formatRupiah(item.subtotal)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Notes + totals */}
        <div className="grid grid-cols-1 gap-6 border-t border-border pt-5 print:grid-cols-2 print:gap-3 print:break-inside-avoid print:border-black/20 print:pt-2 print:text-[10px] sm:grid-cols-2">
          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">
                Keterangan
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground print:text-[11px] print:text-black">
                {data.notes || '-'}
              </p>
            </div>
            <p className="text-xs text-muted-foreground print:text-black">
              *Kritik dan saran : 0857 0482 5992
            </p>
          </div>

          <div className="space-y-1.5 text-sm print:text-[11px] sm:ml-auto sm:w-full sm:max-w-xs">
            <SummaryRow label="Total Qty" value={formatQty(data.totalQty)} />
            <SummaryRow label="Sub Total" value={formatRupiah(data.subtotal)} />
            {data.discountAmount > 0 && (
              <SummaryRow label="Diskon Faktur" value={formatRupiah(data.discountAmount)} />
            )}
            {data.taxAmount > 0 && (
              <SummaryRow label="Pajak" value={formatRupiah(data.taxAmount)} />
            )}
            {shippingCost > 0 && (
              <SummaryRow label="Ongkir" value={formatRupiah(shippingCost)} />
            )}
            <SummaryRow label="Total Faktur" value={formatRupiah(data.totalFaktur)} bold />
            <div className="border-t border-border pt-1.5 print:border-black/20">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">
                Rincian Pembayaran
              </p>
              {data.payments.length === 0 ? (
                <SummaryRow label="Pembayaran" value="-" />
              ) : (
                data.payments.map((payment) => (
                  <SummaryRow
                    key={payment.id}
                    label={payment.label}
                    value={formatRupiah(payment.amount)}
                  />
                ))
              )}
            </div>
            <div className="border-t border-border pt-1.5 print:border-black/20">
              <SummaryRow label="Total Terbayar" value={formatRupiah(data.totalTerbayar)} bold />
            </div>
          </div>
        </div>

        {/* Signatures */}
        <div className="mt-8 grid grid-cols-3 gap-4 border-t border-border pt-6 text-center text-xs print:mt-2.5 print:break-inside-avoid print:border-black/20 print:pt-2 print:text-[10px] sm:text-sm">
          <div>
            <p className="font-medium text-foreground print:text-black">Pembeli</p>
            <div className="nota-sign-gap h-16 print:h-8" />
            <p className="text-foreground print:text-black">( {data.customer.name} )</p>
          </div>
          <div>
            <p className="font-medium text-foreground print:text-black">Penanggung Jawab</p>
            <div className="nota-sign-gap h-16 print:h-8" />
            <p className="text-foreground print:text-black">(  )</p>
          </div>
          <div>
            <p className="font-medium text-foreground print:text-black">Penjual</p>
            <div className="nota-sign-gap h-16 print:h-8" />
            <p className="text-foreground print:text-black">( {signer} )</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default NotaPenjualanPage;
