import { useCallback, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Phone, Plus, Printer, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { serviceReportDetailService, type ServiceReportPartItem } from '@/services/service-report-detail.service';
import { serviceOrdersService } from '@/services/service-orders.service';
import { productsService, type Product } from '@/services/products.service';
import SearchableSelect, { type SearchOption } from '@/components/shared/SearchableSelect';
import { getWhatsAppLink, STATUS_PILL } from '@/components/services/smart-repair-constants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { toNullableNumber } from '@/utils/numberInput';

type PurchaseType = 'internal' | 'external';

interface SparepartFormState {
  purchaseType: PurchaseType;
  productId: string;
  qty: number | null;
  harga: number | null;
}

const EMPTY_FORM: SparepartFormState = {
  purchaseType: 'internal',
  productId: '',
  qty: 1,
  harga: null,
};

const LOCKED_STATUSES = ['done', 'cancelled', 'ready-cancel'];
const LOCK_TOOLTIP = 'Nota sudah selesai/dibatalkan; sparepart tidak dapat diubah';

const DEFAULT_STATUS_PILL =
  'border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200';

function formatRupiah(amount?: number | string | null): string {
  const value = Number(amount ?? 0);
  const safe = Number.isFinite(value) ? value : 0;
  return `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(safe)}`;
}

function formatWibDateTime(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')} ${get('hour')}:${get('minute')}`;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;
  if (error && typeof error === 'object') {
    const err = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = err.response?.data?.message ?? err.response?.data?.error ?? err.message;
    if (Array.isArray(raw)) {
      const joined = raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join(', ');
      if (joined) return joined;
    } else if (typeof raw === 'string' && raw.trim()) {
      return raw;
    }
  }
  return fallback;
}

function StatusBadge({ value }: { value: string }) {
  const key = String(value || '').toLowerCase();
  return (
    <Badge variant="outline" className={cn('font-medium', STATUS_PILL[key] ?? DEFAULT_STATUS_PILL)}>
      {value || '—'}
    </Badge>
  );
}

function SummaryRow({
  label,
  value,
  className,
  valueClassName,
}: {
  label: ReactNode;
  value: string;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <span>{label}</span>
      <span className={cn('font-mono tabular-nums', valueClassName)}>{value}</span>
    </div>
  );
}

export default function DetailNotaReportPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const queryClient = useQueryClient();
  const search = location.search;

  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [form, setForm] = useState<SparepartFormState>(EMPTY_FORM);
  const [selectedOption, setSelectedOption] = useState<SearchOption | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ServiceReportPartItem | null>(null);
  const productCacheRef = useRef<Map<string, Product>>(new Map());

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['service-report-note-detail', id],
    queryFn: () => serviceReportDetailService.getById(id!),
    enabled: !!id,
  });

  const invalidateDetail = () => {
    queryClient.invalidateQueries({ queryKey: ['service-report-note-detail', id] });
  };

  const addPartMutation = useMutation({
    mutationFn: (payload: {
      purchaseType: PurchaseType;
      productId: string;
      quantity: number;
      unitCost: number;
    }) =>
      serviceOrdersService.addParts(data?.order?.id || id!, {
        parts: [
          {
            productId: payload.productId,
            quantity: payload.quantity,
            unitCost: payload.unitCost,
            unitPrice: payload.unitCost,
            purchaseType: payload.purchaseType,
          },
        ],
      }),
    onSuccess: () => {
      toast.success('Sparepart berhasil ditambahkan');
      invalidateDetail();
      closeAddDialog();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal menambahkan sparepart'));
    },
  });

  const removePartMutation = useMutation({
    mutationFn: (partId: string) =>
      serviceOrdersService.removePart(data?.order?.id || id!, partId),
    onSuccess: () => {
      toast.success('Sparepart berhasil dihapus');
      invalidateDetail();
      setDeleteTarget(null);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal menghapus sparepart'));
    },
  });

  function closeAddDialog() {
    setAddDialogOpen(false);
    setForm(EMPTY_FORM);
    setSelectedOption(null);
  }

  const handleProductSearch = useCallback(async (query: string): Promise<SearchOption[]> => {
    try {
      const res = await productsService.getAll({ search: query, limit: 20 });
      const rows = Array.isArray(res.data) ? res.data : [];
      rows.forEach((product) => productCacheRef.current.set(product.id, product));
      return rows.map((product) => ({
        value: product.id,
        label: product.name,
        sub: product.sku,
      }));
    } catch {
      return [];
    }
  }, []);

  const handleSelectProduct = (productId: string) => {
    const product = productCacheRef.current.get(productId);
    setForm((prev) => ({
      ...prev,
      productId,
      harga: product ? toNullableNumber(product.costPrice) : prev.harga,
    }));
    setSelectedOption(
      product ? { value: product.id, label: product.name, sub: product.sku } : null,
    );
  };

  const handleAddSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.productId) {
      toast.error('Pilih produk terlebih dahulu');
      return;
    }
    const quantity = form.qty;
    if (quantity === null || !Number.isFinite(quantity) || quantity < 1) {
      toast.error('Qty minimal 1');
      return;
    }
    const unitCost = form.harga;
    if (unitCost === null || !Number.isFinite(unitCost) || unitCost < 0) {
      toast.error('Harga tidak valid');
      return;
    }
    addPartMutation.mutate({
      purchaseType: form.purchaseType,
      productId: form.productId,
      quantity,
      unitCost,
    });
  };

  if (isLoading) {
    return (
      <div className="flex w-full flex-col gap-4">
        <div className="hidden space-y-2 py-2 lg:block">
          <Skeleton className="h-3 w-56" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9" />
            <Skeleton className="h-8 w-80" />
          </div>
        </div>
        <div className="lg:hidden">
          <Card className="flex items-center gap-3 p-4">
            <Skeleton className="h-8 w-8" />
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-5 w-40" />
            </div>
          </Card>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:hidden">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
        <section className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[400px_1fr]">
          <Card className="flex flex-col gap-2 p-4 lg:p-5">
            {Array.from({ length: 10 }).map((_, index) => (
              <Skeleton key={index} className="h-6 w-full" />
            ))}
          </Card>
          <div className="flex flex-col gap-4">
            <Card className="p-4">
              <Skeleton className="h-48 w-full" />
            </Card>
            <Card className="p-4">
              <Skeleton className="h-36 w-full" />
            </Card>
          </div>
        </section>
      </div>
    );
  }

  if (isError || !data?.order) {
    return (
      <div className="flex w-full flex-col gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="icon" className="h-9 w-9" aria-label="Kembali ke Pembukuan Nota">
            <Link to={`/reports/service/notes${search}`}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-medium tracking-tight text-foreground">Detail Nota Service</h1>
        </div>
        <Card className="flex flex-col items-start gap-3 p-5">
          <p className="text-sm text-muted-foreground">
            {getErrorMessage(error, 'Gagal memuat detail nota service.')}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            Coba Lagi
          </Button>
        </Card>
      </div>
    );
  }

  const { order, parts, confirmations } = data;
  const summary = data.sparepartSummary;

  const computedInternal = parts
    .filter((part) => part.purchaseType === 'internal')
    .reduce((sum, part) => sum + Number(part.totalCost ?? 0), 0);
  const computedExternal = parts
    .filter((part) => part.purchaseType === 'external')
    .reduce((sum, part) => sum + Number(part.totalCost ?? 0), 0);

  const totalInternal = Number(summary?.internal ?? computedInternal);
  const totalExternal = Number(summary?.external ?? computedExternal);
  const totalPurchase = Number(summary?.total ?? (computedInternal + computedExternal));
  const serviceFee = Number(summary?.serviceFee ?? order.estimasiBiaya ?? 0);
  const laba = Number(summary?.laba ?? (serviceFee - totalPurchase));
  const labaIsPositive = laba >= 0;

  const statusKey = String(order.status || '').toLowerCase();
  const partsLocked = LOCKED_STATUSES.includes(statusKey);

  const handleCustomerCare = () => {
    if (!order.customerPhone?.trim()) {
      toast.error('Nomor HP customer tidak tersedia');
      return;
    }
    const url = getWhatsAppLink(
      {
        customerPhone: order.customerPhone,
        customerName: order.customerName,
        serviceNumber: order.serviceNumber,
      },
      order.status,
    );
    if (!url) {
      toast.error('Nomor HP customer tidak tersedia');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handlePrint = () => {
    window.open(`/service-orders/${order.id}/print`, '_blank', 'noopener,noreferrer');
  };

  const tanggalKeluar = order.tanggalKeluar
    ? formatWibDateTime(order.tanggalKeluar) || '—'
    : 'barang belum diambil';

  const fields: Array<{
    label: string;
    value: ReactNode;
    className?: string;
  }> = [
    {
      label: 'No Nota Servis',
      value: order.serviceNumber || '—',
      className: 'font-mono font-semibold tabular-nums text-primary',
    },
    {
      label: 'Nama Customer',
      value: order.customerName || '—',
      className: 'font-medium text-foreground',
    },
    {
      label: 'No HP Customer',
      value: order.customerPhone || '—',
      className: 'font-mono tabular-nums text-foreground/80',
    },
    {
      label: 'Merk Type HP',
      value: order.deviceUnit || '—',
      className: 'text-foreground',
    },
    {
      label: 'IMEI SN',
      value: order.imeiSerial || '—',
      className: 'font-mono text-foreground/80',
    },
    {
      label: 'Kerusakan',
      value: order.kerusakan || '—',
      className: 'text-foreground',
    },
    {
      label: 'Keterangan',
      value: order.keterangan || '—',
      className: 'text-foreground',
    },
    {
      label: 'Kelengkapan',
      value: order.kelengkapan || '—',
      className: 'text-foreground/80',
    },
    {
      label: 'Kondisi Unit',
      value: order.kondisiUnit || '—',
      className: 'text-foreground',
    },
    {
      label: 'Note',
      value: order.note || '—',
      className: 'text-foreground/80',
    },
    {
      label: 'Nama Teknisi',
      value: order.technicianName || '—',
      className: 'font-medium text-foreground',
    },
    {
      label: 'Estimasi Biaya',
      value: formatRupiah(order.estimasiBiaya),
      className: 'font-mono tabular-nums text-foreground',
    },
    {
      label: 'Garansi',
      value: order.garansi || '—',
      className: 'text-foreground/80',
    },
    {
      label: 'Status',
      value: <StatusBadge value={order.status} />,
      className: 'inline-flex justify-end lg:justify-start',
    },
    {
      label: 'Tanggal Masuk',
      value: formatWibDateTime(order.tanggalMasuk) || '—',
      className: 'font-mono tabular-nums text-foreground/80',
    },
    {
      label: 'Tanggal Keluar',
      value: tanggalKeluar,
      className: 'text-muted-foreground',
    },
    {
      label: 'Nama Pengambil',
      value: order.namaPengambil || '—',
      className: 'text-muted-foreground',
    },
  ];

  const customerCareDesktop = (
    <Button
      type="button"
      size="sm"
      onClick={handleCustomerCare}
      className="h-9 bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
    >
      <Phone className="h-4 w-4" />
      Customer Care
    </Button>
  );

  const printDesktop = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={handlePrint}
      className="h-9 border-green-600/50 px-3 text-xs font-medium text-green-700 hover:bg-green-50 hover:text-green-800 dark:border-green-500/50 dark:text-green-400 dark:hover:bg-green-950/30 dark:hover:text-green-300"
    >
      <Printer className="h-4 w-4" />
      Cetak Nota
    </Button>
  );

  const labaClass = labaIsPositive
    ? 'text-green-600 dark:text-green-400'
    : 'text-red-600 dark:text-red-400';

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Desktop Header */}
      <section className="hidden py-2 lg:flex lg:items-center lg:justify-between lg:gap-3">
        <div className="min-w-0">
          <nav
            aria-label="Breadcrumb"
            className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link to={`/reports/service${search}`} className="hover:text-foreground">
              Monitoring Teknisi
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link to={`/reports/service/notes${search}`} className="hover:text-foreground">
              Pembukuan Nota
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-medium text-foreground">{order.serviceNumber}</span>
          </nav>
          <div className="flex items-center gap-3">
            <Button
              asChild
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label="Kembali ke Pembukuan Nota"
            >
              <Link to={`/reports/service/notes${search}`}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <h1 className="text-2xl font-medium tracking-tight text-foreground">
              Detail Nota Service — {order.serviceNumber}
            </h1>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {customerCareDesktop}
          {printDesktop}
        </div>
      </section>

      {/* Mobile Header & Actions */}
      <div className="flex flex-col gap-3 lg:hidden">
        <Card className="flex items-center gap-3 p-4">
          <Link
            to={`/reports/service/notes${search}`}
            aria-label="Kembali ke Pembukuan Nota"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Detail Nota Service</p>
            <h1 className="truncate font-mono text-lg font-semibold tabular-nums text-primary">
              {order.serviceNumber}
            </h1>
          </div>
        </Card>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            onClick={handleCustomerCare}
            className="h-9 w-full bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
          >
            <Phone className="h-3.5 w-3.5" />
            Customer Care
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handlePrint}
            className="h-9 w-full border-green-600/50 px-3 text-xs font-medium text-green-700 hover:bg-green-50 hover:text-green-800 dark:border-green-500/50 dark:text-green-400 dark:hover:bg-green-950/30 dark:hover:text-green-300"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak Nota
          </Button>
        </div>
      </div>

      <section className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[400px_1fr]">
        {/* Left: Informasi Nota Service */}
        <Card className="p-4 lg:p-5">
          <h2 className="mb-2 border-b border-border pb-3 text-lg font-semibold tracking-tight text-foreground">
            <span className="hidden lg:inline">Informasi Nota Service</span>
            <span className="text-base lg:hidden">Informasi Nota</span>
          </h2>
          <div>
            {fields.map((field) => (
              <div
                key={field.label}
                className="grid grid-cols-[auto_1fr] gap-2 border-b border-border py-2 text-sm last:border-b-0"
              >
                <span className="text-muted-foreground lg:min-w-0">{field.label}</span>
                <span
                  className={cn(
                    'min-w-0 break-words text-right lg:text-left',
                    field.className,
                  )}
                >
                  {field.value}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          {/* Tabel Pembelian Sparepart */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                <span className="hidden lg:inline">Tabel Pembelian Sparepart</span>
                <span className="text-base lg:hidden">Pembelian Sparepart</span>
              </h2>
              <span title={partsLocked ? LOCK_TOOLTIP : undefined}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={partsLocked}
                  title={partsLocked ? LOCK_TOOLTIP : undefined}
                  onClick={() => setAddDialogOpen(true)}
                  className="h-8 px-3 text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5 text-primary" />
                  Tambah Item
                </Button>
              </span>
            </div>

            {/* Desktop sparepart table */}
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-14 whitespace-nowrap text-center">No</TableHead>
                    <TableHead className="whitespace-nowrap text-center">Jenis Pembelian</TableHead>
                    <TableHead className="whitespace-nowrap">Item</TableHead>
                    <TableHead className="whitespace-nowrap text-center">Qty</TableHead>
                    <TableHead className="whitespace-nowrap text-center">Harga</TableHead>
                    <TableHead className="w-20 whitespace-nowrap text-center">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parts.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={6}
                        className="p-4 text-center text-sm text-muted-foreground"
                      >
                        Belum ada pembelian sparepart
                      </TableCell>
                    </TableRow>
                  ) : (
                    parts.map((part, index) => (
                      <TableRow key={part.id}>
                        <TableCell className="text-center font-mono tabular-nums text-muted-foreground">
                          {index + 1}
                        </TableCell>
                        <TableCell className="text-center text-foreground/80">
                          {part.purchaseType === 'internal' ? 'Internal' : 'Eksternal'}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          {part.itemName || '—'}
                        </TableCell>
                        <TableCell className="text-center font-mono tabular-nums text-foreground">
                          {part.quantity}
                        </TableCell>
                        <TableCell className="text-center font-mono tabular-nums text-foreground">
                          {formatRupiah(part.totalCost)}
                        </TableCell>
                        <TableCell className="text-center">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={partsLocked || removePartMutation.isPending}
                            title={partsLocked ? LOCK_TOOLTIP : `Hapus ${part.itemName || 'item'}`}
                            aria-label={`Hapus ${part.itemName || 'item'}`}
                            onClick={() => setDeleteTarget(part)}
                            className="h-8 w-8 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                <tfoot className="bg-muted/50 text-xs">
                  <tr>
                    <td
                      colSpan={4}
                      className="border-b border-border px-4 py-2.5 text-right font-semibold text-muted-foreground"
                    >
                      PEMBELIAN INTERNAL:
                    </td>
                    <td className="border-b border-border px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                      {formatRupiah(totalInternal)}
                    </td>
                    <td className="border-b border-border px-4 py-2.5" />
                  </tr>
                  <tr>
                    <td
                      colSpan={4}
                      className="border-b border-border px-4 py-2.5 text-right font-semibold text-muted-foreground"
                    >
                      PEMBELIAN EKSTERNAL:
                    </td>
                    <td className="border-b border-border px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                      {formatRupiah(totalExternal)}
                    </td>
                    <td className="border-b border-border px-4 py-2.5" />
                  </tr>
                  <tr>
                    <td
                      colSpan={4}
                      className="border-b border-border px-4 py-2.5 text-right font-semibold text-muted-foreground"
                    >
                      TOTAL PEMBELIAN:
                    </td>
                    <td className="border-b border-border px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground">
                      {formatRupiah(totalPurchase)}
                    </td>
                    <td className="border-b border-border px-4 py-2.5" />
                  </tr>
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-2.5 text-right font-semibold text-foreground"
                    >
                      LABA (BIAYA SERVICE - PEMBELIAN SPP):
                    </td>
                    <td
                      className={cn(
                        'px-4 py-2.5 text-right font-mono font-semibold tabular-nums',
                        labaClass,
                      )}
                    >
                      {formatRupiah(laba)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </Table>
            </div>

            {/* Mobile sparepart list & summary */}
            <div className="flex flex-col gap-2 p-4 lg:hidden">
              {parts.length === 0 ? (
                <p className="py-1 text-xs text-muted-foreground">
                  Belum ada pembelian sparepart
                </p>
              ) : (
                parts.map((part, index) => (
                  <div
                    key={part.id}
                    className="flex items-start justify-between gap-2 border-b border-border pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-muted-foreground">
                          {index + 1}.
                        </span>
                        <p className="truncate text-sm font-medium text-foreground">
                          {part.itemName || '—'}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {part.purchaseType === 'internal' ? 'Internal' : 'Eksternal'} · Qty{' '}
                        <span className="font-mono tabular-nums">{part.quantity}</span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-xs tabular-nums text-foreground">
                        {formatRupiah(part.totalCost)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={partsLocked || removePartMutation.isPending}
                        title={partsLocked ? LOCK_TOOLTIP : `Hapus ${part.itemName || 'item'}`}
                        aria-label={`Hapus ${part.itemName || 'item'}`}
                        onClick={() => setDeleteTarget(part)}
                        className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
              <div className="mt-1 flex flex-col gap-1 border-t border-border pt-2 text-xs">
                <SummaryRow
                  label={<span className="text-muted-foreground">Pembelian Internal</span>}
                  value={formatRupiah(totalInternal)}
                />
                <SummaryRow
                  label={<span className="text-muted-foreground">Pembelian Eksternal</span>}
                  value={formatRupiah(totalExternal)}
                />
                <SummaryRow
                  label={<span className="font-semibold text-foreground">Total Pembelian</span>}
                  value={formatRupiah(totalPurchase)}
                  className="font-semibold text-foreground"
                />
                <SummaryRow
                  label={<span className="font-semibold">Laba</span>}
                  value={formatRupiah(laba)}
                  className={cn('font-semibold', labaClass)}
                />
              </div>
            </div>
          </Card>

          {/* Tabel Riwayat Konfirmasi Pelanggan */}
          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                <span className="hidden lg:inline">Tabel Riwayat Konfirmasi Pelanggan</span>
                <span className="text-base lg:hidden">Riwayat Konfirmasi Pelanggan</span>
              </h2>
            </div>

            {/* Desktop confirmation table */}
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-14 whitespace-nowrap text-center">No</TableHead>
                    <TableHead className="whitespace-nowrap text-center">Status</TableHead>
                    <TableHead className="whitespace-nowrap text-center">Media</TableHead>
                    <TableHead className="whitespace-nowrap">
                      Isi Pesan / Respon Pelanggan
                    </TableHead>
                    <TableHead className="whitespace-nowrap text-center">Waktu Konfirmasi</TableHead>
                    <TableHead className="whitespace-nowrap">Nama CS</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {confirmations.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={6}
                        className="p-4 text-center text-sm text-muted-foreground"
                      >
                        Belum ada riwayat konfirmasi pelanggan
                      </TableCell>
                    </TableRow>
                  ) : (
                    confirmations.map((confirmation, index) => (
                      <TableRow key={confirmation.id}>
                        <TableCell className="text-center font-mono tabular-nums text-muted-foreground">
                          {index + 1}
                        </TableCell>
                        <TableCell className="text-center">
                          <StatusBadge value={confirmation.status} />
                        </TableCell>
                        <TableCell className="text-center text-foreground/80">
                          {confirmation.media || '—'}
                        </TableCell>
                        <TableCell className="whitespace-pre-wrap text-foreground">
                          {confirmation.message || '—'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-center font-mono tabular-nums text-foreground/80">
                          {formatWibDateTime(confirmation.timestamp) || '—'}
                        </TableCell>
                        <TableCell className="text-foreground/80">
                          {confirmation.csName || '—'}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile confirmation list */}
            <div className="flex flex-col gap-3 p-4 lg:hidden">
              {confirmations.length === 0 ? (
                <p className="py-1 text-xs text-muted-foreground">
                  Belum ada riwayat konfirmasi pelanggan
                </p>
              ) : (
                confirmations.map((confirmation) => (
                  <div
                    key={confirmation.id}
                    className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusBadge value={confirmation.status} />
                      <span className="text-xs text-muted-foreground">
                        {confirmation.media || '—'}
                      </span>
                    </div>
                    <p className="break-words text-sm text-foreground">
                      {confirmation.message || '—'}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="font-mono tabular-nums">
                        {formatWibDateTime(confirmation.timestamp) || '—'}
                      </span>
                      <span>{confirmation.csName || '—'}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </section>

      {/* Add Sparepart Dialog */}
      <Dialog
        open={addDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeAddDialog();
          else setAddDialogOpen(true);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pembelian SparePart</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="spp-jenis">Jenis Pembelian</Label>
              <FormSelect
                id="spp-jenis"
                value={form.purchaseType}
                onValueChange={(value) =>
                  setForm((prev) => ({ ...prev, purchaseType: value as PurchaseType }))
                }
              >
                <option value="internal">Internal</option>
                <option value="external">Eksternal</option>
              </FormSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="spp-produk">Produk / Item</Label>
              <SearchableSelect
                id="spp-produk"
                value={form.productId}
                onChange={handleSelectProduct}
                options={selectedOption ? [selectedOption] : []}
                onSearch={handleProductSearch}
                placeholder="Pilih produk"
                searchPlaceholder="Cari nama atau SKU produk…"
                emptyText="Produk tidak ditemukan"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="spp-qty">Qty</Label>
                <NumberInput
                  id="spp-qty"
                  integer={true}
                  value={form.qty}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, qty: value }))}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="spp-harga">Harga (Rp)</Label>
                <CurrencyInput
                  id="spp-harga"
                  value={form.harga}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, harga: value }))}
                  placeholder="0"
                  className="font-mono tabular-nums"
                />
              </div>
            </div>
            <DialogFooter className="gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={closeAddDialog}>
                Batal
              </Button>
              <Button type="submit" disabled={addPartMutation.isPending}>
                {addPartMutation.isPending ? 'Menyimpan...' : 'Tambahkan'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Remove Sparepart Confirmation Dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !removePartMutation.isPending) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Hapus Sparepart</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Yakin ingin menghapus{' '}
            <span className="font-medium text-foreground">
              {deleteTarget?.itemName || 'item ini'}
            </span>{' '}
            dari nota ini?
          </p>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={removePartMutation.isPending}
              onClick={() => setDeleteTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={removePartMutation.isPending}
              onClick={() => deleteTarget && removePartMutation.mutate(deleteTarget.id)}
            >
              {removePartMutation.isPending ? 'Menghapus...' : 'Hapus'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
