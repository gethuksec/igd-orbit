import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { Navigate, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import KecamatanSearch from '@/components/KecamatanSearch';
import { Camera, Check, Plus, Printer, Search, Save, Trash2, Upload, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { Label } from '@/components/ui/label';
import { FormSelect } from '@/components/ui/form-select';
import { CustomerSearchCombobox, CustomerPickerModal, QuickAddCustomerDialog, TextCombobox } from '@/components/shared';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Separator } from '@/components/ui/separator';
import { formatCurrency } from '@/utils/format';
import { toNullableNumber } from '@/utils/numberInput';
import { usePermissions } from '@/hooks/usePermissions';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import { serviceOrdersService } from '@/services/service-orders.service';
import { mandatoryRulesService } from '@/services/mandatory-rules.service';
import { colorsService } from '@/services/colors.service';
import { brandsService } from '@/services/brands.service';
import type { CompletenessItem, ServicePartItem, SmartRepairPayload } from '@/types/service';
// IGDERP-240: offline intake outbox + draft + master cache
import { posCatalogCache, serviceOutbox, serviceDraftStore, compressImage, provisionalServiceRef } from '@/lib/offline-db';
import { syncPendingIntakes } from '@/services/service-offline-sync.service';

interface ItemRow {
  id: string;
  productId: string;
  productSearch: string;
  productName: string;
  barcode: string;
  refCode: string;
  quantity: number | null;
  price: number;
  warrantyDays: number | null;
  total: number;
  available?: number | null;
  warehouseId?: string;
  warehouseName?: string;
}

const PHONE_RE = /^(\+62|0)[0-9]{9,12}$/;
const isoLocal = (date = new Date()) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};
const getApiErrorMessage = (err: any, fallback: string) => {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg || err?.message || fallback;
};

// Tag combobox pindah ke komponen shared (dipakai intake + detail tambah layanan)
import TagCombobox from '@/components/services/TagCombobox';
import LockModal, { LOCK_TYPE_LABELS, type LockType } from '@/components/services/LockModal';
import CameraCaptureDialog from '@/components/services/CameraCaptureDialog';

const completenessStatus = (item: CompletenessItem): 'ok' | 'issue' | 'unchecked' =>
  item.status ?? (item.checked ? 'ok' : 'unchecked');

function emptyRow(): ItemRow {
  return {
    id: crypto.randomUUID(), productId: '', productSearch: '', productName: '', barcode: '', refCode: '',
    quantity: 1, price: 0, warrantyDays: null, total: 0, available: null,
  };
}

function initialForm(outlet = '', warehouseId = '') {
  return {
    outlet, warehouseId, receivedDate: isoLocal(), promisedDate: isoLocal(new Date(Date.now() + 24 * 3600 * 1000)),
    customerId: '', customerName: '', customerPhone: '', customerSubdistrict: '',
    customerCity: '', customerProvince: '',
    deviceType: 'handphone',
    deviceUnit: '', deviceColor: '', deviceSerial: '', complaint: '',
    technicianId: '', recipientStaffId: '', downPayment: null as number | null, internalNotes: '',
    warrantyDays: 30 as number | null,
  };
}

export default function SmartRepairPage() {
  const { hasPermission, hasAnyPermission } = usePermissions();
  const canCreate = hasPermission('action.service.smart_repair.create');
  const canWork = hasPermission('action.service.smart_repair.work');
  const canQueueAll = hasAnyPermission([
    'action.service.smart_repair.queue_all',
    'service.order.view',
  ]);

  if (!canCreate && (canWork || canQueueAll)) {
    return <Navigate to="/services/smart-repair/queue" replace />;
  }

  return <SmartRepairIntake />;
}

