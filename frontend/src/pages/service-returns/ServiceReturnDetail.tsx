import { useMemo, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Printer } from 'lucide-react';
import { serviceReturnsService } from '../../services/service-returns.service';
import { paymentMethodsService } from '@/services/payment-methods.service';
import { toast } from 'sonner';
import { api } from '@/services/api';
import { usePermissions } from '@/hooks/usePermissions';
import { BreadcrumbHeader, CoaSelect, StatusDot } from '@/components/shared';
import type { StatusTone } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';

type ResolutionType = 're-service' | 'refund' | 'discount' | 'replacement';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  resolved: 'Selesai',
};

const RETURN_TYPE_LABELS: Record<string, string> = {
  're-service': 'Service Ulang',
  complaint: 'Komplain',
  warranty: 'Garansi',
  combination: 'Kombinasi',
};

const RESOLUTION_LABELS: Record<string, string> = {
  're-service': 'Service Ulang',
  refund: 'Refund',
  discount: 'Diskon',
  replacement: 'Penggantian',
};

const errMessage = (e: any, fallback: string) => {
  const msg = e?.response?.data?.message;
  if (Array.isArray(msg)) return msg.filter(Boolean).join(', ');
  if (typeof msg === 'string' && msg.trim()) return msg;
  return fallback;
};

const formatDateSafe = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatDate(date);
};

const formatDateTimeSafe = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatDateTime(date);
};

const getStatusTone = (status?: string): StatusTone => {
  switch (status?.toLowerCase()) {
    case 'approved':
    case 'resolved':
      return 'ok';
    case 'rejected':
      return 'bad';
    case 'pending':
      return 'warn';
    default:
      return 'off';
  }
};

const createEmptyApproveData = () => ({
  resolutionType: 're-service' as ResolutionType,
  resolution: '',
  refundAmount: null as number | null,
  refundMethod: '',
  coaId: '',
  restockParts: false,
  restockedPartIds: [] as string[],
});

