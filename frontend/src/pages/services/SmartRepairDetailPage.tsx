import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Pencil,
  Phone,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { FormSelect } from '@/components/ui/form-select';
import { toNullableNumber } from '@/utils/numberInput';
// IGDERP-387: termin at the SR payment step
import { paymentTermsService } from '../../services/payment-terms.service';
import { paymentMethodsService } from '../../services/payment-methods.service';
import TagCombobox from '@/components/services/TagCombobox';
import PatternPad from '@/components/services/PatternPad';
import QcModal from '@/components/services/QcModal';
import { LOCK_TYPE_LABELS } from '@/components/services/LockModal';
import ServiceOrderReadOnlyView from '@/components/services/ServiceOrderReadOnlyView';
import CameraCaptureDialog from '@/components/services/CameraCaptureDialog';
import { compressImage } from '@/lib/offline-db';
import {
  SR_FLOW,
  SR_NEXT_LABEL,
  STATUS_LABELS,
  formatSLA,
  getWhatsAppLink,
} from '@/components/services/smart-repair-constants';
import { serviceOrdersService } from '@/services/service-orders.service';
import { usePermissions } from '@/hooks/usePermissions';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import { formatCurrency } from '@/utils/format';

export default function SmartRepairDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();

  const canWork =
    hasPermission('action.service.smart_repair.work') ||
    hasPermission('action.service.edit');
  const canAssign =
    hasPermission('action.service.smart_repair.work') ||
    hasPermission('action.service.assign');
  const canEditPrice = hasPermission('service.price.edit');
  const canAdvanceStatus = canWork;
  const canQc = canWork;
  const canAddTime = canWork;
  const canCancel = canWork;
  const canFastClose = canWork;
  const canAssignTech = canAssign;
  const canManageLayanan = canWork;
  const canAddParts = canWork;
  const canRemoveParts = canWork;
  const canUploadPhotos = canWork;
  const canRevealLock = canWork;
  const canProcessPayment = canWork;
  const canVoidPayment = canWork;
  const canCreateReturn = hasPermission('service.return.create');

  const [openCancel, setOpenCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  // 05 Nov flow: fast-close pending -> done (CS banks data, zero charges)
  const [openFastClose, setOpenFastClose] = useState(false);
  const [fastCloseNotes, setFastCloseNotes] = useState('');
  const [fastClosePickedUp, setFastClosePickedUp] = useState('');
  const [openTeknisi, setOpenTeknisi] = useState(false);
  const [techId, setTechId] = useState('');
  const [openWaktu, setOpenWaktu] = useState(false);
  const [openTambahLayanan, setOpenTambahLayanan] = useState(false);
  const [layananModalPick, setLayananModalPick] = useState('');
  const [layananModalTags, setLayananModalTags] = useState<string[]>([]);
  const [waktuLayanan, setWaktuLayanan] = useState('');
  const [waktuAlasan, setWaktuAlasan] = useState('');
  const [waktuEstimasi, setWaktuEstimasi] = useState('');
  const [openBarang, setOpenBarang] = useState(false);
  const [barangSearch, setBarangSearch] = useState('');
  const [debouncedBarangSearch] = useDebouncedValue(barangSearch, SEARCH_DEBOUNCE_MS, (v) => v.trim().length < 2);
  const [barangRows, setBarangRows] = useState<any[]>([]);
  const [photoCameraStage, setPhotoCameraStage] = useState<string | null>(null);
  const [openBayar, setOpenBayar] = useState(false);
  // IGDERP-168: QC popup state
  const [openQc, setOpenQc] = useState(false);
  const [openOrderWarranty, setOpenOrderWarranty] = useState(false);
  const [orderWarrantyDays, setOrderWarrantyDays] = useState<number | null>(null);
  const [orderWarrantyReason, setOrderWarrantyReason] = useState('');
  const [warrantyPart, setWarrantyPart] = useState<any | null>(null);
  const [partWarrantyDays, setPartWarrantyDays] = useState<number | null>(null);
  // IGDERP-185: lock viewer state (reveal gated server-side, audit logged)
  const [openLockView, setOpenLockView] = useState(false);
  const [lockReveal, setLockReveal] = useState<{ lockType: string; value: string | null } | null>(null);
  const [showLockValue, setShowLockValue] = useState(false);
  const [lockLoading, setLockLoading] = useState(false);
  const [bayarAmount, setBayarAmount] = useState<number | null>(null);
  const [bayarMethod, setBayarMethod] = useState('cash');
  const [bayarRef, setBayarRef] = useState('');
  const [bayarPickedUp, setBayarPickedUp] = useState('');
  const [bayarTermId, setBayarTermId] = useState('');

  const { data: order, isLoading, error: orderError } = useQuery({
    queryKey: ['service-order', id],
    queryFn: () => serviceOrdersService.getById(id!),
    enabled: !!id,
  });

  // IGDERP-387 follow-up: no switch — options come straight from the master;
  // locked to Tunai when it grants this role no non-system term.
  const { data: allowedTerms = [] } = useQuery({
    queryKey: ['sr-allowed-terms'],
    queryFn: () => paymentTermsService.getAllowed(),
    enabled: openBayar && canProcessPayment,
  });
  const srTermOptions = (allowedTerms as any[]);
  const selectedSrTerm: any =
    srTermOptions.find((t) => t.id === bayarTermId) ??
    srTermOptions.find((t) => t.isSystem) ??
    null;
  const srCredit = !!selectedSrTerm && !selectedSrTerm.isSystem && Number(selectedSrTerm.days || 0) > 0;
  const srDueDate = srCredit
    ? new Date(Date.now() + Number(selectedSrTerm.days) * 86400000).toISOString().slice(0, 10)
    : '';

  // IGDERP-388d: payment options come from the payment_methods master
  // (surface service) — Tunai fallback when the list is empty.
  const { data: srPayMethods = [] } = useQuery({
    queryKey: ['sr-payment-methods'],
    queryFn: () => paymentMethodsService.getActive('service'),
    enabled: openBayar && canProcessPayment,
  });
  const srMethodOptions: Array<{ code: string; name: string }> =
    (srPayMethods as any[]).length
      ? (srPayMethods as any[])
      : [{ code: 'cash', name: 'Tunai' }];
  const srMethod = srMethodOptions.some((m) => m.code === bayarMethod)
    ? bayarMethod
    : srMethodOptions[0].code;

  // IGDERP-185: open viewer + fetch decrypted credential (audit line appears in timeline)
  const openLockViewer = () => {
    setLockReveal(null);
    setShowLockValue(false);
    setOpenLockView(true);
  };
  const handleRevealLock = async () => {
    setLockLoading(true);
    try {
      const res = await serviceOrdersService.revealLock(id!);
      setLockReveal(res);
      setShowLockValue(true);
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Tidak dapat membuka kunci');
    } finally {
      setLockLoading(false);
    }
  };
  const lockNodes: number[] =
    lockReveal && lockReveal.lockType === 'pattern' && lockReveal.value
      ? lockReveal.value
          .replace(/^pattern:/, '')
          .split('-')
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 8)
      : [];

  const authHeader = useCallback(
    () => ({ Authorization: 'Bearer ' + localStorage.getItem('access_token') }),
    [],
  );
  const fetchList = useCallback(
    async (path: string) => {
      const res = await fetch(path, { headers: authHeader() });
      if (!res.ok) return [];
      const json = await res.json();
      return Array.isArray(json) ? json : json.data || [];
    },
    [authHeader],
  );

  const { data: technicians = [] } = useQuery({
    queryKey: ['sr-technicians', order?.branchId || 'all'],
    queryFn: () =>
      fetchList(
        `/api/v1/users/technicians?branchId=${encodeURIComponent(order?.branchId || '')}`,
      ),
    enabled: !!order && openTeknisi && canAssignTech,
  });

  const { data: serviceTypes = [] } = useQuery({
    queryKey: ['sr-service-types'],
    queryFn: () => fetchList('/api/v1/service-types'),
    enabled: (openWaktu && canAddTime) || (openTambahLayanan && canManageLayanan),
  });

  // IGDERP-136 fix round: saran tag server (UpperFirst, cap 5) untuk modal tambah layanan
  const suggestTags = useCallback(
    async (qq: string) => {
      const rows = await fetchList('/api/v1/service-orders/tags/suggest?q=' + encodeURIComponent(qq) + '&take=5');
      return (rows as any[]).map((r) => String(r.name || '')).filter(Boolean);
    },
    [fetchList],
  );

  const { data: posFaktur = null } = useQuery({
    queryKey: ['sr-pos-faktur', id],
    queryFn: async () => {
      const list = await fetchList(`/api/v1/sales/transactions?serviceOrderId=${id}`);
      return (list as any[])[0] || null;
    },
    enabled: !!id && !!order,
  });

  const { data: barangResults = [], isFetching: barangFetching } = useQuery({
    queryKey: ['sr-barang-search', debouncedBarangSearch],
    queryFn: () =>
      fetchList(`/api/v1/pos/products?q=${encodeURIComponent(debouncedBarangSearch)}&limit=10`),
    enabled: openBarang && canAddParts && debouncedBarangSearch.trim().length >= 2,
  });

  // IGDERP-136 fix round: daftar gudang outlet utk pilihan gudang per-baris barang
  const { data: detailWarehouses = [] } = useQuery({
    queryKey: ['sr-detail-warehouses', order?.branchId || ''],
    queryFn: () => fetchList(`/api/v1/pos/warehouses?outletId=${encodeURIComponent(order?.branchId || '')}`),
    enabled: openBarang && canAddParts && Boolean(order?.branchId),
  });

  const statusMutation = useMutation({
    mutationFn: (payload: { status: string; notes?: string; pickedUpBy?: string }) =>
      serviceOrdersService.updateStatus(id!, payload),
    onSuccess: (_res, variables) => {
      toast.success(`Status berhasil diubah ke ${STATUS_LABELS[variables.status] || variables.status}`);
      setOpenCancel(false);
      setCancelReason('');
      setOpenFastClose(false);
      setFastCloseNotes('');
      setFastClosePickedUp('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal mengubah status'),
  });

  const teknisiMutation = useMutation({
    mutationFn: (technicianId: string) => serviceOrdersService.assignTechnician(id!, { technicianId }),
    onSuccess: () => {
      toast.success('Teknisi berhasil diubah');
      setOpenTeknisi(false);
      setTechId('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal mengubah teknisi'),
  });

  const addTimeMutation = useMutation({
    mutationFn: (payload: {
      serviceTypeId?: string;
      notes: string;
      newEstimatedAt: string;
    }) => serviceOrdersService.addTime(id!, payload),
    onSuccess: () => {
      toast.success('Waktu berhasil ditambahkan');
      setOpenWaktu(false);
      setWaktuAlasan('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal tambah waktu'),
  });

  const addPartsMutation = useMutation({
    mutationFn: (payload: { parts: any[] }) => serviceOrdersService.addParts(id!, payload),
    onSuccess: () => {
      toast.success('Barang berhasil ditambahkan');
      setOpenBarang(false);
      setBarangRows([]);
      setBarangSearch('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal tambah barang'),
  });

  const addLayananMutation = useMutation({
    mutationFn: (payload: { serviceTypeId: string; notes?: string }) =>
      serviceOrdersService.addLayanan(id!, payload),
    onSuccess: () => {
      toast.success('Layanan berhasil ditambahkan');
      setOpenTambahLayanan(false);
      setLayananModalPick('');
      setLayananModalTags([]);
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal tambah layanan'),
  });

  const removeLayananMutation = useMutation({
    mutationFn: (rowId: string) => serviceOrdersService.removeLayanan(id!, rowId),
    onSuccess: () => {
      toast.success('Layanan dihapus — tercatat di timeline');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal hapus layanan'),
  });

  // IGDERP-137: final tag mapping per row — Ready only
  const [editingTags, setEditingTags] = useState<{ id: string; tags: string[] } | null>(null);
  const tagsMutation = useMutation({
    mutationFn: ({ rowId, notes }: { rowId: string; notes: string }) =>
      serviceOrdersService.updateLayanan(id!, rowId, { notes }),
    onSuccess: () => {
      toast.success('Tag final tersimpan — tercatat di timeline');
      setEditingTags(null);
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal simpan tag'),
  });

  const removePartMutation = useMutation({
    mutationFn: (partId: string) => serviceOrdersService.removePart(id!, partId),
    onSuccess: () => {
      toast.success('Barang dihapus — stok dikembalikan ke gudang sumber');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal hapus barang'),
  });

  const paymentMutation = useMutation({
    mutationFn: (payload: { paymentMethod: string; amount: number; reference?: string; pickedUpBy?: string; paymentTermId?: string }) =>
      serviceOrdersService.processPayment(id!, payload),
    onSuccess: async () => {
      toast.success('Pembayaran tercatat');
      setOpenBayar(false); setBayarAmount(null); setBayarRef(''); setBayarPickedUp('');
      await queryClient.invalidateQueries({ queryKey: ['service-order', id] });
      await queryClient.invalidateQueries({ queryKey: ['sr-pos-faktur', id] });
      // IGDERP-171: faktur opens in a new tab (service + POS when cross-sold)
      try {
        const list = await fetchList(`/api/v1/sales/transactions?serviceOrderId=${id}`);
        const posId = (list as any[])[0]?.id;
        window.open(`/service-orders/${id}/print?type=invoice${posId ? `&pos=${posId}` : ''}`, '_blank');
      } catch {
        // popup blocked — user can still print from the faktur banner
      }
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal mencatat pembayaran'),
  });

  // IGDERP-171: void mistaken payment (approver role asserted server-side)
  const [openVoid, setOpenVoid] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const voidMutation = useMutation({
    mutationFn: (reason: string) => serviceOrdersService.voidPayment(id!, { reason }),
    onSuccess: () => {
      toast.success('Pembayaran di-void — order kembali ke Ready');
      setOpenVoid(false); setVoidReason('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
      queryClient.invalidateQueries({ queryKey: ['sr-pos-faktur', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal void pembayaran'),
  });

  const uploadPhotoMutation = useMutation({
    mutationFn: async ({ files, photoType }: { files: File[]; photoType: string }) => {
      const compressed = await Promise.all(
        files.map(async (file) => {
          const blob = await compressImage(file);
          if (blob === file) return file;
          return new File([blob], file.name || `foto-${Date.now()}.jpg`, {
            type: blob.type || 'image/jpeg',
          });
        }),
      );
      return serviceOrdersService.uploadPhotoFiles(id!, compressed, photoType);
    },
    onSuccess: (_res, vars) => {
      toast.success(`Foto ${vars.photoType} terunggah`);
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal mengunggah foto'),
  });

  const orderWarrantyMutation = useMutation({
    mutationFn: (payload: { warrantyDays: number; reason?: string }) =>
      serviceOrdersService.updateWarranty(id!, payload),
    onSuccess: () => {
      toast.success('Masa garansi order berhasil diubah');
      setOpenOrderWarranty(false);
      setOrderWarrantyDays(null);
      setOrderWarrantyReason('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal mengubah masa garansi order'),
  });

  const partWarrantyMutation = useMutation({
    mutationFn: ({ partId, warrantyDays }: { partId: string; warrantyDays: number }) =>
      serviceOrdersService.updatePartWarranty(id!, partId, warrantyDays),
    onSuccess: () => {
      toast.success('Masa garansi barang berhasil diubah');
      setWarrantyPart(null);
      setPartWarrantyDays(null);
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal mengubah masa garansi barang'),
  });

  if (isLoading) return <div className="p-10 text-center text-gray-500 dark:text-gray-400">Memuat…</div>;
  if (orderError) {
    const err: any = orderError;
    const forbidden = err?.response?.status === 403;
    const message =
      err?.response?.data?.message ||
      'Anda tidak memiliki akses untuk melihat service order ini';
    return (
      <div className="p-10 text-center">
        <p className="font-medium text-red-600 dark:text-red-400">
          {forbidden ? 'Akses ditolak' : 'Gagal memuat service order'}
        </p>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          {Array.isArray(message) ? message.join(', ') : message}
        </p>
      </div>
    );
  }
  if (!order) return <div className="p-10 text-center text-gray-500 dark:text-gray-400">Service order tidak ditemukan</div>;

  const status = String(order.status || 'pending').toLowerCase();
  const currentIndex = SR_FLOW.indexOf(status as any);
  const isCancelled = status === 'cancelled';
  const canEditWarranty =
    !['done', 'cancelled', 'ready-cancel'].includes(status) &&
    (canWork || canManageLayanan || canAddParts || canAdvanceStatus);

  const totalFee = Number(order.finalPrice ?? order.estimatedCost ?? 0) || 0;
  const paidSoFar = Number(order.downPayment || 0);
  const sisaBayar = Math.max(0, totalFee - paidSoFar);
  const isPaid = String(order.paymentStatus || '').toLowerCase() === 'paid' || (totalFee > 0 && sisaBayar <= 0);
  const waLink = getWhatsAppLink(order, status);

  const showNextStatus =
    canAdvanceStatus &&
    currentIndex >= 0 &&
    currentIndex < SR_FLOW.length - 1 &&
    !isCancelled &&
    status !== 'qc' &&
    status !== 'ready';
  const showQc = canQc && status === 'qc' && !isCancelled;
  const showAddTime = canAddTime && status === 'in-progress' && !isCancelled;
  const showAddLayanan = canManageLayanan && status === 'in-progress' && !isCancelled;
  const showAddBarang =
    canAddParts && (status === 'in-progress' || status === 'ready') && !isCancelled;
  const showBayar =
    canProcessPayment &&
    (status === 'ready' || status === 'done') &&
    !isCancelled &&
    !isPaid;
  const showVoid = canVoidPayment && status === 'done' && isPaid && !isCancelled;
  const showFastClose = canFastClose && status === 'pending' && !isCancelled;
  const showPickupClose = canAdvanceStatus && status === 'ready-cancel' && !isCancelled;
  const existingReturn = Array.isArray(order.serviceReturns)
    ? order.serviceReturns.find((ret: any) => ret?.status !== 'rejected')
    : null;
  const showCreateReturn =
    canCreateReturn && status === 'done' && !isCancelled && !existingReturn;
  const showExistingReturnLink = status === 'done' && !isCancelled && !!existingReturn;
  const showCancel =
    canCancel &&
    ['pending', 'diagnosed', 'in-progress', 'qc'].includes(status) &&
    !isCancelled;
  const hasActionableStatus = [
    showNextStatus,
    showQc,
    showAddTime,
    showAddLayanan,
    showAddBarang,
    showBayar,
    showVoid,
    showFastClose,
    showPickupClose,
    showCreateReturn,
    showExistingReturnLink,
    showCancel,
  ].some(Boolean);

  const handleCancel = () => {
    if (!cancelReason.trim()) {
      toast.error('Alasan pembatalan wajib diisi');
      return;
    }
    statusMutation.mutate({ status: 'cancelled', notes: cancelReason.trim() });
  };

  // 05 Nov flow: abort mid-service — device returned unfixed, awaiting pickup
  const handleReadyCancel = () => {
    if (!cancelReason.trim()) {
      toast.error('Alasan pembatalan wajib diisi');
      return;
    }
    statusMutation.mutate({ status: 'ready-cancel', notes: cancelReason.trim() });
  };

  // 05 Nov flow: fast-close at CS desk (zero charges enforced server-side)
  const handleFastClose = () => {
    if (!fastCloseNotes.trim()) {
      toast.error('Alasan penutupan wajib diisi');
      return;
    }
    if (!fastClosePickedUp.trim()) {
      toast.error('Nama pengambil wajib diisi');
      return;
    }
    statusMutation.mutate({ status: 'done', notes: fastCloseNotes.trim(), pickedUpBy: fastClosePickedUp.trim() });
  };

  // 05 Nov flow: aborted device picked up — closes ready-cancel
  const handlePickupClose = () => {
    statusMutation.mutate({ status: 'cancelled' });
  };

  const openTeknisiModal = () => {
    setTechId(order.assignedTechnician?.id || '');
    setOpenTeknisi(true);
  };

  return (
    <>
      <ServiceOrderReadOnlyView
        order={order}
        posFaktur={posFaktur}
        onBack={() => navigate('/services/smart-repair/queue')}
        subtitle="Smart Repair — Aksi Pengerjaan"
        lockAction={
          canRevealLock ? (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={openLockViewer}>
              Lihat
            </Button>
          ) : undefined
        }
        renderLayananActions={(l) => (
          <>
            {canManageLayanan && status === 'ready' && !isCancelled && (
              <button
                type="button"
                title="Edit tag final"
                onClick={() => setEditingTags({ id: l.id, tags: String(l.notes || '').split(',').map((t: string) => t.trim()).filter(Boolean) })}
              >
                <Pencil className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              </button>
            )}
            {canManageLayanan && status === 'in-progress' && !isCancelled && (order.layanan as any[]).length > 1 && (
              <button
                type="button"
                title="Hapus layanan"
                onClick={() => { if (window.confirm(`Hapus layanan ${l.name}? Tercatat di timeline.`)) removeLayananMutation.mutate(l.id); }}
              >
                <Trash2 className="h-4 w-4 text-red-500 dark:text-red-400" />
              </button>
            )}
          </>
        )}
        renderLayananInlineEditor={(l) =>
          canManageLayanan && editingTags && editingTags.id === l.id ? (
            <div className="px-2 pb-2">
              <TagCombobox value={editingTags.tags} onChange={(tags) => setEditingTags({ id: l.id, tags })} localSuggestions={[]} suggestRemote={suggestTags} placeholder="Tag final: Lcd, Baterai..." />
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={tagsMutation.isPending} onClick={() => tagsMutation.mutate({ rowId: l.id, notes: editingTags.tags.join(', ') })}>Simpan tag final</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditingTags(null)}>Batal</Button>
              </div>
            </div>
          ) : null
        }
        renderPartActions={
          canRemoveParts
            ? (p) => (
                <button
                  type="button"
                  title="Hapus barang (stok kembali ke gudang sumber)"
                  onClick={() => { if (window.confirm(`Hapus ${p.product?.name || 'barang'}? Stok dikembalikan ke ${p.warehouse?.name || 'gudang sumber'} dan tercatat di timeline.`)) removePartMutation.mutate(p.id); }}
                >
                  <Trash2 className="h-4 w-4 text-red-500 dark:text-red-400" />
                </button>
              )
            : undefined
        }
        renderPhotoUpload={
          canUploadPhotos
            ? (stage) => (
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline cursor-pointer"
                    onClick={() => setPhotoCameraStage(stage)}
                  >
                    + Foto
                  </button>
                  <label className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline cursor-pointer">
                    Upload file
                    <input
                      type="file" accept="image/*" multiple className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (files.length > 0) uploadPhotoMutation.mutate({ files, photoType: stage });
                      }}
                    />
                  </label>
                </span>
              )
            : undefined
        }
        leftActionPanel={
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-gray-400 dark:text-gray-500" /> Aksi Status
            </p>
            {/* IGDERP-136 bugfix: order batal = semua aksi nonaktif (dropdown disembunyikan) */}
            {!isCancelled && hasActionableStatus && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="w-full justify-between border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950 hover:bg-red-100 dark:hover:bg-red-950">
                    Aksi Status <span className="opacity-70">▾</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-64">
                  {showNextStatus && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => statusMutation.mutate({ status: SR_FLOW[currentIndex + 1] })}
                    >
                      {SR_NEXT_LABEL[SR_FLOW[currentIndex + 1]]}
                    </DropdownMenuItem>
                  )}
                  {/* IGDERP-168: QC runs through the popup (checklist + general checkup + note/row) */}
                  {showQc && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => setOpenQc(true)}
                    >
                      Pemeriksaan QC
                    </DropdownMenuItem>
                  )}
                  {showAddTime && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => {
                        setWaktuEstimasi(
                          order?.promisedDate
                            ? new Date(order.promisedDate).toISOString().slice(0, 16)
                            : '',
                        );
                        setWaktuAlasan('');
                        setWaktuLayanan('');
                        setOpenWaktu(true);
                      }}
                    >
                      Tambah Waktu
                    </DropdownMenuItem>
                  )}
                  {canAddTime && (!status || status !== 'in-progress') && (
                    <DropdownMenuItem disabled>
                      Tambah Waktu
                    </DropdownMenuItem>
                  )}
                  {showAddLayanan && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => { setLayananModalPick(''); setLayananModalTags([]); setOpenTambahLayanan(true); }}
                    >
                      Tambah Layanan
                    </DropdownMenuItem>
                  )}
                  {showAddBarang && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => {
                        setBarangRows([]);
                        setBarangSearch('');
                        setOpenBarang(true);
                      }}
                    >
                      Tambah Barang
                    </DropdownMenuItem>
                  )}
                  {showBayar && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => { setBayarAmount(sisaBayar); setBayarMethod('cash'); setBayarRef(''); setOpenBayar(true); }}
                    >
                      Terima Pembayaran {sisaBayar > 0 ? `(${formatCurrency(sisaBayar)})` : ''}
                    </DropdownMenuItem>
                  )}
                  {/* IGDERP-171: void mistaken payment — approver asserted server-side */}
                  {showVoid && (
                    <DropdownMenuItem
                      className="text-red-600 dark:text-red-400 font-semibold"
                      onClick={() => { setVoidReason(''); setOpenVoid(true); }}
                    >
                      Void pembayaran
                    </DropdownMenuItem>
                  )}
                  {showExistingReturnLink && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => navigate(`/service-returns/${existingReturn.id}`)}
                    >
                      Lihat Retur / Komplain ({existingReturn.returnNumber})
                    </DropdownMenuItem>
                  )}
                  {showCreateReturn && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => navigate(`/service-returns/new?serviceOrderId=${order.id || id}`)}
                    >
                      Buat Retur / Komplain
                    </DropdownMenuItem>
                  )}
                  {canAddParts && (!status || (status !== 'in-progress' && status !== 'ready')) && (
                    <DropdownMenuItem disabled>
                      Tambah Barang
                    </DropdownMenuItem>
                  )}
                  {/* 05 Nov flow: fast-close at CS desk (pending -> done) */}
                  {showFastClose && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={() => { setFastCloseNotes(''); setOpenFastClose(true); }}
                    >
                      Tutup Langsung (Done)
                    </DropdownMenuItem>
                  )}
                  {/* 05 Nov flow: aborted device picked up (ready-cancel -> cancelled) */}
                  {showPickupClose && (
                    <DropdownMenuItem
                      className="font-semibold"
                      onClick={handlePickupClose}
                    >
                      Unit Diambil — Tutup
                    </DropdownMenuItem>
                  )}
                  {/* IGDERP-204: cancel window receive → QC (QC counts as pre-ready) */}
                  {showCancel && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-red-600 dark:text-red-400 font-semibold"
                        onClick={() => setOpenCancel(true)}
                      >
                        Batal
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-4 flex items-center gap-2">
              <Phone className="w-3 h-3" />
              {waLink ? (
                <a href={waLink} target="_blank" rel="noreferrer" className="text-green-700 dark:text-green-300 font-semibold hover:underline">
                  {order.customerPhone} (WA)
                </a>
              ) : order.customerPhone}
            </p>
          </div>
        }
        renderTimelineTechAction={
          canAssignTech
            ? () => (
                <button
                  type="button"
                  onClick={openTeknisiModal}
                  className="text-primary-600 dark:text-primary-400 font-semibold hover:underline"
                >
                  Ubah teknisi
                </button>
              )
            : undefined
        }
        onEditOrderWarranty={
          canEditWarranty
            ? () => {
                setOrderWarrantyDays(Number(order.warrantyDays ?? 0));
                setOrderWarrantyReason('');
                setOpenOrderWarranty(true);
              }
            : undefined
        }
        onEditPartWarranty={
          canEditWarranty
            ? (part) => {
                setPartWarrantyDays(Number(part.warrantyDays ?? 0));
                setWarrantyPart(part);
              }
            : undefined
        }
      />

      {/* ─── Batal modal (alasan wajib) ─── */}
      <Dialog open={openCancel} onOpenChange={setOpenCancel}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-700 dark:text-red-300">Batal Service</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-sm text-gray-600 dark:text-gray-400">
              Alasan pembatalan <span className="text-red-500 dark:text-red-400">*</span>
            </Label>
            <Textarea
              rows={3}
              placeholder="cth: customer tidak jadi melakukan service"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenCancel(false)}>Kembali</Button>
            {/* 05 Nov flow: abort returns device unfixed (diagnosed/in-progress -> ready-cancel) */}
            {['diagnosed', 'in-progress'].includes(status ?? '') && (
              <Button className="bg-orange-600 hover:bg-orange-700" disabled={statusMutation.isPending} onClick={handleReadyCancel}>
                Batal — Unit Siap Diambil
              </Button>
            )}
            <Button className="bg-red-600 hover:bg-red-700" disabled={statusMutation.isPending} onClick={handleCancel}>
              Batalkan Service
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Fast-close modal (pending -> done, alasan wajib) ─── */}
      <Dialog open={openFastClose} onOpenChange={setOpenFastClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tutup Langsung</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 dark:text-gray-400">Customer menolak service di meja CS — data tetap dibank, tanpa barang dan jasa.</p>
          <div className="space-y-2">
            <Label className="text-sm text-gray-600 dark:text-gray-400">
              Alasan penutupan <span className="text-red-500 dark:text-red-400">*</span>
            </Label>
            <Textarea
              rows={3}
              placeholder="cth: customer tidak jadi service setelah info estimasi"
              value={fastCloseNotes}
              onChange={(e) => setFastCloseNotes(e.target.value)}
            />
            <Label className="text-sm text-gray-600 dark:text-gray-400">
              Nama pengambil <span className="text-red-500 dark:text-red-400">*</span>
            </Label>
            <Input
              placeholder="cth: nama customer / yang mengambil unit"
              value={fastClosePickedUp}
              onChange={(e) => setFastClosePickedUp(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenFastClose(false)}>Kembali</Button>
            <Button disabled={statusMutation.isPending} onClick={handleFastClose}>
              Tutup Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Ubah Teknisi modal ─── */}
      <Dialog open={openTeknisi} onOpenChange={setOpenTeknisi}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah Teknisi</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-sm text-gray-600 dark:text-gray-400">Teknisi</Label>
            <FormSelect value={techId} onValueChange={setTechId} className="w-full">
              <option value="">Pilih teknisi</option>
              {(technicians as any[]).map((t) => (
                <option key={t.id} value={t.id}>{t.fullName || t.email}</option>
              ))}
            </FormSelect>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenTeknisi(false)}>Kembali</Button>
            <Button
              disabled={!techId || teknisiMutation.isPending}
              onClick={() => teknisiMutation.mutate(techId)}
            >
              Ubah Teknisi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Tambah Waktu modal (IGDERP-134) ─── */}
      <Dialog open={openWaktu} onOpenChange={setOpenWaktu}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Waktu</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-sm text-gray-600 dark:text-gray-400">Layanan</Label>
              <FormSelect
                value={waktuLayanan}
                onValueChange={setWaktuLayanan} className="w-full"
              >
                <option value="">Pilih layanan</option>
                {((order?.layanan?.length
                  ? (order.layanan as any[]).map((l) => ({
                      id: l.serviceTypeId,
                      name: l.name,
                    }))
                  : (serviceTypes as any[]))).map((st: any) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div className="space-y-1">
              <Label className="text-sm text-gray-600 dark:text-gray-400">
                Alasan <span className="text-red-500 dark:text-red-400">*</span>
              </Label>
              <Textarea
                value={waktuAlasan}
                onChange={(e) => setWaktuAlasan(e.target.value)}
                placeholder="Alasan perpanjangan waktu"
                rows={3}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-sm text-gray-600 dark:text-gray-400">
                Estimasi Baru <span className="text-red-500 dark:text-red-400">*</span>
              </Label>
              <Input
                type="datetime-local"
                value={waktuEstimasi}
                onChange={(e) => setWaktuEstimasi(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenWaktu(false)}>Batal</Button>
            <Button
              disabled={
                !waktuAlasan.trim() ||
                !waktuEstimasi ||
                addTimeMutation.isPending
              }
              onClick={() =>
                addTimeMutation.mutate({
                  serviceTypeId: waktuLayanan || undefined,
                  notes: waktuAlasan.trim(),
                  newEstimatedAt: new Date(waktuEstimasi).toISOString(),
                })
              }
            >
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Tambah Barang modal (IGDERP-138) ─── */}
      <Dialog open={openBarang} onOpenChange={setOpenBarang}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Barang</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="relative">
              <Input
                value={barangSearch}
                onChange={(e) => setBarangSearch(e.target.value)}
                placeholder="Cari produk (nama/barcode)"
                data-caps="off"
              />
              {barangSearch.trim().length >= 2 && (barangSearch !== debouncedBarangSearch || barangFetching) && (
                <div className="absolute z-20 mt-1 w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg px-3 py-2 text-sm text-gray-500 dark:text-gray-400">
                  Mencari produk...
                </div>
              )}
              {barangSearch.length >= 2 && barangResults.length > 0 && !(barangSearch.trim().length >= 2 && (barangSearch !== debouncedBarangSearch || barangFetching)) && (
                <div className="absolute z-20 mt-1 w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg max-h-48 overflow-auto">
                  {(barangResults as any[]).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center justify-between gap-2"
                      onClick={() => {
                        setBarangRows((rows) => [
                          ...rows,
                          {
                            productId: p.id,
                            name: p.name || 'Produk',
                            quantity: 1,
                            price: toNullableNumber(p.sellingPrice ?? p.price),
                            warrantyDays: toNullableNumber(p.warrantyDays) ?? 90,
                            warehouseId: (order as any)?.warehouseId || '',
                          },
                        ]);
                        setBarangSearch('');
                      }}
                    >
                      <span className="text-sm font-medium">{p.name || p.sku}</span>
                      <span className="text-xs text-gray-500 dark:text-gray-400">{formatCurrency(p.sellingPrice || p.price || 0)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {barangRows.length > 0 && (
              <div className="border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs uppercase text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-950 border-b border-gray-100 dark:border-gray-800">
                      <th className="text-left px-3 py-2 font-semibold">Barang</th>
                      <th className="text-left px-2 py-2 font-semibold">Gudang</th>
                      <th className="text-center px-2 py-2 font-semibold w-16">Qty</th>
                      <th className="text-right px-2 py-2 font-semibold w-28">Harga</th>
                      <th className="text-center px-2 py-2 font-semibold w-24">Garansi (hari)</th>
                      <th className="text-right px-2 py-2 font-semibold w-28">Subtotal</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {barangRows.map((r, idx) => (
                      <tr key={idx} className="border-b border-gray-50">
                        <td className="px-3 py-2 font-medium">{r.name}</td>
                        <td className="px-2 py-2">
                          <FormSelect
                            value={r.warehouseId || ''}
                            onChange={(e) =>
                              setBarangRows((rows) =>
                                rows.map((x, i) => (i === idx ? { ...x, warehouseId: e.target.value } : x)),
                              )
                            }
                          >
                            <option value="">Pilih Gudang</option>
                            {(detailWarehouses as any[]).map((w: any) => (
                              <option key={w.id} value={w.id}>{w.name}</option>
                            ))}
                          </FormSelect>
                        </td>
                        <td className="text-center py-2">
                          <NumberInput
                            integer={true}
                            className="w-16 text-center"
                            placeholder="1"
                            value={toNullableNumber(r.quantity)}
                            onValueChange={(quantity) =>
                              setBarangRows((rows) =>
                                rows.map((x, i) => (i === idx ? { ...x, quantity } : x)),
                              )
                            }
                          />
                        </td>
                        <td className="text-right py-2">
                          <CurrencyInput
                            className="w-28 text-right"
                            placeholder="0"
                            disabled={!canEditPrice}
                            value={toNullableNumber(r.price)}
                            onValueChange={(price) =>
                              setBarangRows((rows) =>
                                rows.map((x, i) => (i === idx ? { ...x, price } : x)),
                              )
                            }
                          />
                        </td>
                        <td className="text-center py-2">
                          <NumberInput
                            integer={true}
                            className="w-20 text-center"
                            placeholder="90"
                            value={toNullableNumber(r.warrantyDays)}
                            onValueChange={(warrantyDays) =>
                              setBarangRows((rows) =>
                                rows.map((x, i) => (i === idx ? { ...x, warrantyDays } : x)),
                              )
                            }
                          />
                        </td>
                        <td className="text-right py-2 font-semibold">
                          {formatCurrency((Number(r.quantity) || 0) * (Number(r.price) || 0))}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            className="text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                            onClick={() => setBarangRows((rows) => rows.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-gray-50 dark:bg-gray-950">
                      <td colSpan={4} className="px-3 py-2 text-right font-bold">Subtotal:</td>
                      <td className="px-3 py-2 text-right font-extrabold text-primary-600 dark:text-primary-400">
                        {formatCurrency(
                          barangRows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(r.price) || 0), 0),
                        )}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenBarang(false)}>Batal</Button>
            <Button
              disabled={barangRows.length === 0 || addPartsMutation.isPending}
              onClick={() =>
                addPartsMutation.mutate({
                  parts: barangRows.map((r) => ({
                    productId: r.productId,
                    quantity: Math.max(1, Number(r.quantity) || 1),
                    unitCost: Number(r.price) || 0,
                    unitPrice: Number(r.price) || 0,
                    warrantyDays: Math.max(0, Number(r.warrantyDays) || 0),
                    warehouseId: r.warehouseId || undefined,
                  })),
                })
              }
            >
              Tambah
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openTambahLayanan} onOpenChange={setOpenTambahLayanan}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Layanan</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label><span className="text-red-500 dark:text-red-400">*</span> Layanan</Label>
              <FormSelect value={layananModalPick} onValueChange={setLayananModalPick} className="mt-1">
                <option value="">Pilih layanan</option>
                {(serviceTypes as any[])
                  .filter((st) => !(order.layanan as any[]).some((l) => l.serviceTypeId === st.id))
                  .map((st) => <option key={st.id} value={st.id}>{st.name} · SLA {formatSLA(Number(st.slaHours))}</option>)}
              </FormSelect>
            </div>
            <div>
              <Label>Tag / mapping kerusakan</Label>
              <div className="mt-1">
                <TagCombobox value={layananModalTags} onChange={setLayananModalTags} localSuggestions={[]} suggestRemote={suggestTags} placeholder="Mis. Lcd, Bootloop..." />
              </div>
            </div>
            {layananModalPick && (
              <div className="rounded-md border bg-muted p-2 text-xs">
                Estimasi selesai mengikuti total antrian SLA (dihitung dari Tgl Terima).
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenTambahLayanan(false)}>Batal</Button>
            <Button
              disabled={!layananModalPick || addLayananMutation.isPending}
              onClick={() => addLayananMutation.mutate({
                serviceTypeId: layananModalPick,
                notes: layananModalTags.join(', ') || undefined,
              })}
            >
              Tambah
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* IGDERP-185: lock viewer — reveal gated server-side (TC/HS/SPV), audit logged */}
      <Dialog open={openLockView} onOpenChange={setOpenLockView}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Kunci Layar Perangkat</DialogTitle>
          </DialogHeader>
          {!lockReveal ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Kunci tersimpan terenkripsi. Klik Lihat untuk membuka — tercatat di histori.</p>
              <Button onClick={handleRevealLock} disabled={lockLoading} className="w-full">
                {lockLoading ? 'Membuka...' : 'Lihat'}
              </Button>
            </div>
          ) : lockReveal.lockType === 'pattern' ? (
            <div className="space-y-2">
              <PatternPad value={lockNodes} readOnly />
              <p className="text-xs text-muted-foreground">Ikuti urutan angka untuk membuka HP customer · tercatat di histori</p>
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold text-muted-foreground">{(LOCK_TYPE_LABELS as any)[lockReveal.lockType] || lockReveal.lockType}</p>
              <p className="font-mono text-lg tracking-widest">
                {showLockValue ? lockReveal.value : '••••••'}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setShowLockValue((v) => !v)}>
                  {showLockValue ? 'Sembunyikan' : 'Lihat'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Tercatat di histori</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {/* IGDERP-168: QC popup — intake checklist + general checkup + note/row; pass → ready, fail → in-progress */}
      <QcModal
        open={openQc}
        onOpenChange={setOpenQc}
        items={((order as any)?.completenessItems || [])
          .map((x: any) => ({
            ...x,
            status: x.status || (x.checked ? 'ok' : 'unchecked'),
          }))
          .filter((x: any) => x.status === 'ok' || x.status === 'issue')
          .map((x: any) => ({
            name: x.name,
            conditionNote: x.conditionNote,
            status: x.status,
          }))}
        busy={statusMutation.isPending}
        onPass={(notes) => {
          setOpenQc(false);
          statusMutation.mutate({ status: 'ready', notes });
        }}
        onFail={(notes) => {
          setOpenQc(false);
          statusMutation.mutate({ status: 'in-progress', notes });
        }}
      />
      {/* IGDERP-171: void confirm — reason mandatory, approver asserted server-side */}
      <Dialog open={openVoid} onOpenChange={setOpenVoid}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Void Pembayaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Order kembali ke Ready dan pembayaran dibuka ulang untuk koreksi. Butuh peran approver.
            </p>
            <div><Label>Alasan void <span className="text-red-500 dark:text-red-400">*</span></Label><Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Mis. salah input metode…" className="mt-1" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenVoid(false)}>Batal</Button>
            <Button
              variant="destructive"
              disabled={!voidReason.trim() || voidMutation.isPending}
              onClick={() => voidMutation.mutate(voidReason.trim())}
            >
              Void
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={openBayar} onOpenChange={setOpenBayar}>
        <DialogContent>
          <DialogHeader><DialogTitle>Terima Pembayaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border bg-muted p-2 text-sm">
              Total {formatCurrency(totalFee)} · Sudah masuk {formatCurrency(paidSoFar)} · <b>Sisa {formatCurrency(sisaBayar)}</b>
            </div>
            <div>
              <Label>Termin</Label>
              <FormSelect
                value={selectedSrTerm?.id ?? ''}
                onChange={(e) => setBayarTermId(e.target.value)} className="mt-1"
                disabled={srTermOptions.length <= 1}
              >
                {srTermOptions.length === 0 && <option value="">Tunai</option>}
                {srTermOptions.map((term: any) => (
                  <option key={term.id} value={term.id}>{term.name}</option>
                ))}
              </FormSelect>
            </div>
            {srCredit ? (
              <div className="rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-2 text-sm">
                Kredit — jatuh tempo <b>{srDueDate}</b>. Nilai masuk piutang, tidak ada pembayaran tunai sekarang.
              </div>
            ) : (
              <>
                <div><Label>Nominal (Rp)</Label><CurrencyInput value={bayarAmount} onValueChange={setBayarAmount} placeholder="0" className="mt-1" /></div>
                <div><Label>Metode</Label><div className="mt-1 grid grid-cols-3 gap-2">{srMethodOptions.map(({ code: v, name: l }) => (<button key={v} type="button" onClick={() => setBayarMethod(v)} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${srMethod === v ? 'border-primary bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300' : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'}`}>{l}</button>))}</div></div>
                <div><Label>Referensi (opsional)</Label><Input value={bayarRef} onChange={(e) => setBayarRef(e.target.value)} placeholder="No. referensi transfer…" className="mt-1" data-caps="off" /></div>
              </>
            )}
            {(order as any)?.status === 'ready' && (
              <div>
                <Label>Nama pengambil <span className="text-red-500 dark:text-red-400">*</span></Label>
                <Input value={bayarPickedUp} onChange={(e) => setBayarPickedUp(e.target.value)} placeholder="Yang mengambil unit (wajib saat pelunasan)" className="mt-1" />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Pelunasan di status Ready langsung serah terima (Done).</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenBayar(false)}>Batal</Button>
            <Button
              disabled={
                paymentMutation.isPending ||
                (srCredit
                  ? (order as any)?.status === 'ready' && !bayarPickedUp.trim()
                  : bayarAmount === null || bayarAmount <= 0)
              }
              onClick={() => {
                if (srCredit) {
                  if ((order as any)?.status === 'ready' && !bayarPickedUp.trim()) {
                    toast.error('Nama pengambil wajib diisi saat serah terima');
                    return;
                  }
                  paymentMutation.mutate({
                    paymentMethod: 'credit' as any,
                    amount: 0,
                    paymentTermId: selectedSrTerm.id,
                    pickedUpBy: bayarPickedUp.trim() || undefined,
                  });
                  return;
                }
                const amount = bayarAmount;
                if (amount === null || amount <= 0) { toast.error('Nominal harus lebih dari 0'); return; }
                if (amount > sisaBayar) { toast.error(`Maksimal sisa pembayaran ${formatCurrency(sisaBayar)}`); return; }
                if ((order as any)?.status === 'ready' && amount >= sisaBayar && !bayarPickedUp.trim()) {
                  toast.error('Nama pengambil wajib diisi saat serah terima');
                  return;
                }
                paymentMutation.mutate({ paymentMethod: srMethod as any, amount, reference: bayarRef.trim() || undefined, pickedUpBy: bayarPickedUp.trim() || undefined });
              }}
            >
              Simpan Pembayaran
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openOrderWarranty} onOpenChange={setOpenOrderWarranty}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Ubah Masa Garansi</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Masa garansi (hari)</Label>
              <NumberInput
                integer
                min={0}
                className="mt-1 h-8 w-24"
                value={orderWarrantyDays}
                onValueChange={setOrderWarrantyDays}
              />
            </div>
            <div>
              <Label>Alasan</Label>
              <Textarea
                rows={2}
                className="mt-1"
                value={orderWarrantyReason}
                onChange={(e) => setOrderWarrantyReason(e.target.value)}
                placeholder="Alasan perubahan masa garansi (opsional)"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenOrderWarranty(false)}>Batal</Button>
            <Button
              disabled={
                orderWarrantyDays === null ||
                orderWarrantyDays < 0 ||
                orderWarrantyMutation.isPending
              }
              onClick={() =>
                orderWarrantyMutation.mutate({
                  warrantyDays: Number(orderWarrantyDays),
                  reason: orderWarrantyReason.trim() || undefined,
                })
              }
            >
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!warrantyPart}
        onOpenChange={(open) => {
          if (!open) {
            setWarrantyPart(null);
            setPartWarrantyDays(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Ubah Garansi Barang</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{warrantyPart?.product?.name || 'Barang'}</p>
            <div>
              <Label>Masa garansi (hari)</Label>
              <NumberInput
                integer
                min={0}
                className="mt-1 h-8 w-24"
                value={partWarrantyDays}
                onValueChange={setPartWarrantyDays}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setWarrantyPart(null);
                setPartWarrantyDays(null);
              }}
            >
              Batal
            </Button>
            <Button
              disabled={
                !warrantyPart ||
                partWarrantyDays === null ||
                partWarrantyDays < 0 ||
                partWarrantyMutation.isPending
              }
              onClick={() => {
                if (!warrantyPart || partWarrantyDays === null) return;
                partWarrantyMutation.mutate({
                  partId: warrantyPart.id,
                  warrantyDays: Number(partWarrantyDays),
                });
              }}
            >
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CameraCaptureDialog
        open={!!photoCameraStage}
        onOpenChange={(open) => {
          if (!open) setPhotoCameraStage(null);
        }}
        onCapture={(files) => {
          const stage = photoCameraStage;
          setPhotoCameraStage(null);
          if (stage && files.length > 0) {
            uploadPhotoMutation.mutate({ files, photoType: stage });
          }
        }}
      />
    </>
  );
}