function SmartRepairIntake() {
  const navigate = useNavigate();
  // IGDERP-187: price override gated — tier auto-fill is the default
  const { hasPermission } = usePermissions();
  const canEditPrice = hasPermission('service.price.edit');
  const [form, setForm] = useState(initialForm);
  const [customerSearch, setCustomerSearch] = useState('');
  const [estimasiAuto, setEstimasiAuto] = useState(true);
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<ItemRow[]>([]);
  const [selectedLayanan, setSelectedLayanan] = useState<string[]>([]);
  const [checklist, setChecklist] = useState<CompletenessItem[]>([]);
  const [openCustomer, setOpenCustomer] = useState(false);
  const [openCustomerPicker, setOpenCustomerPicker] = useState(false);
  const [openKelengkapan, setOpenKelengkapan] = useState(false);
  const [openLayanan, setOpenLayanan] = useState(false);
  const [openBarang, setOpenBarang] = useState(false);
  const [newCompleteness, setNewCompleteness] = useState({ name: '', conditionNote: '' });
  const [newLayanan, setNewLayanan] = useState('');
  const [productDraft, setProductDraft] = useState<any | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [productDraftQty, setProductDraftQty] = useState<number | null>(1);
  const [productDraftWarranty, setProductDraftWarranty] = useState<number | null>(null);
  const [barangWarehouseId, setBarangWarehouseId] = useState('');
  const [layananCost, setLayananCost] = useState<Record<string, number | null>>({});
  // IGDERP-187: customer tier drives layanan price auto-fill (satu device = satu nota)
  const [customerTierId, setCustomerTierId] = useState<string | null>(null);
  const [layananNotes, setLayananNotes] = useState<Record<string, string[]>>({});
  const [newLayananCost, setNewLayananCost] = useState<number | null>(null);
  // IGDERP-185: lock credential lives in a modal (entry row on the form)
  const [lockType, setLockType] = useState<LockType>('none');
  const [lockValue, setLockValue] = useState('');
  const [openLock, setOpenLock] = useState(false);
  const [newLayananTags, setNewLayananTags] = useState<string[]>([]);
  const [estimasiValue, setEstimasiValue] = useState('');
  const [estimasiManual, setEstimasiManual] = useState(false);
  const [openCamera, setOpenCamera] = useState(false);
  const [debouncedCustomerSearch] = useDebouncedValue(customerSearch, SEARCH_DEBOUNCE_MS, (v) => v.trim().length < 2);
  const [debouncedProductSearch] = useDebouncedValue(productSearch, SEARCH_DEBOUNCE_MS, (v) => v.trim().length < 2);

  // ── IGDERP-240: offline intake (queue + draft + auto-sync) ──
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  // Idempotency key for the in-progress intake — stable across retries, rotated after save/queue
  const intakeKeyRef = useRef(crypto.randomUUID());

  // Mandatory Rules: service tanggal_terima lock (mirrors POSTransaksi caps)
  const { data: capsData } = useQuery({
    queryKey: ['service-capabilities'],
    queryFn: () => mandatoryRulesService.resolve('service'),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    networkMode: 'always',
  });
  const enforced = !!capsData && !capsData.legacy && capsData.configured;
  const caps: Record<string, boolean> = capsData?.caps ?? {};
  const receivedDateLocked = enforced && !caps.tanggal_terima;
  const receivedDateLockedRef = useRef(receivedDateLocked);
  receivedDateLockedRef.current = receivedDateLocked;

  const refreshPending = useCallback(async () => {
    try {
      setPendingCount(await serviceOutbox.count());
    } catch {
      // IndexedDB unavailable — outbox disabled
    }
  }, []);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await syncPendingIntakes();
      if (res.synced === 0 && res.failed === 0) {
        toast.info('Tidak ada antrean offline');
      } else {
        toast.success(`${res.synced} tersinkron` + (res.failed ? `, ${res.failed} butuh review` : ''));
        if (res.remapped.length) navigate(`/services/smart-repair/${res.remapped[res.remapped.length - 1].orderId}`);
      }
    } catch {
      toast.error('Sync gagal — coba lagi');
    }
    setSyncing(false);
    refreshPending();
  }, [refreshPending, navigate]);

  // Heartbeat for stuck states (same find as PoS): after an offline reload
  // some browsers never fire `online`. Reconcile every 15s while pending exists.
  const intakeSyncingRef = useRef(false);
  useEffect(() => {
    if (pendingCount === 0) return;
    const t = setInterval(async () => {
      if (!navigator.onLine || intakeSyncingRef.current) return;
      intakeSyncingRef.current = true;
      try {
        const res = await syncPendingIntakes();
        if (res.synced > 0) {
          toast.success(`${res.synced} intake offline tersinkron`);
          if (res.remapped.length) navigate(`/services/smart-repair/${res.remapped[res.remapped.length - 1].orderId}`);
        }
        if (res.failed > 0) toast.warning(`${res.failed} intake butuh review`);
        if (res.synced > 0 || res.failed > 0) refreshPending();
      } catch {
        // next tick retries
      }
      intakeSyncingRef.current = false;
    }, 15000);
    return () => clearInterval(t);
  }, [pendingCount, refreshPending, navigate]);

  useEffect(() => {
    refreshPending();
    const goOnline = async () => {
      setIsOnline(true);
      const res = await syncPendingIntakes().catch(() => null);
      if (res) {
        if (res.synced > 0) {
          toast.success(`${res.synced} intake offline tersinkron`);
          navigate(`/services/smart-repair/${res.remapped[res.remapped.length - 1].orderId}`);
        }
        if (res.failed > 0) toast.warning(`${res.failed} intake butuh review`);
        refreshPending();
      }
    };
    const goOffline = () => {
      setIsOnline(false);
      toast.warning('Offline — intake akan diantre, terkirim otomatis saat online');
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [refreshPending, navigate]);

  // Restore only an explicit F3 draft; normal page entry starts blank.
  useEffect(() => {
    serviceDraftStore.loadManual().then((d) => {
      if (!d) return;
      // Locked: force today; unlocked: preserve the operator's chosen Tgl Terima.
      setForm((f) => ({
        ...f,
        ...d.form,
        receivedDate: receivedDateLockedRef.current
          ? isoLocal()
          : d.form?.receivedDate || isoLocal(),
      }));
      setRows(d.rows || []);
      setSelectedLayanan(d.selectedLayanan || []);
      setChecklist(d.checklist || []);
      setLayananCost(d.layananCost || {});
      setLayananNotes(d.layananNotes || {});
      if (d.photoBlobs?.length) setDocFiles(d.photoBlobs as unknown as File[]);
    });
  }, []);

  useEffect(() => {
    if (!receivedDateLocked) return;
    setForm((f) => ({ ...f, receivedDate: isoLocal() }));
  }, [receivedDateLocked]);

  const authHeader = useCallback(() => ({ Authorization: 'Bearer ' + localStorage.getItem('access_token') }), []);
  // IGDERP-240: masters fall back to IndexedDB cache when offline (max 7 hari)
  const fetchList = useCallback(async (path: string) => {
    const cacheKey = 'sr:' + path;
    try {
      const res = await fetch(path, { headers: authHeader() });
      if (!res.ok) {
        let message = 'HTTP ' + res.status;
        try {
          const body = await res.json();
          const rawMessage = body?.message || body?.error;
          if (Array.isArray(rawMessage)) message = rawMessage.join(', ');
          else if (rawMessage) message = String(rawMessage);
        } catch {
          // ignore non-json error body
        }
        const err: any = new Error(message);
        err.response = { status: res.status, data: { message } };
        throw err;
      }
      const json = await res.json();
      const rows = Array.isArray(json) ? json : json.data || [];
      posCatalogCache.set(cacheKey, rows);
      return rows;
    } catch (err: any) {
      if (err?.response) throw err;
      const cached = await posCatalogCache.get<any[]>(cacheKey, 7 * 24 * 3600 * 1000);
      return cached || [];
    }
  }, [authHeader]);

  const {
    data: branches = [],
    isLoading: branchesLoading,
    error: branchesError,
  } = useQuery({
    queryKey: ['smart-repair', 'branches'],
    queryFn: async () => {
      const rows = await fetchList('/api/v1/pos/branches');
      return (Array.isArray(rows) ? rows : []).filter((b: any) => b?.type !== 'NON_SALES');
    },
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['smart-repair', 'warehouses', form.outlet], enabled: Boolean(form.outlet),
    queryFn: () => fetchList('/api/v1/pos/warehouses?outletId=' + encodeURIComponent(form.outlet) + '&usage=sr'),
  });
  const { data: technicians = [] } = useQuery({
    queryKey: ['smart-repair', 'technicians', form.outlet], enabled: Boolean(form.outlet),
    queryFn: () => fetchList('/api/v1/users/technicians?branchId=' + encodeURIComponent(form.outlet)),
  });
  // IGDERP-393: Recipient staff picker (jabatan-flagged, usage=sr, client SR spec)
  const { data: recipientStaff = [] } = useQuery({
    queryKey: ['smart-repair', 'recipient-staff', form.outlet], enabled: Boolean(form.outlet),
    queryFn: () => fetchList('/api/v1/users/staff-picker?branchId=' + encodeURIComponent(form.outlet) + '&usage=sr'),
  });
  // IGDERP-393: autofill Recipient with the logged-in staffer when eligible (client Q3)
  useEffect(() => {
    if (form.recipientStaffId) return;
    let selfId = '';
    try {
      selfId = JSON.parse(localStorage.getItem('user') || 'null')?.id || '';
    } catch {
      return;
    }
    if (selfId && (recipientStaff as any[]).some((s: any) => s.id === selfId)) {
      setForm((f) => (f.recipientStaffId ? f : { ...f, recipientStaffId: selfId }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientStaff]);
  const { data: layananList = [] } = useQuery({ queryKey: ['smart-repair', 'layanan-master'], queryFn: () => fetchList('/api/v1/service-types') });
  const { data: customerResults = [], isFetching: customerFetching } = useQuery({
    queryKey: ['smart-repair', 'customers', debouncedCustomerSearch], enabled: debouncedCustomerSearch.trim().length >= 2,
    queryFn: () => fetchList('/api/v1/pos/customers?q=' + encodeURIComponent(debouncedCustomerSearch) + '&limit=10'),
  });
  const { data: productResults = [], isFetching: productFetching } = useQuery({
    queryKey: ['smart-repair', 'products', debouncedProductSearch, barangWarehouseId], enabled: openBarang && debouncedProductSearch.trim().length >= 2 && Boolean(barangWarehouseId),
    queryFn: () => fetchList('/api/v1/pos/products?q=' + encodeURIComponent(debouncedProductSearch) + '&limit=10' + (barangWarehouseId ? '&warehouseId=' + encodeURIComponent(barangWarehouseId) : '')),
  });
  const { data: checkpointsMaster = [] } = useQuery({ queryKey: ['smart-repair', 'checkpoints'], queryFn: () => fetchList('/api/v1/service-checkpoints/active') });
  // IGDERP-169: device types strictly from master (no free "lainnya")
  const { data: deviceTypesMaster = [] } = useQuery({ queryKey: ['smart-repair', 'device-types'], queryFn: () => fetchList('/api/v1/device-types/active') });
  const {
    data: colorsRes,
    error: colorsError,
  } = useQuery({ queryKey: ['smart-repair', 'colors'], queryFn: () => colorsService.getAll({ status: 'active', limit: 100 }) });
  const {
    data: brandsRes,
    error: brandsError,
  } = useQuery({ queryKey: ['smart-repair', 'brands'], queryFn: () => brandsService.getAll({ limit: 100 }) });
  const colorNames = useMemo(() => Array.from(new Set(((colorsRes as any)?.data || []).map((c: any) => c.name).filter(Boolean))) as string[], [colorsRes]);
  const brandNames = useMemo(() => Array.from(new Set(((brandsRes as any)?.data || []).map((b: any) => b.name).filter(Boolean))) as string[], [brandsRes]);
  const suggestDeviceUnit = useCallback(
    async (q: string) => serviceOrdersService.suggestDeviceUnits(q, 20),
    [],
  );
  const docUrls = useMemo(() => docFiles.map((f) => URL.createObjectURL(f)), [docFiles]);
  const addDocFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    try {
      const compressed = await Promise.all(
        files.map(async (file) => {
          const blob = await compressImage(file);
          if (blob === file) return file;
          return new File([blob], file.name || `foto-${Date.now()}.jpg`, {
            type: blob.type || 'image/jpeg',
          });
        }),
      );
      setDocFiles((current) => [...current, ...compressed]);
    } catch {
      setDocFiles((current) => [...current, ...files]);
    }
  }, []);

  useEffect(() => {
    if (branches.length === 1 && !form.outlet) setForm((f) => ({ ...f, outlet: branches[0].id }));
  }, [branches, form.outlet]);

  // Kelengkapan: seed rows from master checkpoints (preserve checked state on refetch)
  useEffect(() => {
    const cps = checkpointsMaster as any[];
    if (!cps.length) return;
    setChecklist((items) => {
      if (!items.length) return cps.map((cp) => ({ checkpointId: cp.id, name: cp.name, checked: false, status: 'unchecked' as const, conditionNote: '' }));
      const known = new Set(items.map((i) => i.checkpointId || i.name));
      const extra = cps.filter((cp) => !known.has(cp.id) && !known.has(cp.name)).map((cp) => ({ checkpointId: cp.id, name: cp.name, checked: false, status: 'unchecked' as const, conditionNote: '' }));
      return extra.length ? [...items, ...extra] : items;
    });
  }, [checkpointsMaster]);

  // Estimasi Selesai: Tgl Terima + total antrian SLA, unless CS edited it manually
  useEffect(() => {
    if (!estimasiAuto || !form.receivedDate || !selectedLayanan.length || !(layananList as any[]).length) return;
    const picked = (layananList as any[]).filter((l) => selectedLayanan.includes(l.id));
    if (!picked.length) return;
    const totalSla = picked.reduce((sum, l) => sum + Number(l.slaHours || 0), 0);
    setForm((f) => ({ ...f, promisedDate: isoLocal(new Date(new Date(f.receivedDate).getTime() + totalSla * 3600 * 1000)) }));
  }, [selectedLayanan, layananList, form.receivedDate, estimasiAuto]);

  const setF = (patch: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...patch }));
  const layananPicked = useMemo(() => selectedLayanan.map((id) => (layananList as any[]).find((l) => l.id === id)).filter(Boolean), [layananList, selectedLayanan]);
  // IGDERP-187: effective tier (registered customer only — walk-in uses base price)
  const effectiveTierId = form.customerId ? customerTierId : null;
  const tierPriceOf = (st: any) => {
    const raw = effectiveTierId ? (st?.tierPricing as any)?.[effectiveTierId] : undefined;
    const n = Number(raw);
    return raw != null && Number.isFinite(n) && n > 0 ? n : Number(st?.basePrice || 0);
  };
  const { data: customerTiers = [] } = useQuery({
    queryKey: ['smart-repair', 'customer-tiers'],
    queryFn: () => fetchList('/api/v1/customers/tiers'),
  });
  const tierName = useMemo(() => (effectiveTierId ? (customerTiers as any[]).find((t: any) => t.id === effectiveTierId)?.name || null : null), [effectiveTierId, customerTiers]);
  const allTags = useMemo(() => Array.from(new Set(Object.values(layananNotes).flat())), [layananNotes]);
  const suggestTags = useCallback(async (qq: string) => {
    const rows = await fetchList('/api/v1/service-orders/tags/suggest?q=' + encodeURIComponent(qq) + '&take=5');
    return (rows as any[]).map((r) => String(r.name || '')).filter(Boolean);
  }, [fetchList]);
  // Estimasi antrian: baris UTAMA dulu, baris berikut menumpuk setelahnya (received + ΣSLA s.d. baris itu)
  const cumulativeTimes = useMemo(() => {
    if (!form.receivedDate) return selectedLayanan.map(() => '—');
    let t = new Date(form.receivedDate).getTime();
    return layananPicked.map((l: any) => { t += Number(l?.slaHours || 0) * 3600 * 1000; return new Date(t).toLocaleString('id-ID'); });
  }, [form.receivedDate, layananPicked]);
  const partsRows = rows.filter((r) => r.productId);
  const totalParts = partsRows.reduce((sum, r) => sum + r.total, 0);
  const layananTotal = selectedLayanan.reduce((sum, id) => sum + Number(layananCost[id] || 0), 0);
  const estimatedAuto = layananTotal + totalParts;
  const estimasiEfektif = estimasiManual ? Number(estimasiValue || 0) : estimatedAuto;
  const downPayment = Number(form.downPayment || 0);
  const remaining = Math.max(estimasiEfektif - downPayment, 0);

  const saveMutation = useMutation({
    mutationFn: ({ payload }: { payload: SmartRepairPayload; print?: boolean }) =>
      serviceOrdersService.createSmartRepair(payload),
    onSuccess: async (res, vars) => {
      // IGDERP-136 fix round: dokumentasi intake ikut tersimpan (sebelumnya preview lokal saja)
      const orderId = res?.id;
      // #1: print Tanda Terima in a new tab before navigating to the detail page
      if (vars.print && orderId) {
        window.open(`/service-orders/${orderId}/print?type=quotation`, '_blank');
      }
      if (orderId && docFiles.length > 0) {
        try {
          const uploadFiles = await Promise.all(
            docFiles.map(async (file) => {
              const blob = await compressImage(file);
              if (blob === file) return file;
              return new File([blob], file.name || `foto-${Date.now()}.jpg`, {
                type: blob.type || 'image/jpeg',
              });
            }),
          );
          await serviceOrdersService.uploadPhotoFiles(orderId, uploadFiles, 'intake');
          toast.success(`Dokumentasi (${docFiles.length} foto) tersimpan di tahap Intake`);
        } catch {
          toast.warning('Order tersimpan, tapi dokumentasi gagal diupload — tambah manual di detail');
        }
        setDocFiles([]);
      }
      // IGDERP-240: rotate idempotency key + drop the local draft
      intakeKeyRef.current = crypto.randomUUID();
      serviceDraftStore.clear();
      toast.success('Service order berhasil disimpan');
      navigate(orderId ? `/services/smart-repair/${orderId}` : '/services/smart-repair/queue');
    },
    onError: (err: any, vars) => {
      const payload = vars?.payload;
      // IGDERP-240: network died mid-request — queue instead of losing the intake
      // (server dedupes by clientMutationId if the POST actually landed)
      if (err && !err.response && payload) {
        queueOfflineIntake(payload);
        return;
      }
      toast.error(err.response?.data?.message || 'Gagal menyimpan service order');
    },
  });

  const resetIntakeForm = () => {
    const outlet = form.outlet;
    const warehouseId = form.warehouseId;
    setForm(initialForm(outlet, warehouseId));
    setCustomerSearch('');
    setEstimasiAuto(true);
    setRows([]);
    setSelectedLayanan([]);
    setChecklist([]);
    setOpenCustomer(false);
    setOpenKelengkapan(false);
    setOpenLayanan(false);
    setOpenBarang(false);
    setNewCompleteness({ name: '', conditionNote: '' });
    setNewLayanan('');
    setProductDraft(null);
    setProductSearch('');
    setProductDraftQty(1);
    setProductDraftWarranty(null);
    setBarangWarehouseId('');
    setLayananCost({});
    setLayananNotes({});
    setDocFiles([]);
    setNewLayananCost(null);
    setNewLayananTags([]);
    setLockType('none');
    setLockValue('');
    setOpenLock(false);
    setEstimasiManual(false);
    setEstimasiValue('');
    setCustomerTierId(null);
    intakeKeyRef.current = crypto.randomUUID();
    serviceDraftStore.clear();
  };

  // IGDERP-240: queue an offline intake (photos compressed into the outbox record)
  const queueOfflineIntake = async (payload: SmartRepairPayload | undefined) => {
    if (!payload) return;
    try {
      const photoBlobs = await Promise.all(docFiles.map((f) => compressImage(f)));
      await serviceOutbox.add({
        clientMutationId: intakeKeyRef.current,
        payload,
        photoBlobs,
        provisionalRef: provisionalServiceRef(),
        createdAt: Date.now(),
        attempts: 0,
        status: 'pending',
      });
    } catch {
      toast.error('Gagal antre — IndexedDB tidak tersedia, jangan tutup halaman');
      return;
    }
    refreshPending();
    resetIntakeForm();
    toast.success('Offline — intake masuk antrean, terkirim otomatis saat online');
  };

  const handleOutletChange = (outlet: string) => { if (form.technicianId) toast.warning('Outlet berubah — Teknisi direset, pilih ulang'); setF({ outlet, warehouseId: '', technicianId: '', recipientStaffId: '' }); setRows([]); setBarangWarehouseId(''); setProductDraft(null); setProductSearch(''); };
  const handleWarehouseChange = (warehouseId: string) => { setF({ warehouseId }); setRows([]); setBarangWarehouseId(warehouseId); setProductDraft(null); setProductSearch(''); };
  const handleSave = async (print = false) => {
    if (!form.outlet) return toast.error('Outlet wajib dipilih');
    if (!form.warehouseId) return toast.error('Gudang wajib dipilih');
    if (!form.customerName.trim()) return toast.error('Pelanggan wajib diisi');
    if (!PHONE_RE.test(form.customerPhone.trim())) return toast.error('No. HP pelanggan tidak valid');
    if (!form.complaint.trim()) return toast.error('Vonis wajib diisi');
    if (!selectedLayanan.length) return toast.error('Minimal satu layanan wajib dipilih');
    const zeroCostId = selectedLayanan.find((id) => !(Number(layananCost[id]) > 0));
    if (zeroCostId) return toast.error('Biaya ' + ((layananList as any[]).find((l) => l.id === zeroCostId)?.name || 'layanan') + ' wajib diisi');
    const invalidQtyRow = partsRows.find((r) => {
      const qty = toNullableNumber(r.quantity);
      return qty === null || qty < 1;
    });
    if (invalidQtyRow) return toast.error('Qty barang ' + (invalidQtyRow.productName || '') + ' minimal 1');
    if (!form.technicianId) return toast.error('Teknisi wajib dipilih');
    if (!form.deviceUnit.trim()) return toast.error('Tipe Unit wajib diisi');
    if (lockType !== 'none' && !lockValue) return toast.error('Kunci layar belum diisi');
    if (!estimasiEfektif) return toast.error('Estimasi biaya wajib diisi');
    if (estimasiEfektif < estimatedAuto) return toast.error('Estimasi tidak boleh di bawah total layanan + barang');
    const parts: ServicePartItem[] = partsRows.map((r) => ({ productId: r.productId, quantity: Number(r.quantity), unitPrice: r.price, purchaseType: 'internal', warrantyDays: toNullableNumber(r.warrantyDays) ?? 0, warehouseId: r.warehouseId }));
    const payload: SmartRepairPayload = {
      clientMutationId: intakeKeyRef.current,
      branchId: form.outlet, warehouseId: form.warehouseId, customerId: form.customerId || undefined,
      customerName: form.customerName.trim(), customerPhone: form.customerPhone.trim(), customerSubdistrict: form.customerSubdistrict || undefined,
      deviceType: form.deviceType, deviceUnit: form.deviceUnit || undefined, deviceColor: form.deviceColor || undefined,
      deviceSerial: form.deviceSerial || undefined, deviceCondition: form.complaint, complaint: form.complaint,
      serviceSubType: 'quick', assignedTechnicianId: form.technicianId || undefined, recipientStaffId: form.recipientStaffId || undefined, layananIds: selectedLayanan,
      layananItems: selectedLayanan.map((id) => ({ serviceTypeId: id, estimatedCost: toNullableNumber(layananCost[id]) ?? 0, notes: (layananNotes[id] || []).join(', ') || undefined })),
      receivedDate: new Date(
        receivedDateLocked ? isoLocal() : (form.receivedDate || isoLocal()),
      ).toISOString(),
      promisedDate: form.promisedDate ? new Date(form.promisedDate).toISOString() : undefined,
      estimatedCost: estimasiEfektif, finalPrice: estimasiEfektif, downPayment: downPayment || undefined, warrantyDays: Math.max(0, toNullableNumber(form.warrantyDays) ?? 30),
      deviceLockType: lockType, devicePassword: lockValue || undefined,
      taxPpn: false, taxIncPpn: false, taxPph22: false, taxPph23: false,
      parts: parts.length ? parts : undefined, completenessItems: checklist, internalNotes: form.internalNotes || undefined,
    };
    // IGDERP-240: offline → queue intake with compressed photos (server dedupes on sync)
    if (!navigator.onLine) {
      await queueOfflineIntake(payload);
      return;
    }
    saveMutation.mutate({ payload, print });
  };

  useHotkeys('f2', (e) => { e.preventDefault(); handleSave(); }, { enableOnFormTags: true });
  // IGDERP-240: F3 = explicit manual draft (only saved draft restored on entry)
  useHotkeys('f3', (e) => {
    e.preventDefault();
    serviceDraftStore.save({
      key: 'current',
      source: 'manual',
      form, rows, selectedLayanan, checklist,
      layananCost: Object.fromEntries(
        Object.entries(layananCost).filter((entry): entry is [string, number] => entry[1] !== null),
      ),
      layananNotes,
      photoBlobs: [...docFiles],
      savedAt: Date.now(),
    }).then(() => toast.success('Draf tersimpan lokal — lanjutkan kapan saja'))
      .catch(() => toast.error('Gagal menyimpan draf'));
  }, { enableOnFormTags: true });
  useHotkeys('f5', (e) => { e.preventDefault(); window.location.reload(); }, { enableOnFormTags: true });

  const chooseCustomer = (customer: any) => {
    setF({
      customerId: customer.id,
      customerName: customer.name || customer.fullName || '',
      customerPhone: customer.phone || '',
      customerSubdistrict: customer.subdistrict || '',
      customerCity: customer.city || '',
      customerProvince: customer.province || '',
    });
    setCustomerTierId(customer.tierId || null); // IGDERP-187: tier-keyed price auto-fill
    setCustomerSearch(customer.name || customer.fullName || '');
  };
  const addCompleteness = () => {
    if (!newCompleteness.name.trim()) return toast.error('Nama kelengkapan wajib diisi');
    setChecklist((items) => [...items, { name: newCompleteness.name.trim(), checked: false, status: 'unchecked' as const, conditionNote: newCompleteness.conditionNote }]);
    setNewCompleteness({ name: '', conditionNote: '' }); setOpenKelengkapan(false);
  };
  const toggleCompletenessStatus = (index: number, next: 'ok' | 'issue') => {
    setChecklist((items) => items.map((x, i) => {
      if (i !== index) return x;
      const status = completenessStatus(x) === next ? 'unchecked' : next;
      return { ...x, status, checked: status === 'ok' };
    }));
  };
  const okCount = checklist.filter((x) => completenessStatus(x) === 'ok').length;
  const issueCount = checklist.filter((x) => completenessStatus(x) === 'issue').length;
  const addLayanan = () => {
    if (!newLayanan || selectedLayanan.includes(newLayanan)) return toast.error('Pilih layanan yang belum ditambahkan');
    setSelectedLayanan((items) => [...items, newLayanan]);
    setLayananCost((costs) => ({ ...costs, [newLayanan]: toNullableNumber(newLayananCost) }));
    if (newLayananTags.length) setLayananNotes((notes) => ({ ...notes, [newLayanan]: newLayananTags }));
    setNewLayanan(''); setNewLayananCost(null); setNewLayananTags([]); setOpenLayanan(false);
  };
  const selectProduct = (product: any) => { setProductDraft(product); setProductSearch(product.name || ''); setProductDraftQty(1); setProductDraftWarranty(null); };
  const addProduct = () => {
    if (!productDraft) return toast.error('Pilih produk terlebih dahulu');
    if (!barangWarehouseId) return toast.error('Pilih Gudang barang terlebih dahulu');
    if (!productDraftQty || productDraftQty < 1) return toast.error('Qty minimal 1');
    if (productDraft.available != null && productDraftQty > Number(productDraft.available)) return toast.error('Qty melebihi stok tersedia');
    const price = Number(productDraft.sellingPrice || productDraft.price || 0);
    setRows((items) => [...items, { ...emptyRow(), productId: productDraft.id, productName: productDraft.name, productSearch: productDraft.name, barcode: productDraft.barcode || '', refCode: productDraft.sku || '', quantity: productDraftQty, price, warrantyDays: productDraftWarranty ?? 0, total: productDraftQty * price, available: productDraft.available, warehouseId: barangWarehouseId, warehouseName: (warehouses as any[]).find((w: any) => w.id === barangWarehouseId)?.name || 'Gudang' }]);
    setProductDraft(null); setProductSearch(''); setOpenBarang(false);
  };
  const updateRow = (index: number, patch: Partial<ItemRow>) => setRows((items) => items.map((row, i) => {
    if (i !== index) return row;
    const next = { ...row, ...patch };
    return { ...next, total: (next.quantity ?? 0) * (next.price ?? 0) };
  }));

  const referenceErrors = Array.from(
    new Set(
      [
        colorsError &&
          `Warna: ${getApiErrorMessage(colorsError, 'gagal memuat data referensi warna')}`,
        brandsError &&
          `Merek: ${getApiErrorMessage(brandsError, 'gagal memuat data referensi merek')}`,
      ].filter((message): message is string => Boolean(message)),
    ),
  );

  if (!branchesLoading && branchesError) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-gray-50 p-6 dark:bg-gray-950">
        <div
          role="alert"
          className="max-w-md rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-700 shadow-sm dark:border-red-800 dark:bg-red-950 dark:text-red-200"
        >
          Gagal memuat daftar outlet: {getApiErrorMessage(branchesError, 'Akses ditolak.')}
        </div>
      </div>
    );
  }

  if (!branchesLoading && branches.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-gray-50 p-6 dark:bg-gray-950">
        <div className="max-w-md rounded-lg border border-gray-200 bg-white px-4 py-3 text-center text-sm text-gray-700 shadow-sm dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          Akun Anda tidak memiliki cabang kontrak aktif (outlet).
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-gray-50 dark:bg-gray-950">
      <div className="sticky top-0 z-30 border-b bg-gray-50/95 dark:bg-gray-950/95 px-4 py-3 backdrop-blur">
        <div className="flex items-end justify-between">
          <div><h1 className="text-xl font-medium text-gray-900 dark:text-gray-100">Smart Repair</h1><p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Pencatatan servis — satu halaman, tanpa tab</p></div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="border-primary text-primary" onClick={() => handleSave(false)} disabled={saveMutation.isPending}><Save className="h-4 w-4" /> Simpan <span className="text-muted-foreground">F2</span></Button>
            <Button variant="outline" size="sm" className="border-primary text-primary" onClick={() => handleSave(true)} disabled={saveMutation.isPending}><Printer className="h-4 w-4" /> Simpan &amp; Cetak</Button>
          </div>
        </div>
      </div>
      {referenceErrors.length > 0 && (
        <div
          role="alert"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          Sebagian data referensi gagal dimuat: {referenceErrors.join('; ')}
        </div>
      )}
      {/* IGDERP-240: offline mode + pending-queue banners */}
      {!isOnline && (
        <div className="border-b border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-950 px-4 py-2 text-center text-sm text-yellow-800 dark:text-yellow-200">
          Mode offline — intake akan diantre beserta foto, terkirim otomatis saat online.
        </div>
      )}
      {pendingCount > 0 && (
        <div className="flex items-center justify-center gap-3 border-b border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 px-4 py-2 text-center text-sm text-blue-800 dark:text-blue-200">
          <span>{pendingCount} intake offline menunggu sync</span>
          <Button size="sm" variant="outline" onClick={handleSyncNow} disabled={syncing || !isOnline}>
            {syncing ? 'Syncing…' : 'Sync sekarang'}
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <Card><CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div><Label><span className="text-red-500 dark:text-red-400">*</span> Outlet</Label><FormSelect value={form.outlet} onValueChange={handleOutletChange} disabled={branches.length === 1} className="mt-1"><option value="">Pilih Outlet</option>{branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</FormSelect></div>
          <div><Label><span className="text-red-500 dark:text-red-400">*</span> Gudang</Label><FormSelect value={form.warehouseId} onValueChange={handleWarehouseChange} disabled={!form.outlet} className="mt-1"><option value="">Pilih Gudang</option>{warehouses.map((w: any) => <option key={w.id} value={w.id} disabled={!!w.hasActiveOpname}>{w.name}{w.hasActiveOpname ? ` · opname ${w.activeOpnameNumber || 'berjalan'}` : ''}</option>)}</FormSelect></div>
          <div><Label>Tgl Terima{receivedDateLocked ? ' (terkunci hari ini)' : ''}</Label><Input type="datetime-local" value={form.receivedDate} onChange={(e) => setF({ receivedDate: e.target.value })} disabled={receivedDateLocked} title={receivedDateLocked ? 'Terisi otomatis — tanggal & jam hari ini' : undefined} className="mt-1" /></div>
          <div><Label>Estimasi Selesai <span className="text-muted-foreground">(auto)</span></Label><Input type="datetime-local" value={form.promisedDate} onChange={(e) => { setEstimasiAuto(false); setF({ promisedDate: e.target.value }); }} className="mt-1" /></div>
          <p className="text-xs text-muted-foreground lg:col-span-4">Estimasi selesai = antrian SLA (utama dulu, berikut menumpuk) — tetap bisa diubah manual.</p>
        </CardContent></Card>

        <Card><CardContent className="p-4">
          <div className="mb-3 flex items-end gap-2"><div className="min-w-0 flex-1"><Label><span className="text-red-500 dark:text-red-400">*</span> Pelanggan</Label><CustomerSearchCombobox value={customerSearch || form.customerName} onChange={(value) => { setCustomerSearch(value); setF({ customerName: value }); }} customers={customerResults as any[]} onSelect={chooseCustomer} placeholder="Cari pelanggan..." loading={customerSearch.trim().length >= 2 && (customerSearch !== debouncedCustomerSearch || customerFetching)} className="mt-1" /></div><Button type="button" variant="outline" size="sm" className="shrink-0 border-primary text-primary" onClick={() => setOpenCustomer(true)}><Plus className="h-4 w-4" /> Tambah</Button><Button type="button" variant="outline" size="sm" className="h-9 shrink-0 px-2" onClick={() => setOpenCustomerPicker(true)} title="Daftar Pelanggan" aria-label="Daftar Pelanggan"><Users className="h-4 w-4" /></Button>{tierName && <span className="shrink-0 text-xs text-muted-foreground">Tier: {tierName}</span>}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><Label><span className="text-red-500 dark:text-red-400">*</span> No. HP</Label><Input value={form.customerPhone} onChange={(e) => setF({ customerPhone: e.target.value })} data-caps="off" className="mt-1" /><p className="mt-1 text-xs text-muted-foreground">Format: 08… atau +62… — dicek saat simpan.</p></div><div><Label><span className="text-red-500 dark:text-red-400">*</span> Kecamatan</Label><KecamatanSearch value={form.customerSubdistrict} onChange={(customerSubdistrict) => setF({ customerSubdistrict, ...(customerSubdistrict.trim().toUpperCase() === 'LAIN-LAIN' || !customerSubdistrict ? { customerCity: '', customerProvince: '' } : {}) })} onPick={(hit) => setF({ customerSubdistrict: hit.kecamatan, customerCity: hit.kabupaten, customerProvince: hit.provinsi })} scope="nasional" city={form.customerCity} province={form.customerProvince} placeholder="Pilih kecamatan" className="mt-1" /></div></div>
        </CardContent></Card>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card><CardContent className="p-4"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><Label><span className="text-red-500 dark:text-red-400">*</span> Jenis Perangkat</Label><FormSelect value={form.deviceType} onValueChange={(deviceType) => setF({ deviceType })} className="mt-1">{(deviceTypesMaster as any[]).map((d: any) => <option key={d.id} value={d.code}>{d.name}</option>)}{!(deviceTypesMaster as any[]).some((d: any) => d.code === form.deviceType) && form.deviceType && <option value={form.deviceType}>{form.deviceType}</option>}</FormSelect></div><div><Label><span className="text-red-500 dark:text-red-400">*</span> Tipe Unit</Label><TextCombobox value={form.deviceUnit} onChange={(deviceUnit) => setF({ deviceUnit })} suggestFn={suggestDeviceUnit} suggestions={brandNames} placeholder="Samsung A54 / iPhone 13..." inputClassName="mt-1" /></div><div><Label>Serial Number</Label><Input value={form.deviceSerial} onChange={(e) => setF({ deviceSerial: e.target.value })} data-caps="off" className="mt-1" /></div><div><Label>Warna</Label><TextCombobox value={form.deviceColor} onChange={(deviceColor) => setF({ deviceColor })} suggestions={colorNames} placeholder="Hitam..." inputClassName="mt-1" /></div></div><div className="mt-3"><Label><span className="text-red-500 dark:text-red-400">*</span> Vonis</Label><Textarea value={form.complaint} onChange={(e) => setF({ complaint: e.target.value })} className="mt-1 min-h-20" /></div><div className="mt-3"><Label>Catatan Internal (khusus tim — tampil di timeline)</Label><Textarea value={form.internalNotes} onChange={(e) => setF({ internalNotes: e.target.value })} placeholder="Mis. customer minta ganti ori, confirmed via WA…" className="mt-1 min-h-16" /></div><div className="mt-3 flex items-center gap-2"><Label>Masa garansi servis</Label><NumberInput integer={true} value={toNullableNumber(form.warrantyDays)} onValueChange={(warrantyDays) => setF({ warrantyDays })} className="h-8 w-20" /><span className="text-xs text-muted-foreground">hari (berlaku sejak serah terima)</span></div><div className="mt-3 flex items-center gap-2"><Label>Kunci layar</Label>{lockType !== 'none' ? <span className="text-xs text-muted-foreground">Ada ({LOCK_TYPE_LABELS[lockType]})</span> : <span className="text-xs text-muted-foreground">Tidak ada</span>}<Button variant="outline" size="sm" onClick={() => setOpenLock(true)}>{lockType !== 'none' ? 'Ubah' : 'Isi'}</Button></div></CardContent></Card>
          <Card><CardHeader className="pb-3"><CardTitle className="text-sm">Dokumentasi (foto awal)</CardTitle><p className="text-xs text-muted-foreground">Wadah upload — kompres &lt;1MB + thumbnail</p></CardHeader><CardContent><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Button type="button" variant="outline" className="flex h-20 cursor-pointer items-center justify-center border-dashed" onClick={() => setOpenCamera(true)}><Camera className="mr-2 h-4 w-4" /> Foto langsung</Button><Button variant="outline" className="flex h-20 cursor-pointer items-center justify-center border-dashed"><label className="flex cursor-pointer items-center"><Upload className="mr-2 h-4 w-4" /> Upload file<input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addDocFiles(Array.from(e.target.files || [])); e.target.value = ''; }} /></label></Button></div>{docFiles.length > 0 && <><p className="mt-3 text-xs font-medium">Preview ({docFiles.length})</p><div className="mt-2 grid grid-cols-4 gap-2">{docUrls.map((url, i) => <div key={i} className="relative h-16 overflow-hidden rounded-md border bg-muted"><img src={url} alt={docFiles[i]?.name || `foto-${i + 1}`} className="h-full w-full object-cover" /><button type="button" onClick={() => setDocFiles((files) => files.filter((_, x) => x !== i))} className="absolute right-0.5 top-0.5 rounded bg-black/60 p-0.5"><X className="h-3 w-3 text-white" /></button></div>)}</div></>}<div className="mt-3 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-2 text-xs text-amber-800 dark:text-amber-200">⚠ Belum ada foto — disarankan 2 (kondisi luar &amp; kerusakan). Bisa simpan dulu, tambah kemudian.</div></CardContent></Card>
        </div>

        <Card><CardHeader className="flex-row items-center justify-between space-y-0 pb-3"><CardTitle className="text-sm">✓ Kelengkapan <span className="font-normal text-muted-foreground">({okCount}/{checklist.length} baik{issueCount > 0 ? ` · ${issueCount} bermasalah` : ''})</span></CardTitle><Button variant="outline" size="sm" className="border-primary text-primary" onClick={() => setOpenKelengkapan(true)}><Plus className="h-4 w-4" /> Tambah</Button></CardHeader><CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">{checklist.map((item, index) => {
          const status = completenessStatus(item);
          return (
            <div key={`${item.name}-${index}`} className="flex min-h-7 items-center gap-2">
              <div className="flex shrink-0 items-center gap-1">
                <Button type="button" variant="outline" size="sm" aria-label={`${item.name} baik`} title="Baik" onClick={() => toggleCompletenessStatus(index, 'ok')} className={`h-7 w-7 shrink-0 p-0 ${status === 'ok' ? 'border-green-500 bg-green-100 text-green-700 hover:bg-green-100 dark:border-green-700 dark:bg-green-950 dark:text-green-300' : 'text-muted-foreground'}`}><Check className="h-3.5 w-3.5" /></Button>
                <Button type="button" variant="outline" size="sm" aria-label={`${item.name} bermasalah`} title="Bermasalah" onClick={() => toggleCompletenessStatus(index, 'issue')} className={`h-7 w-7 shrink-0 p-0 ${status === 'issue' ? 'border-red-500 bg-red-100 text-red-700 hover:bg-red-100 dark:border-red-700 dark:bg-red-950 dark:text-red-300' : 'text-muted-foreground'}`}><X className="h-3.5 w-3.5" /></Button>
              </div>
              <span className="w-28 shrink-0 break-words text-sm">{item.name}</span>
              {status === 'issue' && (
                <TextCombobox
                  value={item.conditionNote || ''}
                  onChange={(conditionNote) => setChecklist((items) => items.map((x, i) => i === index ? { ...x, conditionNote } : x))}
                  suggestions={['Belum Cek']}
                  placeholder="Belum Cek / detail kerusakan..."
                  inputClassName="h-7 flex-1 text-xs"
                />
              )}
              {status === 'ok' && <Input value={item.conditionNote || ''} onChange={(e) => setChecklist((items) => items.map((x, i) => i === index ? { ...x, conditionNote: e.target.value } : x))} placeholder="Kondisi..." className="h-7 text-xs" />}
              {!item.checkpointId && <button type="button" onClick={() => setChecklist((items) => items.filter((_, i) => i !== index))}><X className="h-4 w-4 text-red-500 dark:text-red-400" /></button>}
            </div>
          );
        })}</CardContent></Card>

        <Card><CardHeader className="flex-row items-start justify-between space-y-0 pb-3"><div><CardTitle className="text-sm">Daftar Layanan</CardTitle><p className="text-xs text-muted-foreground">Baris pertama = layanan utama (masuk Kerusakan &amp; faktur service)</p></div><Button variant="outline" size="sm" className="border-primary text-primary" onClick={() => setOpenLayanan(true)}><Plus className="h-4 w-4" /> Tambah</Button></CardHeader><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Layanan</TableHead><TableHead className="w-28">SLA</TableHead><TableHead className="w-44">Estimasi</TableHead><TableHead className="w-32 text-right">Biaya</TableHead><TableHead className="w-20 text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>{layananPicked.map((l: any, index) => <TableRow key={l.id}><TableCell><div className="flex items-center gap-2"><FormSelect value={l.id} onValueChange={(id) => setSelectedLayanan((items) => items.map((x) => x === l.id ? id : x))} className="max-w-xs"><option value={l.id}>{l.name}</option>{(layananList as any[]).filter((x) => !selectedLayanan.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</FormSelect>{index === 0 && <span className="text-[10px] font-medium text-muted-foreground">UTAMA</span>}</div><div className="mt-1 max-w-xs"><TagCombobox value={layananNotes[l.id] || []} onChange={(tags) => setLayananNotes((notes) => ({ ...notes, [l.id]: tags }))} localSuggestions={allTags} suggestRemote={suggestTags} placeholder="Tag: bagian yang rusak..." /></div></TableCell><TableCell><span className="font-mono text-xs text-muted-foreground">{Number(l.slaHours)}h</span>{Number((l as any).durationHours || 0) > 0 && <span className="ml-1 font-mono text-xs text-muted-foreground">Durasi {Number((l as any).durationHours)}h</span>}</TableCell><TableCell className="font-mono text-xs">{cumulativeTimes[index] || '—'}</TableCell><TableCell className="text-right"><CurrencyInput value={toNullableNumber(layananCost[l.id])} onValueChange={(n) => setLayananCost((costs) => ({ ...costs, [l.id]: n }))} placeholder="0" className="h-8 w-full text-right" disabled={!canEditPrice} /></TableCell><TableCell className="text-right"><Button size="sm" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600" title="Hapus" onClick={() => setSelectedLayanan((items) => items.filter((x) => x !== l.id))}><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow>)}</TableBody></Table></CardContent></Card>

        <Card><CardHeader className="flex-row items-start justify-between space-y-0 pb-3"><div><CardTitle className="text-sm">Daftar Barang</CardTitle><p className="text-xs text-muted-foreground">Cross-selling — opsional, faktur POS terpisah · stok dikunci saat Receive</p></div><Button variant="outline" size="sm" className="border-primary text-primary" onClick={() => { setBarangWarehouseId(form.warehouseId); setProductDraft(null); setProductSearch(''); setOpenBarang(true); }}><Plus className="h-4 w-4" /> Tambah</Button></CardHeader><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Barang</TableHead><TableHead className="text-right">Harga</TableHead><TableHead className="text-center">Qty</TableHead><TableHead>Garansi (hari)</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>{partsRows.map((row) => <TableRow key={row.id}><TableCell><div>{row.productName}</div>{row.available != null ? <div className="text-xs text-green-700 dark:text-green-300">● Stok {row.warehouseName || 'Gudang'}: {row.available} — tersedia</div> : <div className="text-xs text-amber-700 dark:text-amber-300">⚠ Stok belum dicek untuk gudang ini — hapus &amp; pilih ulang</div>}</TableCell><TableCell className="text-right font-medium tabular-nums">{formatCurrency(row.price)}</TableCell><TableCell className="text-center"><NumberInput integer={true} value={toNullableNumber(row.quantity)} onValueChange={(quantity) => updateRow(rows.indexOf(row), { quantity })} placeholder="1" className="mx-auto h-8 w-16 text-center" /></TableCell><TableCell><NumberInput integer={true} value={toNullableNumber(row.warrantyDays)} onValueChange={(warrantyDays) => updateRow(rows.indexOf(row), { warrantyDays })} placeholder="0" className="h-8 w-20" /></TableCell><TableCell className="text-right"><Button size="sm" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600" title="Hapus" onClick={() => setRows((items) => items.filter((x) => x.id !== row.id))}><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow>)}</TableBody></Table></CardContent></Card>

        <Card><CardHeader className="pb-3"><CardTitle className="text-sm">Ringkasan Biaya</CardTitle><p className="text-xs text-muted-foreground">Auto dari layanan &amp; barang — Estimasi tetap bisa diubah</p></CardHeader><CardContent><div><Label><span className="text-red-500 dark:text-red-400">*</span> Teknisi</Label><FormSelect value={form.technicianId} onValueChange={(technicianId) => setF({ technicianId })} className="mt-1 max-w-md"><option value="">{form.outlet ? 'Pilih Teknisi' : 'Pilih Outlet terlebih dahulu'}</option>{technicians.map((t: any) => <option key={t.id} value={t.id}>{t.fullName || t.email}</option>)}</FormSelect></div><div className="mt-3"><Label>Recipient <span className="font-normal text-muted-foreground">(staff penerima — otomatis terisi)</span></Label><FormSelect value={form.recipientStaffId} onValueChange={(recipientStaffId) => setF({ recipientStaffId })} className="mt-1 max-w-md"><option value="">{form.outlet ? 'Pilih Recipient' : 'Pilih Outlet terlebih dahulu'}</option>{(recipientStaff as any[]).map((s: any) => <option key={s.id} value={s.id}>{s.fullName || s.email}{s.position ? ` · ${s.position}` : ''}</option>)}</FormSelect></div><Separator className="my-4" /><div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><div className="space-y-2 text-sm">{layananPicked.map((l: any) => <div key={l.id} className="flex justify-between border-b border-dashed pb-2"><span>Layanan · {l.name}</span><span>{formatCurrency(Number(layananCost[l.id] || 0))}</span></div>)}<div className="flex justify-between font-medium"><span>Total Layanan</span><span>{formatCurrency(layananTotal)}</span></div>{partsRows.map((r) => <div key={r.id} className="flex justify-between border-b border-dashed pb-2"><span>Barang · {r.productName} ×{r.quantity}</span><span>{formatCurrency(r.total)}</span></div>)}</div><div className="space-y-3"><div><Label>Estimasi Biaya <span className="text-muted-foreground">(bisa diubah, min. total)</span></Label><CurrencyInput value={estimasiManual ? toNullableNumber(estimasiValue) : (estimatedAuto > 0 ? estimatedAuto : null)} onValueChange={(n) => { setEstimasiManual(true); setEstimasiValue(n === null ? '' : String(n)); }} className="mt-1 bg-red-50 dark:bg-red-950 text-right" disabled={!canEditPrice} /><p className="mt-1 text-xs text-muted-foreground">Min. total layanan + barang: {formatCurrency(estimatedAuto)}{!canEditPrice && ' · Harga mengikuti tier (butuh izin Ubah Harga untuk edit)'}</p></div><div><Label>Uang Muka</Label><CurrencyInput value={toNullableNumber(form.downPayment)} onValueChange={(downPayment) => setF({ downPayment })} className="mt-1 text-right" /></div><div className="flex justify-between border-t pt-3 text-base font-medium tabular-nums text-red-600 dark:text-red-400"><span>Sisa (Estimasi − UM)</span><span>{formatCurrency(remaining)}</span></div></div></div></CardContent></Card>

        <Card><CardContent className="p-4"><Label>Catatan Internal (tidak tampil pada nota)</Label><Textarea value={form.internalNotes} onChange={(e) => setF({ internalNotes: e.target.value })} placeholder="Catatan internal teknisi: ..." className="mt-2 min-h-14" /></CardContent></Card>
      </div>

      <div className="shrink-0 bg-primary px-4 py-2 text-xs text-primary-foreground"><div className="flex items-center gap-6"><span><strong>F2</strong> = Simpan</span><span><strong>F3</strong> = Simpan Sementara</span><span><strong>F5</strong> = Refresh</span>{pendingCount > 0 && <span className="rounded bg-white/20 px-2 py-0.5">● {pendingCount} antrean offline</span>}<div className="ml-auto opacity-80">ORBIT - Smart Repair</div></div></div>

      <LockModal
        open={openLock}
        onOpenChange={setOpenLock}
        initialType={lockType}
        initialValue={lockValue}
        onSave={(t, v) => {
          setLockType(t);
          setLockValue(v);
          setOpenLock(false);
        }}
      />
      <QuickAddCustomerDialog open={openCustomer} onOpenChange={setOpenCustomer} onCreated={(customer) => chooseCustomer(customer)} />
      <CustomerPickerModal
        open={openCustomerPicker}
        onOpenChange={setOpenCustomerPicker}
        onSelect={chooseCustomer}
        isOnline={isOnline}
      />
      <CameraCaptureDialog
        open={openCamera}
        onOpenChange={setOpenCamera}
        onCapture={(files) => { void addDocFiles(files); }}
      />
      <Dialog open={openKelengkapan} onOpenChange={setOpenKelengkapan}><DialogContent><DialogHeader><DialogTitle>Tambah Kelengkapan</DialogTitle></DialogHeader><div className="space-y-3"><div><Label><span className="text-red-500 dark:text-red-400">*</span> Nama kelengkapan</Label><Input value={newCompleteness.name} onChange={(e) => setNewCompleteness({ ...newCompleteness, name: e.target.value })} placeholder="Mis. Anti gores" className="mt-1" /></div><div><Label>Kondisi awal</Label><Input value={newCompleteness.conditionNote} onChange={(e) => setNewCompleteness({ ...newCompleteness, conditionNote: e.target.value })} className="mt-1" /></div></div><DialogFooter><Button variant="outline" onClick={() => setOpenKelengkapan(false)}>Batal</Button><Button onClick={addCompleteness}>Simpan</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={openLayanan} onOpenChange={setOpenLayanan}><DialogContent><DialogHeader><DialogTitle>Tambah Layanan</DialogTitle></DialogHeader><div className="space-y-3"><div><Label><span className="text-red-500 dark:text-red-400">*</span> Layanan</Label><FormSelect value={newLayanan} onValueChange={(id) => { setNewLayanan(id); if (id) { const st = (layananList as any[]).find((l) => l.id === id); setNewLayananCost(tierPriceOf(st)); } }} className="mt-1"><option value="">Pilih layanan</option>{(layananList as any[]).filter((l) => !selectedLayanan.includes(l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</FormSelect></div><div><Label><span className="text-red-500 dark:text-red-400">*</span> Biaya (Rp)</Label><CurrencyInput value={newLayananCost} onValueChange={setNewLayananCost} placeholder="0" className="mt-1" disabled={!canEditPrice} /></div><div><Label>Tag / mapping kerusakan</Label><div className="mt-1"><TagCombobox value={newLayananTags} onChange={setNewLayananTags} localSuggestions={allTags.filter((t) => !newLayananTags.includes(t))} suggestRemote={suggestTags} placeholder="Mis. Lcd, Bootloop..." /></div></div>{newLayanan && <div className="flex items-center gap-2 rounded-md border bg-muted p-2 text-xs"><span className="font-mono text-xs text-muted-foreground">{Number((layananList as any[]).find((l) => l.id === newLayanan)?.slaHours || 0)}h</span>{Number((layananList as any[]).find((l) => l.id === newLayanan)?.durationHours || 0) > 0 && <span className="font-mono text-xs text-muted-foreground">Durasi {Number((layananList as any[]).find((l) => l.id === newLayanan)?.durationHours)}h</span>} Estimasi selesai mengikuti total antrian SLA.</div>}</div><DialogFooter><Button variant="outline" onClick={() => setOpenLayanan(false)}>Batal</Button><Button onClick={addLayanan}>Tambah</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={openBarang} onOpenChange={setOpenBarang}><DialogContent><DialogHeader><DialogTitle>Tambah Barang</DialogTitle></DialogHeader><div className="space-y-3"><div><Label><span className="text-red-500 dark:text-red-400">*</span> Gudang sumber</Label><FormSelect value={barangWarehouseId} onValueChange={(id) => { setBarangWarehouseId(id); setProductDraft(null); setProductSearch(''); }} disabled={!form.outlet} className="mt-1"><option value="">{form.outlet ? 'Pilih Gudang' : 'Pilih Outlet dulu di form utama'}</option>{(warehouses as any[]).map((w: any) => <option key={w.id} value={w.id} disabled={!!w.hasActiveOpname}>{w.name}{w.hasActiveOpname ? ` · opname ${w.activeOpnameNumber || 'berjalan'}` : ''}</option>)}</FormSelect></div><div className="relative"><Label>Cari produk</Label><Input value={productSearch} onChange={(e) => { setProductSearch(e.target.value); setProductDraft(null); }} data-caps="off" className="mt-1" /><Search className="absolute right-3 top-8 h-4 w-4 text-muted-foreground" />{!productDraft && Boolean(barangWarehouseId) && productSearch.trim().length >= 2 && (productSearch !== debouncedProductSearch || productFetching) && <div className="absolute z-10 mt-1 w-full rounded-md border bg-white dark:bg-gray-900 px-3 py-2 text-sm text-muted-foreground shadow">Mencari produk...</div>}{productResults.length > 0 && !productDraft && !(Boolean(barangWarehouseId) && productSearch.trim().length >= 2 && (productSearch !== debouncedProductSearch || productFetching)) && <div className="absolute z-10 mt-1 max-h-40 w-full overflow-auto rounded-md border bg-white dark:bg-gray-900 shadow">{productResults.map((p: any) => <button key={p.id} type="button" className="block w-full border-b px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => selectProduct(p)}>{p.name} · {formatCurrency(Number(p.sellingPrice || 0))}</button>)}</div>}</div>{productDraft && <><div className="rounded-md border bg-muted p-2 text-sm">{productDraft.name}<span className="float-right text-green-700 dark:text-green-300">Stok: {productDraft.available ?? '—'}</span></div><div className="grid grid-cols-3 gap-3"><div><Label>Harga</Label><Input value={formatCurrency(Number(productDraft.sellingPrice || 0))} readOnly className="mt-1" /></div><div><Label>Qty</Label><NumberInput integer={true} value={productDraftQty} onValueChange={setProductDraftQty} placeholder="1" className="mt-1" /></div><div><Label>Garansi</Label><NumberInput integer={true} value={productDraftWarranty} onValueChange={setProductDraftWarranty} placeholder="0" className="mt-1" /></div></div><div className="flex justify-end border-t pt-3 text-sm">Subtotal: <b className="ml-2">{formatCurrency(Number(productDraft.sellingPrice || 0) * (productDraftQty ?? 0))}</b></div></>}</div><DialogFooter><Button variant="outline" onClick={() => setOpenBarang(false)}>Batal</Button><Button onClick={addProduct} disabled={!productDraft}>Tambah</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
