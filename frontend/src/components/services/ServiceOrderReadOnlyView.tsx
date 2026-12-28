import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Circle,
  Clock,
  Info,
  Link2,
  Package,
  Pencil,
  Printer,
  User as UserIcon,
  Wrench,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { BreadcrumbHeader } from '@/components/shared';
import { LOCK_TYPE_LABELS } from '@/components/services/LockModal';
import { formatCurrency } from '@/utils/format';
import {
  SR_FLOW,
  STATUS_LABELS,
  STATUS_PILL,
  StatusIcon,
  formatDateTime,
  formatTime,
  formatSLA,
  compact,
  buildHistoryByStage,
  getWarrantyInfo,
  getLayananEta,
  getTrackingUrl,
  getWhatsAppFakturLink,
} from './smart-repair-constants';

export interface ServiceOrderReadOnlyViewProps {
  order: any;
  posFaktur?: any;
  onBack: () => void;
  subtitle?: string;
  headerActions?: ReactNode;
  lockAction?: ReactNode;
  renderLayananActions?: (layanan: any, index: number) => ReactNode;
  renderLayananInlineEditor?: (layanan: any, index: number) => ReactNode;
  renderPartActions?: (part: any) => ReactNode;
  renderPhotoUpload?: (stage: string) => ReactNode;
  leftActionPanel?: ReactNode;
  renderTimelineTechAction?: () => ReactNode;
  onEditOrderWarranty?: () => void;
  onEditPartWarranty?: (part: any) => void;
}