export default function ServiceReturnDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canApprove = hasPermission('service.return.approve');

  const [showApproveDialog, setShowApproveDialog] = useState(false);
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [showReServiceDialog, setShowReServiceDialog] = useState(false);
  const [showResolveDialog, setShowResolveDialog] = useState(false);
  const [approveData, setApproveData] = useState(createEmptyApproveData);
  const [rejectReason, setRejectReason] = useState('');
  const [reServiceData, setReServiceData] = useState({
    serviceTypeId: '',
    notes: '',
  });

  const { data: returnItem, isLoading } = useQuery({
    queryKey: ['service-return', id],
    queryFn: () => serviceReturnsService.getById(id!),
    enabled: !!id,
  });

  const { data: serviceTypes } = useQuery({
    queryKey: ['service-types'],
    queryFn: async () => {
      const res = await api.get('/service-types');
      return res.data.data || res.data;
    },
    enabled: showReServiceDialog,
  });

  const { data: refundMethods = [] } = useQuery({
    queryKey: ['payment-methods', 'sr'],
    queryFn: () => paymentMethodsService.getActive('sr'),
    enabled: showApproveDialog,
  });

  const internalParts = useMemo(() => {
    const parts = returnItem?.serviceOrder?.partsUsed;
    if (!Array.isArray(parts)) return [];
    return parts.filter(
      (part) => String(part.purchaseType || 'internal').toLowerCase() !== 'external',
    );
  }, [returnItem]);

  const invalidateRelated = (orderId?: string | null) => {
    queryClient.invalidateQueries({ queryKey: ['service-return', id] });
    queryClient.invalidateQueries({ queryKey: ['service-returns'] });
    queryClient.invalidateQueries({ queryKey: ['service-orders'] });
    const relatedOrderId = orderId || returnItem?.serviceOrderId || returnItem?.serviceOrder?.id;
    if (relatedOrderId) {
      queryClient.invalidateQueries({ queryKey: ['service-order', relatedOrderId] });
    }
    const newOrderId = returnItem?.newServiceOrderId || returnItem?.newServiceOrder?.id;
    if (newOrderId) {
      queryClient.invalidateQueries({ queryKey: ['service-order', newOrderId] });
    }
  };

  const approveMutation = useMutation({
    mutationFn: (payload: Parameters<typeof serviceReturnsService.approve>[1]) =>
      serviceReturnsService.approve(id!, payload),
    onSuccess: () => {
      toast.success('Retur berhasil disetujui');
      invalidateRelated();
      setShowApproveDialog(false);
      setApproveData(createEmptyApproveData());
    },
    onError: (error: any) => {
      toast.error(errMessage(error, 'Gagal menyetujui retur'));
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (reason: string) =>
      serviceReturnsService.reject(id!, { rejectionReason: reason }),
    onSuccess: () => {
      toast.success('Retur berhasil ditolak');
      invalidateRelated();
      setShowRejectDialog(false);
      setRejectReason('');
    },
    onError: (error: any) => {
      toast.error(errMessage(error, 'Gagal menolak retur'));
    },
  });

  const reServiceMutation = useMutation({
    mutationFn: () =>
      serviceReturnsService.createReService(id!, {
        serviceTypeId: reServiceData.serviceTypeId || undefined,
        priority: 'urgent',
        notes: reServiceData.notes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Order service ulang berhasil dibuat');
      invalidateRelated();
      setShowReServiceDialog(false);
      setReServiceData({ serviceTypeId: '', notes: '' });
    },
    onError: (error: any) => {
      toast.error(errMessage(error, 'Gagal membuat order service ulang'));
    },
  });

  const resolveMutation = useMutation({
    mutationFn: () =>
      serviceReturnsService.resolve(id!, {
        restockParts: Boolean(returnItem?.restockParts),
        restockedPartIds: Array.isArray(returnItem?.restockedPartIds)
          ? returnItem.restockedPartIds
          : undefined,
      }),
    onSuccess: (resolved: any) => {
      const followUpNumber = resolved?.newServiceOrder?.serviceNumber;
      toast.success(
        followUpNumber
          ? `Retur selesai — SR lanjutan ${followUpNumber} dibuat`
          : 'Retur berhasil diselesaikan',
      );
      invalidateRelated();
      setShowResolveDialog(false);
    },
    onError: (error: any) => {
      toast.error(errMessage(error, 'Gagal menyelesaikan retur'));
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400 dark:text-gray-500" />
      </div>
    );
  }

  if (!returnItem) {
    return (
      <div className="space-y-6">
        <BreadcrumbHeader title="Detail Retur Service" />
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Retur service tidak ditemukan.
            <div className="mt-4">
              <Button variant="outline" onClick={() => navigate('/service-returns')}>
                Kembali ke daftar
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const status = returnItem.status;
  const statusLabel = STATUS_LABELS[status] || status;
  const returnTypeLabel = RETURN_TYPE_LABELS[returnItem.returnType] || returnItem.returnType;
  const resolutionTypeLabel = returnItem.resolutionType
    ? RESOLUTION_LABELS[returnItem.resolutionType] || returnItem.resolutionType
    : '—';
  const refundAmountValue = Number(returnItem.refundAmount ?? 0);
  const hasRefundAmount = Number.isFinite(refundAmountValue) && refundAmountValue > 0;
  const restockedPartIds = Array.isArray(returnItem.restockedPartIds)
    ? returnItem.restockedPartIds
    : [];

  const isRefundLike =
    approveData.resolutionType === 'refund' || approveData.resolutionType === 'discount';
  const canRestock =
    approveData.resolutionType === 'refund' || approveData.resolutionType === 'replacement';
  const approveRefundAmount = approveData.refundAmount;
  const hasValidApproveRefund =
    approveRefundAmount !== null &&
    Number.isFinite(approveRefundAmount) &&
    approveRefundAmount > 0;
  const canSubmitApprove =
    approveData.resolution.trim().length > 0 &&
    (!isRefundLike || hasValidApproveRefund) &&
    !approveMutation.isPending;

  const openApproveDialog = () => {
    setApproveData(createEmptyApproveData());
    setShowApproveDialog(true);
  };

  const handleResolutionTypeChange = (value: string) => {
    const nextType = value as ResolutionType;
    setApproveData((prev) => {
      const nextRefundLike = nextType === 'refund' || nextType === 'discount';
      const nextCanRestock = nextType === 'refund' || nextType === 'replacement';
      return {
        ...prev,
        resolutionType: nextType,
        refundAmount: nextRefundLike ? prev.refundAmount : null,
        refundMethod: nextRefundLike ? prev.refundMethod : '',
        coaId: nextRefundLike ? prev.coaId : '',
        restockParts: nextCanRestock ? prev.restockParts : false,
        restockedPartIds: nextCanRestock ? prev.restockedPartIds : [],
      };
    });
  };

  const handleRestockChange = (checked: boolean) => {
    setApproveData((prev) => ({
      ...prev,
      restockParts: checked,
      restockedPartIds: checked ? internalParts.map((part) => part.id) : [],
    }));
  };

  const toggleRestockedPart = (partId: string, checked: boolean) => {
    setApproveData((prev) => ({
      ...prev,
      restockedPartIds: checked
        ? Array.from(new Set([...prev.restockedPartIds, partId]))
        : prev.restockedPartIds.filter((pid) => pid !== partId),
    }));
  };

  const submitApprove = () => {
    if (!approveData.resolution.trim()) {
      toast.error('Catatan penyelesaian wajib diisi');
      return;
    }
    if (isRefundLike && !hasValidApproveRefund) {
      toast.error('Nominal refund/diskon harus lebih dari 0');
      return;
    }
    approveMutation.mutate({
      resolutionType: approveData.resolutionType,
      resolution: approveData.resolution.trim(),
      ...(isRefundLike && approveRefundAmount !== null
        ? {
            refundAmount: approveRefundAmount,
            refundMethod: approveData.refundMethod || undefined,
            coaId: approveData.coaId || undefined,
          }
        : {}),
      ...(canRestock
        ? {
            restockParts: approveData.restockParts,
            restockedPartIds: approveData.restockParts ? approveData.restockedPartIds : [],
          }
        : { restockParts: false }),
    });
  };

  const submitReject = () => {
    if (!rejectReason.trim()) {
      toast.error('Alasan penolakan wajib diisi');
      return;
    }
    rejectMutation.mutate(rejectReason.trim());
  };

  const canCreateReService =
    status === 'approved' &&
    returnItem.resolutionType === 're-service' &&
    !returnItem.newServiceOrderId &&
    canApprove;
  const showPendingActions = status === 'pending' && canApprove;

  return (
    <div className="space-y-6">
      <BreadcrumbHeader
        title={returnItem.returnNumber}
        subtitle="Detail Retur & Komplain Service"
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusDot tone={getStatusTone(status)}>{statusLabel}</StatusDot>
          {showPendingActions && (
            <>
              <Button size="sm" onClick={openApproveDialog}>
                Setujui
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setRejectReason('');
                  setShowRejectDialog(true);
                }}
              >
                Tolak
              </Button>
            </>
          )}
          {canCreateReService && (
            <Button size="sm" onClick={() => setShowReServiceDialog(true)}>
              Buat Re-Service
            </Button>
          )}
          {status === 'approved' && canApprove && (
            <Button size="sm" variant="outline" onClick={() => setShowResolveDialog(true)}>
              Selesaikan
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => navigate('/service-returns')}>
            <ArrowLeft className="w-4 h-4" />
            Kembali
          </Button>
        </div>
      </BreadcrumbHeader>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
              Service Order
            </div>
            {returnItem.serviceOrder ? (
              <Link
                to={`/service-orders/${returnItem.serviceOrder.id}`}
                className="font-semibold mt-1 text-primary-600 dark:text-primary-400 hover:underline block"
              >
                {returnItem.serviceOrder.serviceNumber}
              </Link>
            ) : (
              <div className="font-semibold mt-1 text-muted-foreground">—</div>
            )}
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {returnItem.serviceOrder?.customerName || '—'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
              Tipe Retur
            </div>
            <div className="font-semibold mt-1">{returnTypeLabel}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {formatDateSafe(returnItem.returnedAt)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
              Status
            </div>
            <div className="mt-2">
              <StatusDot tone={getStatusTone(status)}>{statusLabel}</StatusDot>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
              Penyelesaian
            </div>
            <div className="font-semibold mt-1">{resolutionTypeLabel}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {hasRefundAmount ? formatCurrency(refundAmountValue) : '—'}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Informasi Retur</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex gap-4">
            <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">No. Retur</div>
            <div className="font-medium">{returnItem.returnNumber}</div>
          </div>
          <div className="flex gap-4">
            <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Tipe Retur</div>
            <div>{returnTypeLabel}</div>
          </div>
          <div className="flex gap-4">
            <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Tanggal Retur</div>
            <div>{formatDateSafe(returnItem.returnedAt)}</div>
          </div>
          <div className="flex gap-4">
            <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Alasan Retur</div>
            <div className="whitespace-pre-wrap">{returnItem.returnReason}</div>
          </div>
          {returnItem.customerComplaint && (
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Komplain Customer</div>
              <div className="whitespace-pre-wrap">{returnItem.customerComplaint}</div>
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {returnItem.isWithinWarranty && (
              <Badge variant="secondary">Dalam masa garansi</Badge>
            )}
            {returnItem.isWithinReturnPeriod && (
              <Badge variant="secondary">Dalam periode retur</Badge>
            )}
          </div>
        </CardContent>
      </Card>

      {returnItem.serviceOrder && (
        <Card>
          <CardHeader>
            <CardTitle>Service Order Asal</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Service Number</div>
              <Link
                to={`/service-orders/${returnItem.serviceOrder.id}`}
                className="font-medium text-primary-600 dark:text-primary-400 hover:underline"
              >
                {returnItem.serviceOrder.serviceNumber}
              </Link>
            </div>
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Customer</div>
              <div>{returnItem.serviceOrder.customerName || '—'}</div>
            </div>
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Perangkat</div>
              <div>
                {returnItem.serviceOrder.deviceType}{' '}
                {returnItem.serviceOrder.deviceUnit || ''}
              </div>
            </div>
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Selesai</div>
              <div>{formatDateSafe(returnItem.serviceOrder.completedAt)}</div>
            </div>
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Garansi Sampai</div>
              <div>{formatDateSafe(returnItem.serviceOrder.warrantyExpiryDate)}</div>
            </div>
          </CardContent>
        </Card>
      )}

      {(returnItem.resolution || returnItem.resolutionType) && (
        <Card>
          <CardHeader>
            <CardTitle>Penyelesaian</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Jenis Penyelesaian</div>
              <div>{resolutionTypeLabel}</div>
            </div>
            {returnItem.resolution && (
              <div className="flex gap-4">
                <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Catatan</div>
                <div className="whitespace-pre-wrap">{returnItem.resolution}</div>
              </div>
            )}
            {hasRefundAmount && (
              <div className="flex gap-4">
                <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Nominal Refund</div>
                <div className="font-medium">{formatCurrency(refundAmountValue)}</div>
              </div>
            )}
            {returnItem.refundMethod && (
              <div className="flex gap-4">
                <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Metode Refund</div>
                <div>{returnItem.refundMethod}</div>
              </div>
            )}
            {returnItem.coa && (
              <div className="flex gap-4">
                <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Akun COA</div>
                <div>
                  {returnItem.coa.code} — {returnItem.coa.name}
                </div>
              </div>
            )}
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Restok Sparepart</div>
              <div>
                {returnItem.restockParts ? 'Ya — Gudang Central BAD' : 'Tidak'}
                {returnItem.restockParts && restockedPartIds.length > 0
                  ? ` (${restockedPartIds.length} sparepart)`
                  : ''}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {returnItem.rejectionReason && (
        <Card className="border-red-200 dark:border-red-800">
          <CardHeader>
            <CardTitle className="text-red-700 dark:text-red-300">Alasan Penolakan</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-red-800 dark:text-red-200 whitespace-pre-wrap">
              {returnItem.rejectionReason}
            </p>
          </CardContent>
        </Card>
      )}

      {returnItem.newServiceOrder && (
        <Card>
          <CardHeader>
            <CardTitle>Order Service Ulang / Faktur SR Lanjutan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Service Number</div>
              <Link
                to={`/service-orders/${returnItem.newServiceOrder.id}`}
                className="font-medium text-primary-600 dark:text-primary-400 hover:underline"
              >
                {returnItem.newServiceOrder.serviceNumber}
              </Link>
            </div>
            {returnItem.newServiceOrder.invoiceNumber && (
              <div className="flex gap-4">
                <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">No. Faktur</div>
                <div className="font-medium">{returnItem.newServiceOrder.invoiceNumber}</div>
              </div>
            )}
            <div className="flex gap-4">
              <div className="w-36 shrink-0 text-gray-500 dark:text-gray-400">Status</div>
              <StatusDot tone={getStatusTone(returnItem.newServiceOrder.status)}>
                {returnItem.newServiceOrder.status}
              </StatusDot>
            </div>
            <div className="pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  window.open(
                    `/service-orders/${returnItem.newServiceOrder!.id}/print?type=invoice`,
                    '_blank',
                  )
                }
              >
                <Printer className="w-4 h-4 mr-1" />
                Cetak Faktur SR Lanjutan
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Riwayat</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-gray-500 dark:text-gray-400">Dibuat</span>
            <span>{formatDateTimeSafe(returnItem.createdAt)}</span>
          </div>
          {returnItem.approvedAt && (
            <div className="flex justify-between gap-4">
              <span className="text-gray-500 dark:text-gray-400">Disetujui</span>
              <span>{formatDateTimeSafe(returnItem.approvedAt)}</span>
            </div>
          )}
          {returnItem.rejectedAt && (
            <div className="flex justify-between gap-4">
              <span className="text-gray-500 dark:text-gray-400">Ditolak</span>
              <span>{formatDateTimeSafe(returnItem.rejectedAt)}</span>
            </div>
          )}
          {returnItem.resolvedAt && (
            <div className="flex justify-between gap-4">
              <span className="text-gray-500 dark:text-gray-400">Selesai</span>
              <span>{formatDateTimeSafe(returnItem.resolvedAt)}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Approve Dialog */}
      <Dialog open={showApproveDialog} onOpenChange={setShowApproveDialog}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Setujui Retur</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Jenis Penyelesaian <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <FormSelect
                value={approveData.resolutionType}
                onValueChange={handleResolutionTypeChange}
              >
                <option value="re-service">Service Ulang</option>
                <option value="refund">Refund</option>
                <option value="discount">Diskon</option>
                <option value="replacement">Penggantian</option>
              </FormSelect>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Catatan Penyelesaian <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Textarea
                value={approveData.resolution}
                onChange={(e) =>
                  setApproveData((prev) => ({ ...prev, resolution: e.target.value }))
                }
                rows={3}
                placeholder="Jelaskan penyelesaian..."
              />
            </div>

            {isRefundLike && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    Nominal Refund/Diskon <span className="text-red-500 dark:text-red-400">*</span>
                  </label>
                  <CurrencyInput
                    value={approveData.refundAmount}
                    onValueChange={(value) =>
                      setApproveData((prev) => ({ ...prev, refundAmount: value }))
                    }
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    Metode Refund
                  </label>
                  <FormSelect
                    value={approveData.refundMethod}
                    onValueChange={(value) =>
                      setApproveData((prev) => ({ ...prev, refundMethod: value }))
                    }
                    placeholder="— Pilih metode —"
                  >
                    {(refundMethods as any[]).map((method: any) => (
                      <option key={method.code} value={method.code}>
                        {method.name}
                      </option>
                    ))}
                  </FormSelect>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    Akun CoA
                  </label>
                  <CoaSelect
                    value={approveData.coaId}
                    onChange={(value) =>
                      setApproveData((prev) => ({ ...prev, coaId: value }))
                    }
                    placeholder="— Pilih akun —"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="flex items-start gap-3 cursor-pointer">
                <Checkbox
                  checked={approveData.restockParts}
                  disabled={!canRestock}
                  onCheckedChange={handleRestockChange}
                  className="mt-0.5"
                />
                <span className="text-sm">
                  Kembalikan sparepart ke Gudang Central BAD
                </span>
              </label>
              {approveData.restockParts && (
                <div className="rounded-md border overflow-hidden">
                  {internalParts.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-muted-foreground">
                      Tidak ada sparepart internal pada service order ini.
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-8" />
                          <TableHead>Sparepart</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">Harga Modal</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {internalParts.map((part: any) => (
                          <TableRow key={part.id}>
                            <TableCell>
                              <Checkbox
                                checked={approveData.restockedPartIds.includes(part.id)}
                                onCheckedChange={(checked) =>
                                  toggleRestockedPart(part.id, checked)
                                }
                              />
                            </TableCell>
                            <TableCell className="text-sm">
                              {part.product?.name || part.name || part.productId}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {new Intl.NumberFormat('id-ID').format(Number(part.quantity || 0))}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCurrency(Number(part.unitCost || 0))}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowApproveDialog(false)}>
              Batal
            </Button>
            <Button disabled={!canSubmitApprove} onClick={submitApprove}>
              {approveMutation.isPending ? 'Menyimpan...' : 'Setujui'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Dialog */}
      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak Retur</DialogTitle>
          </DialogHeader>
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
              Alasan Penolakan <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasan penolakan..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRejectDialog(false)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={!rejectReason.trim() || rejectMutation.isPending}
              onClick={submitReject}
            >
              {rejectMutation.isPending ? 'Menolak...' : 'Tolak'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Re-Service Dialog */}
      <Dialog open={showReServiceDialog} onOpenChange={setShowReServiceDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Buat Order Service Ulang</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Service Type
              </label>
              <FormSelect
                value={reServiceData.serviceTypeId}
                onChange={(e) =>
                  setReServiceData((prev) => ({ ...prev, serviceTypeId: e.target.value }))
                }
                placeholder="— Pilih Service Type (opsional) —"
              >
                {(serviceTypes as any[] | undefined)?.map((type: any) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Catatan
              </label>
              <Textarea
                value={reServiceData.notes}
                onChange={(e) =>
                  setReServiceData((prev) => ({ ...prev, notes: e.target.value }))
                }
                rows={3}
                placeholder="Catatan tambahan..."
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Priority akan otomatis di-set ke <strong>Urgent</strong>.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowReServiceDialog(false)}>
              Batal
            </Button>
            <Button disabled={reServiceMutation.isPending} onClick={() => reServiceMutation.mutate()}>
              {reServiceMutation.isPending ? 'Membuat...' : 'Buat Re-Service'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resolve Confirmation Dialog */}
      <Dialog open={showResolveDialog} onOpenChange={setShowResolveDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Selesaikan Retur</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Retur {returnItem.returnNumber} akan ditandai Selesai.
            </p>
            {returnItem.resolutionType === 're-service' &&
              !returnItem.newServiceOrderId && (
                <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200">
                  SR lanjutan komplain (nomor <strong>-C1</strong>) beserta faktur SR
                  lanjutan akan dibuat otomatis saat retur diselesaikan.
                </div>
              )}
            {returnItem.resolutionType === 're-service' &&
              returnItem.newServiceOrderId &&
              returnItem.newServiceOrder && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                  SR lanjutan sudah dibuat:{' '}
                  <Link
                    to={`/service-orders/${returnItem.newServiceOrder.id}`}
                    className="font-semibold underline"
                  >
                    {returnItem.newServiceOrder.serviceNumber}
                  </Link>
                </div>
              )}
            <div className="rounded-md border bg-muted/30 p-3 space-y-2">
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Nominal Refund</span>
                <span className="font-medium tabular-nums">
                  {hasRefundAmount ? formatCurrency(refundAmountValue) : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Restok Sparepart</span>
                <span className="font-medium text-right">
                  {returnItem.restockParts
                    ? 'Ya — Gudang Central BAD'
                    : 'Tidak — tidak dikembalikan ke Gudang Central BAD'}
                </span>
              </div>
              {returnItem.restockParts && restockedPartIds.length > 0 && (
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Jumlah Sparepart</span>
                  <span className="font-medium">{restockedPartIds.length} item</span>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowResolveDialog(false)}>
              Batal
            </Button>
            <Button disabled={resolveMutation.isPending} onClick={() => resolveMutation.mutate()}>
              {resolveMutation.isPending ? 'Menyelesaikan...' : 'Ya, Selesaikan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
