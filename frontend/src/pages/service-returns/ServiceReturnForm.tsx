import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Loader2, ArrowLeft, AlertCircle, CheckCircle2 } from 'lucide-react';
import { serviceReturnsService, type CreateServiceReturnDto } from '../../services/service-returns.service';
import { serviceOrdersService } from '../../services/service-orders.service';
import { toast } from 'sonner';
import { useBranchFilter, BranchFilterSelect } from '@/components/branch/BranchFilter';
import { BreadcrumbHeader } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';

const errMessage = (e: any, fallback: string) => {
  const msg = e?.response?.data?.message;
  if (Array.isArray(msg)) return msg.filter(Boolean).join(', ');
  if (typeof msg === 'string' && msg.trim()) return msg;
  return fallback;
};

const formatDateId = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function ServiceReturnForm() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { branchId, setBranchId } = useBranchFilter({ defaultAll: false });
  const serviceOrderIdFromUrl = searchParams.get('serviceOrderId');

  const [selectedServiceOrderId, setSelectedServiceOrderId] = useState<string>(
    serviceOrderIdFromUrl || '',
  );
  const [formData, setFormData] = useState<CreateServiceReturnDto>({
    serviceOrderId: serviceOrderIdFromUrl || '',
    returnType: 're-service',
    returnReason: '',
    customerComplaint: '',
  });

  // Fetch service order if selected
  const { data: serviceOrder, isLoading: loadingServiceOrder } = useQuery({
    queryKey: ['service-order', selectedServiceOrderId],
    queryFn: () => serviceOrdersService.getById(selectedServiceOrderId),
    enabled: !!selectedServiceOrderId,
  });

  // Targeted query: check only returns for the selected service order
  const { data: existingReturnsForOrder, isLoading: loadingExistingReturns } = useQuery({
    queryKey: ['service-returns', 'by-order', selectedServiceOrderId],
    queryFn: () =>
      serviceReturnsService.getAll({
        serviceOrderId: selectedServiceOrderId,
        page: 1,
        limit: 100,
      }),
    enabled: !!selectedServiceOrderId,
  });

  const orderServiceReturns = (serviceOrder as any)?.serviceReturns;
  const sourceReturns = existingReturnsForOrder?.data?.length
    ? existingReturnsForOrder.data
    : Array.isArray(orderServiceReturns)
      ? orderServiceReturns
      : [];
  const nonRejectedReturnsForSelectedOrder = sourceReturns.filter(
    (ret: any) => ret?.status !== 'rejected',
  );
  const existingReturnForSelectedOrder = nonRejectedReturnsForSelectedOrder[0] || null;
  const hasExistingReturnForSelectedOrder = !!existingReturnForSelectedOrder;

  // Fetch completed (done) service orders for dropdown
  const { data: doneOrders } = useQuery({
    queryKey: ['done-service-orders', branchId],
    queryFn: () =>
      serviceOrdersService.getAll({
        page: 1,
        limit: 100,
        status: 'done',
        branchId: branchId || undefined,
      }),
    enabled: !serviceOrderIdFromUrl,
  });

  const availableOrders = doneOrders?.data || [];

  useEffect(() => {
    if (serviceOrder) {
      setFormData((prev) => ({
        ...prev,
        serviceOrderId: serviceOrder.id,
      }));
    }
  }, [serviceOrder]);

  const createMutation = useMutation({
    mutationFn: (data: CreateServiceReturnDto) => serviceReturnsService.create(data),
    onSuccess: () => {
      toast.success('Retur service berhasil dibuat');
      queryClient.invalidateQueries({ queryKey: ['service-returns'] });
      if (selectedServiceOrderId) {
        queryClient.invalidateQueries({ queryKey: ['service-order', selectedServiceOrderId] });
      }
      navigate('/service-returns');
    },
    onError: (error: any) => {
      toast.error(errMessage(error, 'Gagal membuat retur service'));
    },
  });

  // Dynamic warranty: warrantyExpiryDate, fallback to completedAt + warrantyDays
  const warranty = useMemo(() => {
    const order = serviceOrder as any;
    if (!order) {
      return { expiry: null as Date | null, days: 0, remainingDays: 0, active: false };
    }
    const days = Number(order.warrantyDays || 0);
    let expiry: Date | null = null;
    if (order.warrantyExpiryDate) {
      const parsed = new Date(order.warrantyExpiryDate);
      if (!Number.isNaN(parsed.getTime())) expiry = parsed;
    } else if (order.completedAt && days > 0) {
      const parsed = new Date(order.completedAt);
      if (!Number.isNaN(parsed.getTime())) {
        parsed.setDate(parsed.getDate() + days);
        expiry = parsed;
      }
    }
    const now = new Date();
    const active = !!expiry && now <= expiry;
    const remainingDays = expiry
      ? Math.max(0, Math.ceil((expiry.getTime() - now.getTime()) / 86400000))
      : 0;
    return { expiry, days, remainingDays, active };
  }, [serviceOrder]);

  const isWithinWarranty = warranty.active;

  const requiresComplaint =
    formData.returnType === 'complaint' || formData.returnType === 'combination';

  const canSubmit =
    !!formData.serviceOrderId &&
    !!formData.returnType &&
    formData.returnReason.trim().length > 0 &&
    (!requiresComplaint || (formData.customerComplaint || '').trim().length > 0) &&
    !!serviceOrder &&
    !loadingExistingReturns &&
    isWithinWarranty &&
    !hasExistingReturnForSelectedOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      if (hasExistingReturnForSelectedOrder) {
        toast.error(
          `Service order ini sudah memiliki retur/komplain (${existingReturnForSelectedOrder.returnNumber}, status ${existingReturnForSelectedOrder.status})`,
        );
      } else if (serviceOrder && !isWithinWarranty) {
        toast.error('Service order sudah berada di luar masa garansi');
      } else {
        toast.error('Mohon lengkapi semua field yang wajib');
      }
      return;
    }
    createMutation.mutate({
      serviceOrderId: formData.serviceOrderId,
      returnType: formData.returnType,
      returnReason: formData.returnReason.trim(),
      customerComplaint: requiresComplaint
        ? (formData.customerComplaint || '').trim()
        : undefined,
      isWithinWarranty,
      isWithinReturnPeriod: isWithinWarranty,
    });
  };

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Buat Retur & Komplain Service"
        subtitle="Formulir untuk membuat retur atau komplain service"
      >
        <BranchFilterSelect value={branchId} onChange={setBranchId} />
        <Button variant="outline" size="sm" onClick={() => navigate('/service-returns')}>
          <ArrowLeft className="w-4 h-4" />
          Kembali
        </Button>
      </BreadcrumbHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Service Order Selection */}
        <Card>
          <CardHeader>
            <CardTitle>Pilih Service Order</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!serviceOrderIdFromUrl && (
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                  Service Order <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <FormSelect
                  value={selectedServiceOrderId}
                  onChange={(e) => {
                    setSelectedServiceOrderId(e.target.value);
                    setFormData((prev) => ({ ...prev, serviceOrderId: e.target.value }));
                  }}
                  required
                >
                  <option value="">— Pilih Service Order (status Done) —</option>
                  {availableOrders.map((order: any) => {
                    const existingReturn = Array.isArray(order.serviceReturns)
                      ? order.serviceReturns.find((ret: any) => ret?.status !== 'rejected')
                      : null;
                    return (
                      <option
                        key={order.id}
                        value={order.id}
                        disabled={!!existingReturn}
                      >
                        {order.serviceNumber} — {order.customerName || order.customer?.name || '-'} —{' '}
                        {order.deviceType}
                        {order.deviceUnit ? ` ${order.deviceUnit}` : ''}
                        {order.completedAt ? ` (Selesai ${formatDateId(order.completedAt)})` : ''}
                        {existingReturn
                          ? ` [SUDAH ADA RETUR: ${existingReturn.returnNumber} · ${existingReturn.status}]`
                          : ''}
                      </option>
                    );
                  })}
                </FormSelect>
                {doneOrders && availableOrders.length === 0 && (
                  <p className="text-xs text-muted-foreground mt-1.5">
                    Belum ada service order berstatus Done yang bisa diretur.
                  </p>
                )}
              </div>
            )}

            {selectedServiceOrderId && (
              <div className="rounded-lg border bg-muted/30 p-4">
                {loadingServiceOrder ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Memuat data service order...
                  </div>
                ) : serviceOrder ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Service Number</span>
                        <span className="font-medium">{(serviceOrder as any).serviceNumber}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Customer</span>
                        <span className="font-medium">{(serviceOrder as any).customerName || '—'}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Perangkat</span>
                        <span className="font-medium">
                          {(serviceOrder as any).deviceType}{' '}
                          {(serviceOrder as any).deviceUnit || ''}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Selesai</span>
                        <span className="font-medium">
                          {formatDateId((serviceOrder as any).completedAt)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Masa Garansi</span>
                        <span className="font-medium">
                          {warranty.days > 0 ? `${warranty.days} hari` : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Garansi Sampai</span>
                        <span className="font-medium">
                          {warranty.expiry ? formatDateId(warranty.expiry.toISOString()) : '—'}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isWithinWarranty ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-green-300 dark:border-green-700 text-green-700 dark:text-green-300"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Masih dalam garansi · sisa {warranty.remainingDays} hari
                        </Badge>
                      ) : (
                        <Badge variant="destructive" className="gap-1">
                          <AlertCircle className="w-3.5 h-3.5" />
                          Di luar masa garansi
                        </Badge>
                      )}
                    </div>
                    {hasExistingReturnForSelectedOrder && (
                      <div className="rounded-md border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-800 dark:text-red-200">
                        Service order ini sudah memiliki retur/komplain:{' '}
                        <Link
                          to={`/service-returns/${existingReturnForSelectedOrder.id}`}
                          className="font-semibold underline"
                        >
                          {existingReturnForSelectedOrder.returnNumber}
                        </Link>{' '}
                        (status {existingReturnForSelectedOrder.status}). Satu service order hanya dapat
                        memiliki satu retur/komplain.
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-red-600 dark:text-red-400">
                    Service order tidak ditemukan
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Return Type */}
        <Card>
          <CardHeader>
            <CardTitle>Jenis Retur</CardTitle>
          </CardHeader>
          <CardContent>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
              Tipe Retur <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <FormSelect
              value={formData.returnType}
              onChange={(e) => {
                const nextType = e.target.value as CreateServiceReturnDto['returnType'];
                const nextRequiresComplaint = nextType === 'complaint' || nextType === 'combination';
                setFormData((prev) => ({
                  ...prev,
                  returnType: nextType,
                  customerComplaint: nextRequiresComplaint ? prev.customerComplaint : '',
                }));
              }}
            >
              <option value="re-service">Service Ulang</option>
              <option value="complaint">Komplain</option>
              <option value="warranty">Garansi</option>
              <option value="combination">Kombinasi</option>
            </FormSelect>
          </CardContent>
        </Card>

        {/* Return Reason */}
        <Card>
          <CardHeader>
            <CardTitle>Alasan Retur</CardTitle>
          </CardHeader>
          <CardContent>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
              Alasan Retur <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Textarea
              value={formData.returnReason}
              onChange={(e) => setFormData((prev) => ({ ...prev, returnReason: e.target.value }))}
              rows={3}
              placeholder="Jelaskan alasan retur..."
              required
            />
          </CardContent>
        </Card>

        {/* Customer Complaint */}
        {requiresComplaint && (
          <Card>
            <CardHeader>
              <CardTitle>Komplain Customer</CardTitle>
            </CardHeader>
            <CardContent>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Detail Komplain <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Textarea
                value={formData.customerComplaint || ''}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, customerComplaint: e.target.value }))
                }
                rows={3}
                placeholder="Detail komplain customer..."
                required
              />
            </CardContent>
          </Card>
        )}

        {/* Warning if outside warranty */}
        {serviceOrder && !isWithinWarranty && (
          <div className="rounded-md border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-800 dark:text-red-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">Masa Garansi Telah Berakhir</div>
                <div>
                  Service order ini sudah melewati masa garansi
                  {warranty.days > 0 ? ` (${warranty.days} hari)` : ''}
                  {warranty.expiry ? ` pada ${formatDateId(warranty.expiry.toISOString())}` : ''}.
                  Retur tidak dapat dibuat.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/service-returns')}
            disabled={createMutation.isPending}
          >
            Batal
          </Button>
          <Button type="submit" disabled={!canSubmit || createMutation.isPending}>
            {createMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Simpan
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