export default function ServiceOrderReadOnlyView({
  order,
  posFaktur = null,
  onBack,
  subtitle = 'Detail Service Order',
  headerActions,
  lockAction,
  renderLayananActions,
  renderLayananInlineEditor,
  renderPartActions,
  renderPhotoUpload,
  leftActionPanel,
  renderTimelineTechAction,
  onEditOrderWarranty,
  onEditPartWarranty,
}: ServiceOrderReadOnlyViewProps) {
  const status = String(order.status || 'pending').toLowerCase();
  const history: any[] = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const historyByStage = buildHistoryByStage(history);
  const isCancelled = status === 'cancelled';
  const currentIndex = SR_FLOW.indexOf(status as any);
  const canEditWarranty = !['done', 'cancelled', 'ready-cancel'].includes(status);

  const completenessItems: any[] = Array.isArray((order as any).completenessItems)
    ? (order as any).completenessItems
    : [];
  const compStatus = (item: any): 'ok' | 'issue' | 'unchecked' => {
    if (item?.status === 'ok' || item?.status === 'issue' || item?.status === 'unchecked') {
      return item.status;
    }
    return item?.checked === true ? 'ok' : 'unchecked';
  };
  const okCount = completenessItems.filter((x) => compStatus(x) === 'ok').length;
  const issueCount = completenessItems.filter((x) => compStatus(x) === 'issue').length;

  const partRows: any[] = Array.isArray(order.partsUsed) ? order.partsUsed : [];
  const subtotalParts = partRows.reduce((sum, p) => sum + Number(p.totalPrice || 0), 0);
  const totalFee = Number(order.finalPrice ?? order.estimatedCost ?? 0) || 0;
  const paidSoFar = Number(order.downPayment || 0);
  const sisaBayar = Math.max(0, totalFee - paidSoFar);
  const isPaid = String(order.paymentStatus || '').toLowerCase() === 'paid' || (totalFee > 0 && sisaBayar <= 0);
  const frozen = ['done', 'cancelled'].includes(status);
  const layananEta = getLayananEta(order);
  // Past-due = order-level, dari Estimasi Selesai yang sama dengan yang tampil (slaDue || promised)
  const dueDate = order.slaDueDate || order.promisedDate;
  const isOverdue = !frozen && !!dueDate && new Date(dueDate).getTime() < Date.now();
  const warrantyInfo = getWarrantyInfo(order);
  const trackUrl = getTrackingUrl(order.serviceNumber);
  const waFakturLink = getWhatsAppFakturLink(order, totalFee);
  const sourceReturns = Array.isArray(order.reServiceOrders)
    ? order.reServiceOrders
    : order.reServiceOrders
      ? [order.reServiceOrders]
      : [];
  const sourceReturn = sourceReturns[0] || null;
  const parentOrder = order.parentServiceOrder || null;
  const isFollowUpOrder = Boolean(
    order.parentServiceOrderId || parentOrder || sourceReturn,
  );

  const copyTrackLink = async () => {
    if (!trackUrl) return;
    try {
      await navigator.clipboard.writeText(trackUrl);
      toast.success('Link tracking disalin');
    } catch {
      toast.error('Gagal menyalin link');
    }
  };

  const showPartActions = !frozen && !!renderPartActions;

  return (
    <div className="w-full space-y-3 p-4">
      {/* Header — flat, no action buttons */}
      <BreadcrumbHeader title={order.serviceNumber || 'Service Order'} subtitle={subtitle}>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        {trackUrl && (
          <Button variant="ghost" size="sm" onClick={copyTrackLink} title={`Salin link tracking: ${trackUrl}`}>
            <Link2 className="w-4 h-4 mr-1" />
            <span className="hidden md:inline">Salin link tracking</span>
          </Button>
        )}
        {!isCancelled && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(`/service-orders/${order.id}/print?type=quotation`, '_blank')}
          >
            <Printer className="w-4 h-4 mr-1" /> Cetak Tanda Terima
          </Button>
        )}
        {headerActions}
      </BreadcrumbHeader>

      {/* ─── Section A1: Informasi Service ─── */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-br from-green-500 to-green-600 rounded-lg">
              <Wrench className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Informasi Service</h2>
          </div>
          <Badge
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border ${STATUS_PILL[status] || 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'}`}
          >
            <Clock className="w-4 h-4" />
            <span className="uppercase">{STATUS_LABELS[status] || status}</span>
          </Badge>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">No. Service</Label>
            <p className="font-semibold font-mono text-sm">{order.serviceNumber || '—'}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">No. Faktur</Label>
            <p className="font-semibold font-mono text-sm">{order.invoiceNumber || '—'}</p>
          </div>
          <div className="lg:col-span-4 mb-1">
            <Label className="text-sm text-gray-500 dark:text-gray-400">Vonis</Label>
            <p className="text-sm">{order.complaint || '—'}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Estimasi Biaya</Label>
            <p className="font-bold text-lg">{formatCurrency(totalFee)}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {paidSoFar > 0 ? `Uang muka ${formatCurrency(paidSoFar)} · ` : ''}Sisa {formatCurrency(sisaBayar)}
              {isPaid ? ' · Lunas' : ''}
            </p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Tanggal Masuk</Label>
            <p className="font-bold text-lg">{formatDateTime(order.receivedDate || order.createdAt)}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{formatTime(order.receivedDate || order.createdAt)}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Estimasi Selesai</Label>
            <p className={`font-semibold ${isOverdue ? 'text-red-600 dark:text-red-400' : ''}`}>
              {order.slaDueDate ? formatDateTime(order.slaDueDate) : formatDateTime(order.promisedDate)}
              {isOverdue ? ' · Terlambat' : ''}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{order.slaDueDate ? formatTime(order.slaDueDate) : ''}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Teknisi</Label>
            <p className="font-semibold">{order.assignedTechnician?.fullName || 'Belum di-assign'}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Recipient</Label>
            <p className="font-semibold">{(order as any).recipientStaff?.fullName || '—'}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Garansi</Label>
            <div className="flex items-center gap-1.5">
              <p className="font-semibold">{warrantyInfo.label}</p>
              {canEditWarranty && onEditOrderWarranty && (
                <button
                  type="button"
                  title="Ubah masa garansi"
                  onClick={onEditOrderWarranty}
                  className="text-gray-400 hover:text-primary-600 dark:hover:text-primary-400"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {warrantyInfo.sub ? <p className="text-xs text-gray-500 dark:text-gray-400">{warrantyInfo.sub}</p> : null}
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Outlet</Label>
            <p className="font-semibold">{order.branch?.name || '—'}</p>
          </div>
          <div>
            <Label className="text-sm text-gray-500 dark:text-gray-400">Gudang Service</Label>
            <p className="font-semibold">{(order as any).warehouse?.name || '—'}</p>
          </div>
        </div>
      </div>

      {/* ─── Section A1b: Asal Retur / Komplain ─── */}
      {isFollowUpOrder && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
          <div className="flex items-center gap-3 flex-wrap mb-4">
            <div className="p-2 bg-gradient-to-br from-amber-500 to-amber-600 rounded-lg">
              <Info className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">
              Asal Retur / Komplain
            </h2>
            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
              Lanjutan Komplain
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">SR Sebelumnya</Label>
              {parentOrder ? (
                <Link
                  to={`/service-orders/${parentOrder.id}`}
                  className="font-semibold text-primary-600 dark:text-primary-400 hover:underline block"
                >
                  {parentOrder.serviceNumber}
                </Link>
              ) : (
                <p className="font-semibold">—</p>
              )}
            </div>
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Invoice Sebelumnya</Label>
              {parentOrder?.invoiceNumber ? (
                <Link
                  to={`/service-orders/${parentOrder.id}`}
                  className="font-semibold font-mono text-sm text-primary-600 dark:text-primary-400 hover:underline block"
                >
                  {parentOrder.invoiceNumber}
                </Link>
              ) : (
                <p className="font-semibold">—</p>
              )}
            </div>
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">No. Retur</Label>
              {sourceReturn ? (
                <Link
                  to={`/service-returns/${sourceReturn.id}`}
                  className="font-semibold text-primary-600 dark:text-primary-400 hover:underline block"
                >
                  {sourceReturn.returnNumber}
                </Link>
              ) : (
                <p className="font-semibold">—</p>
              )}
              {sourceReturn && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {sourceReturn.returnType || '—'}
                  {sourceReturn.resolutionType ? ` · ${sourceReturn.resolutionType}` : ''}
                </p>
              )}
            </div>
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Keluhan</Label>
              <p className="text-sm">{sourceReturn?.customerComplaint || '—'}</p>
              {sourceReturn?.resolution && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Penyelesaian: {sourceReturn.resolution}
                </p>
              )}
            </div>
          </div>
          {parentOrder &&
            Array.isArray(parentOrder.statusHistory) &&
            parentOrder.statusHistory.length > 0 && (
              <div className="mt-4">
                <Label className="text-sm text-gray-500 dark:text-gray-400">
                  Progres SR Sebelumnya
                </Label>
                <div className="mt-2 space-y-2 border-l-2 border-gray-200 dark:border-gray-700 pl-3">
                  {parentOrder.statusHistory.map((entry: any, idx: number) => (
                    <div key={`${entry.id || entry.status || 'h'}-${idx}`} className="text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">
                          {STATUS_LABELS[String(entry.status || '').toLowerCase()] ||
                            entry.status}
                        </span>
                        <span className="text-gray-500 dark:text-gray-400">
                          {formatDateTime(entry.createdAt)}
                          {entry.createdAt ? `, ${formatTime(entry.createdAt)}` : ''}
                        </span>
                      </div>
                      {entry.notes && (
                        <div className="text-gray-600 dark:text-gray-400 mt-0.5">
                          {entry.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}

      {/* ─── Section A2: Customer + Perangkat ─── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-gradient-to-br from-primary-500 to-primary-600 rounded-lg">
              <UserIcon className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Informasi Customer</h2>
          </div>
          <div className="flex gap-6 flex-wrap">
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Nama</Label>
              <p className="font-semibold">{order.customerName}</p>
            </div>
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">No. HP</Label>
              <p className="font-semibold text-primary-600 dark:text-primary-400">{order.customerPhone}</p>
            </div>
            {order.customerSubdistrict && (
              <div>
                <Label className="text-sm text-gray-500 dark:text-gray-400">Kecamatan</Label>
                <p className="font-semibold">{order.customerSubdistrict}</p>
              </div>
            )}
            {(order as any).pickedUpBy && (
              <div>
                <Label className="text-sm text-gray-500 dark:text-gray-400">Pengambil</Label>
                <p className="font-semibold">{(order as any).pickedUpBy}</p>
              </div>
            )}
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Diterima oleh</Label>
              <p className="font-semibold">{(order as any).creator?.fullName || '—'}</p>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg">
              <Package className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Informasi Perangkat</h2>
          </div>
          <div className="flex gap-6 flex-wrap">
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Jenis</Label>
              <p className="font-semibold capitalize">{order.deviceType || '—'}</p>
            </div>
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Tipe Unit</Label>
              <p className="font-semibold">{order.deviceUnit || '—'}</p>
            </div>
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Serial</Label>
              <p className="font-semibold font-mono text-sm">{order.deviceSerial || '—'}</p>
            </div>
            {order.deviceColor && (
              <div>
                <Label className="text-sm text-gray-500 dark:text-gray-400">Warna</Label>
                <p className="font-semibold">{order.deviceColor}</p>
              </div>
            )}
            <div>
              <Label className="text-sm text-gray-500 dark:text-gray-400">Kunci layar</Label>
              {(order as any).deviceLockType && (order as any).deviceLockType !== 'none' ? (
                <p className="flex items-center gap-2">
                  <Badge variant="outline" className="border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                    Ada ({(LOCK_TYPE_LABELS as any)[(order as any).deviceLockType] || (order as any).deviceLockType})
                  </Badge>
                  {lockAction}
                </p>
              ) : (
                <p className="font-semibold text-gray-400 dark:text-gray-500">Tidak ada</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ─── Section A2b: Kelengkapan ─── */}
      {completenessItems.length > 0 && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-lg">
              <CheckCircle2 className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Kelengkapan</h2>
            <span className="text-sm text-gray-500 dark:text-gray-400">
              ({okCount}/{completenessItems.length} baik{issueCount > 0 ? ` · ${issueCount} bermasalah` : ''})
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {completenessItems.map((item: any, i: number) => {
              const itemStatus = compStatus(item);
              return (
                <div key={`${item.name}-${i}`} className="flex items-center gap-2 text-sm">
                  {itemStatus === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : itemStatus === 'issue' ? (
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-gray-300 dark:text-gray-600 shrink-0" />
                  )}
                  <span
                    className={
                      itemStatus === 'ok'
                        ? 'font-medium'
                        : itemStatus === 'issue'
                          ? 'font-medium text-red-700 dark:text-red-300'
                          : 'text-gray-400 dark:text-gray-500'
                    }
                  >
                    {item.name}
                  </span>
                  {itemStatus !== 'unchecked' && item.conditionNote && (
                    <span
                      className={`text-xs ${
                        itemStatus === 'issue'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      · {item.conditionNote}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── Section A3: Layanan & Barang ─── */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-gradient-to-br from-orange-500 to-orange-600 rounded-lg">
            <Info className="w-5 h-5 text-white" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Layanan & Barang</h2>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-gray-50 dark:bg-gray-950 border-b border-gray-100 dark:border-gray-800 text-sm font-bold text-gray-700 dark:text-gray-300">Layanan</div>
            <div className="p-2">
              {(order.layanan || []).length > 0 ? (
                <div>
                  {(order.layanan as any[]).map((l, li) => (
                    <div
                      key={l.id}
                      className="border-b border-dashed border-gray-100 dark:border-gray-800 last:border-b-0"
                    >
                      <div className="flex items-center gap-2 px-2 py-2">
                        <span className="font-semibold text-sm flex-1">{l.name}{(l.notes ? String(l.notes).split(',').map((t) => t.trim()).filter(Boolean) : []).map((t) => <span key={t} className="ml-2 rounded bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 text-[10px] font-normal text-amber-800 dark:text-amber-200">🏷 {t}</span>)}</span>
                        <span className="text-xs text-gray-600 dark:text-gray-400 font-mono whitespace-nowrap">
                          SLA {formatSLA(Number(l.slaHours))}
                        </span>
                        {layananEta[li] && (
                          <span className={`text-xs whitespace-nowrap ${isOverdue && !frozen ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-gray-500 dark:text-gray-400'}`}>
                            ETA {layananEta[li]}
                          </span>
                        )}
                        <span className="text-xs text-gray-600 dark:text-gray-400 whitespace-nowrap">
                          {formatCurrency(Number(l.estimatedCost || 0))}
                        </span>
                        {renderLayananActions?.(l, li)}
                      </div>
                      {/* IGDERP-137: final tag editor — Ready only */}
                      {renderLayananInlineEditor?.(l, li)}
                    </div>
                  ))}
                  <div className="flex items-center justify-end gap-2 px-2 py-2 border-t border-gray-100 dark:border-gray-800 text-sm">
                    <span className="text-gray-500 dark:text-gray-400 font-semibold">Total Layanan:</span>
                    <span className="font-extrabold text-primary-600 dark:text-primary-400">
                      {formatCurrency(
                        (order.layanan as any[]).reduce((s, l) => s + Number(l.estimatedCost || 0), 0),
                      )}
                    </span>
                  </div>
                  {leftActionPanel && status === 'in-progress' && !isCancelled && (
                    <div className="mt-2 border-t border-dashed border-gray-200 dark:border-gray-700 pt-2">
                      <p className="px-2 text-xs text-gray-400 dark:text-gray-500">Tambah layanan via menu Aksi Status.</p>
                    </div>
                  )}
                </div>
              ) : order.serviceType ? (
                <div className="flex items-center gap-2 px-2 py-2 border-b border-dashed border-gray-100 dark:border-gray-800">
                  <span className="font-semibold text-sm flex-1">{order.serviceType.name}</span>
                  <span className="text-xs text-gray-600 dark:text-gray-400 font-mono">SLA {formatSLA(Number(order.serviceType.slaHours))}</span>
                </div>
              ) : (
                <div className="p-2 text-sm text-gray-500 dark:text-gray-400">Belum ada layanan</div>
              )}
            </div>
          </div>
          <div className="border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-gray-50 dark:bg-gray-950 border-b border-gray-100 dark:border-gray-800 text-sm font-bold text-gray-700 dark:text-gray-300">
              Barang — faktur POS (No Service)
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-950 border-b border-gray-100 dark:border-gray-800">
                  <th className="text-left px-3 py-2 font-semibold">Barang</th>
                  <th className="text-left px-2 py-2 font-semibold">Gudang</th>
                  <th className="text-center px-2 py-2 font-semibold w-12">Qty</th>
                  <th className="text-right px-2 py-2 font-semibold w-24">Harga</th>
                  <th className="text-center px-2 py-2 font-semibold w-20">Garansi</th>
                  <th className="text-right px-2 py-2 font-semibold w-24">Subtotal</th>
                  {showPartActions && <th className="w-10"></th>}
                </tr>
              </thead>
              <tbody>
                {partRows.map((p) => (
                  <tr key={p.id} className="border-b border-gray-50">
                    <td className="px-3 py-2">
                      <p className="font-semibold">{p.product?.name || '—'}</p>
                    </td>
                    <td className="px-2 py-2">
                      <span className="rounded bg-blue-50 dark:bg-blue-950 px-1.5 py-0.5 text-[11px] text-blue-700 dark:text-blue-300 whitespace-nowrap">{p.warehouse?.name || '—'}</span>
                    </td>
                    <td className="text-center py-2">{Number(p.quantity)}</td>
                    <td className="text-right py-2">{compact(p.unitPrice)}</td>
                    <td className="text-center py-2 text-gray-600 dark:text-gray-400">
                      <div className="inline-flex items-center justify-center gap-1">
                        <span>{p.warrantyDays ? `${Number(p.warrantyDays)} hari` : '—'}</span>
                        {canEditWarranty && onEditPartWarranty && (
                          <button
                            type="button"
                            title="Ubah masa garansi barang"
                            onClick={() => onEditPartWarranty(p)}
                            className="text-gray-400 hover:text-primary-600 dark:hover:text-primary-400"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="text-right py-2 font-semibold">{compact(p.totalPrice)}</td>
                    {showPartActions && (
                      <td className="text-center py-2">
                        {renderPartActions?.(p)}
                      </td>
                    )}
                  </tr>
                ))}
                {partRows.length === 0 && (
                  <tr>
                    <td colSpan={showPartActions ? 7 : 6} className="px-3 py-4 text-center text-gray-400 dark:text-gray-500">
                      Belum ada barang
                    </td>
                  </tr>
                )}
              </tbody>
              {partRows.length > 0 && (
                <tfoot>
                  <tr className="bg-gray-50 dark:bg-gray-950">
                    <td colSpan={showPartActions ? 6 : 5} className="px-3 py-2 text-right font-bold">Subtotal:</td>
                    <td className="px-3 py-2 text-right font-extrabold text-primary-600 dark:text-primary-400">
                      {formatCurrency(subtotalParts)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
            {posFaktur && (
              <div className="mt-2 px-3 py-2 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg flex items-center gap-2 text-sm">
                <span className="text-gray-600 dark:text-gray-400">Faktur POS No Service:</span>
                <Link
                  to={`/sales/transactions/${posFaktur.id}`}
                  className="font-semibold text-green-700 dark:text-green-300 hover:underline"
                >
                  {posFaktur.transactionNumber}
                </Link>
                <span className="text-xs text-gray-500 dark:text-gray-400">({posFaktur.paymentStatus})</span>
                <div className="ml-auto flex gap-2">
                  {waFakturLink && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(waFakturLink, '_blank')}
                    >
                      Faktur WA
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      window.open(
                        `/service-orders/${order.id}/print?type=invoice&pos=${posFaktur.id}`,
                        '_blank',
                      )
                    }
                  >
                    <Printer className="w-4 h-4 mr-1" /> Cetak Faktur (Service + POS)
                  </Button>
                </div>
              </div>
            )}
            {isFollowUpOrder && !posFaktur && (
              <div className="mt-2 px-3 py-2 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg flex items-center gap-2 text-sm">
                <span className="text-gray-600 dark:text-gray-400">
                  Faktur SR Lanjutan —{' '}
                  {isPaid ? 'Lunas' : totalFee === 0 ? 'Garansi (Rp 0)' : 'Belum Lunas'}
                </span>
                <div className="ml-auto flex gap-2">
                  {waFakturLink && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(waFakturLink, '_blank')}
                    >
                      Faktur WA
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.open(`/service-orders/${order.id}/print?type=invoice`, '_blank')}
                  >
                    <Printer className="w-4 h-4 mr-1" /> Cetak Faktur SR Lanjutan
                  </Button>
                </div>
              </div>
            )}
            {/* IGDERP-171: paid service-only order — faktur actions without POS link */}
            {isPaid && !posFaktur && !isFollowUpOrder && (
              <div className="mt-2 px-3 py-2 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg flex items-center gap-2 text-sm">
                <span className="text-gray-600 dark:text-gray-400">Lunas — faktur siap dibagikan:</span>
                <div className="ml-auto flex gap-2">
                  {waFakturLink && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(waFakturLink, '_blank')}
                    >
                      Faktur WA
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.open(`/service-orders/${order.id}/print?type=invoice`, '_blank')}
                  >
                    <Printer className="w-4 h-4 mr-1" /> Cetak Faktur
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ─── Section A4: Dokumentasi per tahap ─── */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-gradient-to-br from-purple-500 to-purple-600 rounded-lg">
            <Camera className="w-5 h-5 text-white" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Dokumentasi</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(['intake', 'diagnosis', 'repair', 'completed'] as const).map((stage) => {
            const stagePhotos = ((order as any).photos || []).filter((ph: any) => ph.photoType === stage);
            const canUpload = stage === 'completed' ? !isCancelled : !frozen;
            const uploadSlot = canUpload ? renderPhotoUpload?.(stage) : null;
            return (
              <div key={stage} className="border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden">
                <div className="px-3 py-2 bg-gray-50 dark:bg-gray-950 border-b border-gray-100 dark:border-gray-800 text-sm font-bold text-gray-700 dark:text-gray-300 capitalize flex items-center justify-between">
                  {stage}
                  {uploadSlot}
                </div>
                <div className="p-2 grid grid-cols-3 gap-2">
                  {stagePhotos.length === 0 && <div className="col-span-3 p-2 text-xs text-gray-400 dark:text-gray-500">Belum ada foto</div>}
                  {stagePhotos.map((ph: any) => (
                    <a key={ph.id} href={ph.contentUrl || ph.photoUrl} target="_blank" rel="noreferrer" title={ph.description || stage}>
                      <img src={ph.contentUrl || ph.photoUrl} alt={`${stage} photo`} className="h-16 w-full object-cover rounded-md border border-gray-100 dark:border-gray-800" loading="lazy" />
                    </a>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="h-px bg-gray-100 dark:bg-gray-800 my-1" />

      {/* ─── Section B: Aksi + Timeline ─── */}
      <div className={leftActionPanel ? 'grid grid-cols-1 lg:grid-cols-3 gap-3' : ''}>
        {leftActionPanel}

        {/* Timeline */}
        <div className={`${leftActionPanel ? 'lg:col-span-2 ' : ''}bg-white dark:bg-gray-900 rounded-lg shadow-md p-6`}>
          <h3 className="text-lg font-semibold mb-6">Service Status Timeline</h3>
          <div className="space-y-6">
            {SR_FLOW.map((s, idx) => {
              const entries = historyByStage.get(s) || [];
              const entry = entries[0];
              const done = currentIndex > idx;
              const current = currentIndex === idx && !isCancelled;
              const skipped = currentIndex === -1 && !isCancelled;
              const label = STATUS_LABELS[s];
              return (
                <div key={s} className={`flex gap-4 ${((skipped && idx > 0) || (currentIndex >= 0 && idx > currentIndex)) ? 'opacity-60' : ''}`}>
                  <div className="flex flex-col items-center">
                    <StatusIcon done={done} current={current} />
                    {idx < SR_FLOW.length - 1 && <div className={`w-0.5 flex-1 mt-2 ${done ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'}`} />}
                  </div>
                  <div className="flex-1 pb-6">
                    <div className={`font-medium ${done ? 'text-green-700 dark:text-green-300' : current ? 'text-blue-700 dark:text-blue-300' : 'text-gray-400 dark:text-gray-500'}`}>
                      {label}
                    </div>
                    {entry ? (
                      <>
                        <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                          {formatDateTime(entry.createdAt)}, {formatTime(entry.createdAt)}
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          <span className="font-semibold">Oleh: </span>
                          {entry.changedByUser?.fullName || entry.changedByUser?.email || '—'}
                          {s === 'in-progress' && status === 'in-progress' && renderTimelineTechAction && (
                            <>
                              {' '}
                              {renderTimelineTechAction()}
                            </>
                          )}
                        </div>
                        {entry.notes && (
                          <div className="text-xs text-gray-600 dark:text-gray-400 mt-2 p-2 bg-gray-50 dark:bg-gray-950 rounded border border-gray-200 dark:border-gray-700">
                            <span className="font-semibold">Catatan: </span>
                            {entry.notes}
                          </div>
                        )}
                        {entries.slice(1).map((e: any) => e.notes && (
                          <div key={e.id} className="text-xs text-gray-600 dark:text-gray-400 mt-2 p-2 bg-gray-50 dark:bg-gray-950 rounded border border-gray-200 dark:border-gray-700">
                            <span className="font-semibold">Catatan: </span>
                            {e.notes}
                            <div className="text-gray-400 dark:text-gray-500 mt-1">
                              {formatDateTime(e.createdAt)}, {formatTime(e.createdAt)}
                              {e.changedByUser ? ` · ${e.changedByUser.fullName || e.changedByUser.email}` : ''}
                            </div>
                          </div>
                        ))}
                      </>
                    ) : (
                      !current && (
                        <div className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                          {s === 'qc' ? 'Pemeriksaan kualitas — siap diambil bila lolos' : s === 'ready' ? 'Selesai dikerjakan — siap diambil customer' : s === 'done' ? 'Sudah diambil / diserahkan ke customer' : ''}
                        </div>
                      )
                    )}
                    {current && (
                      <div className="text-sm text-blue-600 dark:text-blue-400 mt-1 font-medium">Current Status</div>
                    )}
                  </div>
                </div>
              );
            })}
            {status === 'ready-cancel' && (
              <div className="flex gap-4">
                <div className="flex flex-col items-center">
                  <Circle className="w-6 h-6 text-orange-500 dark:text-orange-400" />
                </div>
                <div className="flex-1">
                  <div className="font-medium text-orange-700 dark:text-orange-300">Ready Cancel — unit dikembalikan, menunggu diambil</div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {formatDateTime(order.readyAt)}, {formatTime(order.readyAt)}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    <span className="font-semibold">Oleh: </span>{historyByStage.get('ready-cancel')?.[0]?.changedByUser?.fullName || '—'}
                  </div>
                  {historyByStage.get('ready-cancel')?.[0]?.notes && (
                    <div className="text-xs text-gray-600 dark:text-gray-400 mt-2 p-2 bg-gray-50 dark:bg-gray-950 rounded border border-gray-200 dark:border-gray-700">
                      <span className="font-semibold">Catatan: </span>
                      {historyByStage.get('ready-cancel')?.[0]?.notes}
                    </div>
                  )}
                </div>
              </div>
            )}
            {isCancelled && (
              <div className="flex gap-4">
                <div className="flex flex-col items-center">
                  <Circle className="w-6 h-6 text-red-500 dark:text-red-400" />
                </div>
                <div className="flex-1">
                  <div className="font-medium text-red-700 dark:text-red-300">Cancel</div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {formatDateTime(order.cancelledAt)}, {formatTime(order.cancelledAt)}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    <span className="font-semibold">Oleh: </span>{historyByStage.get('cancelled')?.[0]?.changedByUser?.fullName || '—'}
                  </div>
                  {historyByStage.get('cancelled')?.[0]?.notes && (
                    <div className="text-xs text-gray-600 dark:text-gray-400 mt-2 p-2 bg-gray-50 dark:bg-gray-950 rounded border border-gray-200 dark:border-gray-700">
                      <span className="font-semibold">Catatan: </span>
                      {historyByStage.get('cancelled')?.[0]?.notes}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
