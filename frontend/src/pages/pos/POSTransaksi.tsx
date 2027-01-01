import { useState, useRef, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useHotkeys } from 'react-hotkeys-hook';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { formatCurrency } from '@/utils/format';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { toast } from 'sonner';
import { salesService } from '../../services/sales.service';
import { api } from '@/services/api';
import TransferOutletDialog from './TransferOutletDialog';
import PosDraftsDrawer, { normalizePosDrafts, type PosDraft } from './PosDraftsDrawer';
// IGDERP-239: offline outbox + sync (cash-only offline)
import { posOutbox, provisionalNumber, posCatalogCache } from '@/lib/offline-db';
import { syncPendingSales } from '@/services/pos-offline-sync.service';
import {
  fetchCatalog,
  getCachedCatalog,
  filterProducts,
  filterCustomers,
  customerKontak,
  customerTierName,
  customerTierCode,
  customerTierLevel,
  isLowestCustomerTier,
  resolvePivotPrice,
  productT0,
  productT1,
  appendCustomerToCatalogCache,
  CATALOG_TTL_MS as CATALOG_TTL,
  type PosCatalog,
} from '@/services/pos-catalog.service';
import {
  Search,
  Trash2,
  Copy,
  RefreshCw,
  FileText,
  Repeat,
  Info,
  Plus,
  Save,
  List,
  Users,
  RotateCcw,
} from 'lucide-react';
import {
  CustomerSearchCombobox,
  QuickAddCustomerDialog,
  CustomerPickerModal,
} from '@/components/shared';
import { usePermissions } from '@/hooks/usePermissions';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from "@/hooks/useDebouncedValue";
import { mandatoryRulesService } from '@/services/mandatory-rules.service';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';

// IGDERP-334: legacy required set (pre-capability behavior — SUPERADMIN,
// unconfigured roles, or offline without cached caps keep today's checks).
const LEGACY_REQUIRED: Record<string, boolean> = {
  outlet: true,
  sales: true,
  tipe_pelanggan: true,
  pelanggan: true,
  daftar_barang: true,
};

// ─── Types ───────────────────────────────────────

interface ItemRow {
  id: string;
  productId: string;
  productSearch: string;
  barcode: string;
  productName: string;
  refCode: string;
  quantity: number | null;
  price: number | null;
  basePrice: number | null;
  tierPrices: any[];
  isManualPrice: boolean;
  discount: number | null;
  total: number;
}

interface FormData {
  outletPenjual: string;
  termin: string;
  tanggalJatuhTempo: string;
  sales: string;
  tipeCustomer: string;
  gudang: string;
  tanggalFaktur: string;
  pelanggan: string;
  pelangganId: string;
  // D1–D3: membership tier drives T1 pricing; deposit/kontak shown inline.
  pelangganTierId: string;
  pelangganTierCode: string;
  pelangganTierName: string;
  pelangganTierLevel: number | null;
  transferOutlet: boolean;
  targetWarehouseId: string;
  targetWarehouseName: string;
  downPaymentAmount: number | null;
  barangDikirim: boolean;
  expeditionId: string;
  shippingBearer: '' | 'BUYER' | 'NONE';
  shippingCost: number | null;
  trackingNumber: string;
  shippingAddress: string;
  manualFaktur: boolean;
  keterangan: string;
  keteranganStruk: string;
}

// ─── Constants ────────────────────────────────────

const EMPTY_ROWS = 1;

function createEmptyRow(): ItemRow {
  return {
    id: crypto.randomUUID(),
    productId: '',
    productSearch: '',
    barcode: '',
    productName: '',
    refCode: '',
    quantity: null,
    price: null,
    basePrice: null,
    tierPrices: [],
    isManualPrice: false,
    discount: null,
    total: 0,
  };
}

function productRowPricing(product: any) {
  return {
    basePrice: productT0(product),
    tierPrices: Array.isArray(product?.tierPrices) ? product.tierPrices : [],
    isManualPrice: false,
  };
}

function resolveItemRowPricing(
  row: Pick<ItemRow, 'basePrice' | 'price' | 'tierPrices'>,
  catalogProduct: any,
  tier: { id?: string; code?: string; name?: string; level?: number | null } | null,
) {
  const storedTierPrices = Array.isArray(row.tierPrices) ? row.tierPrices : [];
  const catalogTierPrices = Array.isArray(catalogProduct?.tierPrices)
    ? catalogProduct.tierPrices
    : [];
  const tierId = tier?.id ? String(tier.id) : null;
  const includesTier = (list: any[]) =>
    !tierId || resolvePivotPrice(list, tierId) !== null;
  const tierPrices =
    storedTierPrices.length > 0 && includesTier(storedTierPrices)
      ? storedTierPrices
      : catalogTierPrices.length > 0 && includesTier(catalogTierPrices)
        ? catalogTierPrices
        : storedTierPrices.length > 0
          ? storedTierPrices
          : catalogTierPrices;
  const basePrice =
    row.basePrice ?? (catalogProduct ? productT0(catalogProduct) : null) ?? row.price;
  const resolved = productT1(
    {
      t0: basePrice,
      tierPrices,
      memberPricing: catalogProduct?.memberPricing,
    },
    tier,
  );
  const price = toNullableNumber(resolved ?? basePrice ?? 0);
  return { basePrice, tierPrices, price };
}

function createInitialRows(): ItemRow[] {
  return Array.from({ length: EMPTY_ROWS }, () => createEmptyRow());
}

function customerLinkedBranchId(c: any): string | null {
  const id = c?.linkedBranchId ?? c?.linkedBranch?.id ?? null;
  return id ? String(id) : null;
}

function customerLinkedBranchName(c: any): string | null {
  const name = c?.linkedBranchName ?? c?.linkedBranch?.name ?? null;
  return name ? String(name) : null;
}

function resolvePosTransferOutletEnabled(raw: any): boolean {
  if (raw === null || raw === undefined) return false;
  if (Array.isArray(raw)) {
    const row = raw.find(
      (r: any) =>
        r?.key === 'pos_transfer_outlet_enabled' ||
        r?.key === 'posTransferOutletEnabled',
    );
    if (!row) return false;
    const value = row.value;
    return value === true || value === 'true' || value === 1 || value === '1';
  }
  if (typeof raw !== 'object') return false;
  if (typeof raw.posTransferOutletEnabled === 'boolean') {
    return raw.posTransferOutletEnabled;
  }
  if (typeof raw.pos_transfer_outlet_enabled === 'boolean') {
    return raw.pos_transfer_outlet_enabled;
  }
  if (raw.data !== undefined) return resolvePosTransferOutletEnabled(raw.data);
  if (raw.settings !== undefined) return resolvePosTransferOutletEnabled(raw.settings);
  const value = raw.posTransferOutletEnabled ?? raw.pos_transfer_outlet_enabled;
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
  if (typeof value === 'number') return value === 1;
  return false;
}

function unwrapApiData(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  if (raw.id) return raw;
  if (raw.data && typeof raw.data === 'object') return unwrapApiData(raw.data);
  if (raw.transaction && typeof raw.transaction === 'object') return raw.transaction;
  if (raw.draft && typeof raw.draft === 'object') return raw.draft;
  return raw;
}

function apiErrorMessage(error: any, fallback: string): string {
  const err = error?.response?.data;
  if (Array.isArray(err?.message)) return err.message.join(', ');
  return err?.message || err?.data?.message || fallback;
}

// ─── Component ───────────────────────────────────

export default function POSTransaksi() {
  const { hasPermission, userRoles } = usePermissions();
  const roleList = Array.isArray(userRoles) ? userRoles : [];
  const isGlobalUser = roleList.some((role: any) => {
    const code = String(typeof role === 'string' ? role : role?.code || '').toUpperCase();
    return code === 'SUPERADMIN' || code === 'OWNER';
  });
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);

  // Company settings: feature flag for Transfer Outlet (default false while loading).
  const {
    data: companySettingsData,
    isLoading: companySettingsLoading,
  } = useQuery({
    queryKey: ['company-settings'],
    queryFn: async () => {
      const res = await api.get('/company-settings');
      return res.data;
    },
    staleTime: 60 * 1000,
  });
  const posTransferOutletEnabled = resolvePosTransferOutletEnabled(companySettingsData);

  // IGDERP-334: capability set for the cashier's role (one call).
  // enforced = configured non-SUPERADMIN role. OFF = locked at default.
  const { data: capsData } = useQuery({
    queryKey: ['pos-capabilities'],
    queryFn: () => mandatoryRulesService.resolve('pos'),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    networkMode: 'always',
  });
  const enforced = !!capsData && !capsData.legacy && capsData.configured;
  const caps: Record<string, boolean> = capsData?.caps ?? {};
  const locked = (k: string) => enforced && !caps[k];
  const transferOutletLocked =
    capsData?.legacy === true
      ? false
      : capsData?.caps?.transfer_outlet !== true;
  const required = (k: string) => (enforced ? !!caps[k] : !!LEGACY_REQUIRED[k]);

  // ── Form State ──
  const [form, setForm] = useState<FormData>({
    outletPenjual: '',
    termin: 'Tunai',
    tanggalJatuhTempo: '',
    sales: '',
    tipeCustomer: '',
    gudang: '',
    tanggalFaktur: today,
    pelanggan: '',
    pelangganId: '',
    pelangganTierId: '',
    pelangganTierCode: '',
    pelangganTierName: '',
    pelangganTierLevel: null,
    transferOutlet: false,
    targetWarehouseId: '',
    targetWarehouseName: '',
    downPaymentAmount: null,
    barangDikirim: false,
    expeditionId: '',
    shippingBearer: '',
    shippingCost: null,
    trackingNumber: '',
    shippingAddress: '',
    manualFaktur: false,
    keterangan: '',
    keteranganStruk: '',
  });

  // ── Shipping modal state ──
  const [shippingModalOpen, setShippingModalOpen] = useState(false);
  const [shippingDraft, setShippingDraft] = useState<{
    expeditionId: string;
    shippingBearer: '' | 'BUYER' | 'NONE';
    shippingCost: number | null;
    shippingAddress: string;
  }>({ expeditionId: '', shippingBearer: '', shippingCost: null, shippingAddress: '' });

  // ── POS Drafts / Transfer Outlet dialog state ──
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);

  // ── Item Rows ──
  const [rows, setRows] = useState<ItemRow[]>(createInitialRows);
  const rowsRef = useRef<ItemRow[]>(rows);
  rowsRef.current = rows;

  // ── Totals ──
  const totalQty = rows.reduce((sum, r) => sum + (r.quantity ?? 0), 0);
  const subTotal = rows.reduce((sum, r) => sum + (r.total || 0), 0);
  const shippingCostValue =
    form.barangDikirim && form.shippingBearer === 'BUYER'
      ? Math.max(0, form.shippingCost ?? 0)
      : 0;
  const grandTotal = subTotal + shippingCostValue;

  // IGDERP-244: declared early — search queryFns + catalog logic below read it.
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  // ── Customer search ──
  // IGDERP-244: offline catalog (stored on page render). queryFns below read
  // catalogRef so offline search/barcode/dropdowns work without network.
  const [catalog, setCatalog] = useState<PosCatalog | null>(null);
  const catalogRef = useRef<PosCatalog | null>(null);
  const [catalogRefreshing, setCatalogRefreshing] = useState(false);
  const applyCatalog = useCallback((c: PosCatalog | null) => {
    catalogRef.current = c;
    setCatalog(c);
  }, []);
  const refreshCatalog = useCallback(async (warehouseId?: string, silent = true) => {
    if (!navigator.onLine) return null;
    if (!silent) setCatalogRefreshing(true);
    try {
      const fresh = await fetchCatalog(warehouseId);
      catalogRef.current = fresh;
      setCatalog(fresh);
      return fresh;
    } catch {
      return null;
    } finally {
      if (!silent) setCatalogRefreshing(false);
    }
  }, []);

  // IGDERP-244: catalog stored on page render — seed from cache instantly for
  // offline use, refresh in background while online; re-scoped on warehouse change.
  const gudangRef = useRef(form.gudang);
  gudangRef.current = form.gudang;
  useEffect(() => {
    let cancelled = false;
    getCachedCatalog(form.gudang).then((c) => {
      if (!cancelled && c) applyCatalog(c);
    });
    if (navigator.onLine) {
      refreshCatalog(form.gudang).catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [form.gudang, applyCatalog, refreshCatalog]);

  const [customerSearch, setCustomerSearch] = useState('');
  const selectedCustomerLabelRef = useRef<string>('');
  const [quickAddCustomerOpen, setQuickAddCustomerOpen] = useState(false);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [selectedCustomerLinkedBranchId, setSelectedCustomerLinkedBranchId] = useState<string | null>(null);
  const [selectedCustomerLinkedBranchName, setSelectedCustomerLinkedBranchName] = useState<string | null>(null);

  const [debouncedCustomerSearch] = useDebouncedValue(
    customerSearch,
    SEARCH_DEBOUNCE_MS,
    (v) => v.trim().length < 2,
  );

  const { data: customerResults = [], isFetching: customerFetching } = useQuery({
    queryKey: ['pos-customers', debouncedCustomerSearch],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    queryFn: async ({ signal }) => {
      // IGDERP-244: offline → local catalog; online → API with cache fallback.
      if (!navigator.onLine) {
        return filterCustomers(catalogRef.current?.customers, debouncedCustomerSearch);
      }
      try {
        const token = localStorage.getItem('access_token');
        const res = await fetch('/api/v1/pos/customers?q=' + encodeURIComponent(debouncedCustomerSearch) + '&limit=10', {
          headers: { Authorization: 'Bearer ' + token },
          signal,
        });
        if (!res.ok) return filterCustomers(catalogRef.current?.customers, debouncedCustomerSearch);
        return res.json();
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return filterCustomers(catalogRef.current?.customers, debouncedCustomerSearch);
      }
    },
    enabled: debouncedCustomerSearch.trim().length >= 2,
  });

  const openShippingModal = () => {
    let address = form.shippingAddress;
    if (!address && form.pelangganId) {
      const cust =
        (customerResults as any[]).find((c: any) => c.id === form.pelangganId) ??
        catalogRef.current?.customers?.find((c: any) => c.id === form.pelangganId);
      address = String(cust?.address ?? '').trim();
    }
    setShippingDraft({
      expeditionId: form.expeditionId,
      shippingBearer: form.shippingBearer,
      shippingCost: form.shippingCost,
      shippingAddress: address,
    });
    setShippingModalOpen(true);
  };

  // Show selected customer deposit balance in POS (live check — online only;
  // deposit payments are disabled offline, so no offline fallback needed)
  const { data: posDepositBalance } = useQuery({
    queryKey: ['pos-deposit-balance', form.pelangganId],
    queryFn: () => salesService.getDepositBalance(form.pelangganId.toString()),
    enabled: !!form.pelangganId && isOnline,
  });

  // D1: T1 resolves against the selected customer tier; stock follows gudang.
  // (Row-level product search removed — rows are read-only, products come
  // from the top quick-search / barcode scan only.)
  const selectedTier = form.pelangganTierId
    ? {
        id: form.pelangganTierId,
        code: form.pelangganTierCode || undefined,
        name: form.pelangganTierName || undefined,
        level: form.pelangganTierLevel,
      }
    : null;
  const showMemberTierPrice = !!selectedTier && !isLowestCustomerTier(selectedTier);
  const latestTierRef = useRef<{
    id?: string;
    code?: string;
    name?: string;
    level?: number | null;
  } | null>(null);

  const repriceRowsForTier = useCallback(
    (
      tier: { id?: string; code?: string; name?: string; level?: number | null } | null,
      options?: { notify?: boolean },
    ) => {
      latestTierRef.current = tier;
      const notify = options?.notify === true;
      let didNotify = false;
      const apply = (catalogProducts: any[] | null | undefined) => {
        if (latestTierRef.current !== tier) return;
        const byId = new Map<string, any>(
          (catalogProducts ?? []).filter(Boolean).map((p: any) => [String(p.id), p]),
        );
        let changed = 0;
        let skippedManual = 0;
        const nextRows = rowsRef.current.map((row) => {
          if (!row.productId) return row;
          if (row.isManualPrice) {
            skippedManual += 1;
            return row;
          }
          const catalogProduct = byId.get(String(row.productId));
          const pricing = resolveItemRowPricing(row, catalogProduct, tier);
          const nextPrice = pricing.price;
          const qty = row.quantity ?? 0;
          const discount = row.discount ?? 0;
          const nextTotal = Math.max(0, qty * (nextPrice ?? 0) - discount);
          if (nextPrice !== row.price || nextTotal !== row.total) changed += 1;
          return {
            ...row,
            ...pricing,
            total: nextTotal,
          };
        });
        if (notify && !didNotify && (changed > 0 || skippedManual > 0)) {
          didNotify = true;
          const parts: string[] = [];
          if (changed > 0) parts.push(`${changed} harga barang diperbarui ke tier pelanggan`);
          if (skippedManual > 0) parts.push(`${skippedManual} harga manual tidak diubah`);
          toast.info(parts.join(' · '));
        }
        rowsRef.current = nextRows;
        setRows(nextRows);
      };
      apply(catalogRef.current?.products);
      getCachedCatalog(gudangRef.current)
        .then((cached) => {
          if (!cached?.products || latestTierRef.current !== tier) return;
          if (!catalogRef.current?.products?.length) {
            catalogRef.current = cached;
          }
          apply(cached.products);
        })
        .catch(() => {});
    },
    [],
  );

  // ── Barcode scanner buffer ──
  const [barcodeBuffer, setBarcodeBuffer] = useState('');
  const barcodeTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // ── Search bar (top) ──
  const [quickSearch, setQuickSearch] = useState('');

  // ── Helper: add product to a row ──
  // D1: price = membership (T1) when the selected customer has one, else T0.
  const addProductToRow = useCallback((rowIndex: number, product: any, qty: number, tierOverride?: { id?: string; code?: string; name?: string } | null) => {
    const tier = tierOverride !== undefined ? tierOverride : (selectedTier as any);
    const t0 = productT0(product) ?? 0;
    const t1 = productT1(product, tier);
    const price = toNullableNumber(t1 ?? t0);
    setRows((prev) => {
      const next = [...prev];
      next[rowIndex] = {
        ...next[rowIndex],
        productId: product.id,
        productName: product.name || product.productName || '',
        barcode: product.barcode || '',
        refCode: product.sku || product.productSku || '',
        quantity: qty,
        price,
        ...productRowPricing(product),
        discount: null,
        total: Math.max(0, qty * (price ?? 0)),
        productSearch: product.name || product.productName || '',
      };
      return next;
    });
  }, [selectedTier]);

  // ── Barcode handler ──
  useEffect(() => {
    if (barcodeBuffer.length > 0) {
      if (barcodeTimeoutRef.current) clearTimeout(barcodeTimeoutRef.current);
      barcodeTimeoutRef.current = setTimeout(async () => {
        if (barcodeBuffer.length >= 3) {
          let product: any = null;
          if (!navigator.onLine) {
            product = filterProducts(catalogRef.current?.products, barcodeBuffer, 1)[0];
          } else {
            try {
              const token = localStorage.getItem('access_token');
              const bp = new URLSearchParams({ q: barcodeBuffer, limit: '1' });
              if (form.gudang) bp.set('warehouseId', form.gudang);
              if (form.pelangganTierId) bp.set('tierId', form.pelangganTierId);
              const barcodeRes = await fetch('/api/v1/pos/products?' + bp.toString(), {
                headers: { Authorization: 'Bearer ' + token }
              });
              if (!barcodeRes.ok) {
                product = filterProducts(catalogRef.current?.products, barcodeBuffer, 1)[0];
              } else {
                const barcodeProducts = await barcodeRes.json();
                product = barcodeProducts[0];
              }
            } catch {
              product = filterProducts(catalogRef.current?.products, barcodeBuffer, 1)[0];
            }
          }
          if (product) {
            // Find first empty row
            const emptyIdx = rows.findIndex((r) => !r.productName && !r.barcode);
            if (emptyIdx >= 0) {
              addProductToRow(emptyIdx, product, 1);
            } else {
              // Add a new row
              const t0 = productT0(product) ?? 0;
              const t1 = productT1(product, selectedTier);
              const price = toNullableNumber(t1 ?? t0);
              setRows((prev) => [...prev, { ...createEmptyRow(), ...productRowPricing(product), productId: product.id, productName: product.name || product.productName || '', barcode: product.barcode || '', refCode: product.sku || product.productSku || '', quantity: 1, price, discount: null, total: Math.max(0, price ?? 0) }]);
            }
            setBarcodeBuffer('');
            setQuickSearch('');
          }
        }
        setBarcodeBuffer('');
      }, 150);
    }
    return () => {
      if (barcodeTimeoutRef.current) clearTimeout(barcodeTimeoutRef.current);
    };
  }, [barcodeBuffer, rows, addProductToRow, form.gudang, form.pelangganTierId, selectedTier]);

  // ── Quick search (top bar) product handler ──
  const handleQuickSearchSelect = (product: any) => {
    // Parse "qty space barcode/name" syntax, e.g. "2 IP15-128"
    let qty = 1;
    const m = quickSearch.trim().match(/^(\d+)\s+(.+)$/);
    if (m) qty = parseInt(m[1]) || 1;
    const emptyIdx = rows.findIndex((r) => !r.productName && !r.barcode);
    if (emptyIdx >= 0) {
      addProductToRow(emptyIdx, product, qty);
    } else {
      const t0 = productT0(product) ?? 0;
      const t1 = productT1(product, selectedTier);
      const price = toNullableNumber(t1 ?? t0);
      const newRow = { ...createEmptyRow(), ...productRowPricing(product), productId: product.id, productName: product.name || product.productName || '', barcode: product.barcode || '', refCode: product.sku || product.productSku || '', quantity: qty, price, discount: null, total: Math.max(0, qty * (price ?? 0)) };
      setRows((prev) => [...prev, newRow]);
    }
    setQuickSearch('');
  };

  // ── Row update ──
  const updateRow = (index: number, field: keyof ItemRow, value: any) => {
    setRows((prev) => {
      const next = [...prev];
      const row = { ...next[index] };
      (row as any)[field] = value;
      if (field === 'price') {
        row.isManualPrice = true;
      }

      // Recalculate total
      if (field === 'quantity' || field === 'price' || field === 'discount') {
        const qty = row.quantity ?? 0;
        const price = row.price ?? 0;
        const disc = row.discount ?? 0;
        row.total = Math.max(0, qty * price - disc);
      }

      next[index] = row;
      return next;
    });
  };

  const removeRow = (index: number) => {
    setRows((prev) => {
      const next = [...prev];
      next.splice(index, 1);
      // Ensure at least EMPTY_ROWS empty rows
      while (next.length < EMPTY_ROWS) {
        next.push(createEmptyRow());
      }
      return next;
    });
  };

  const resetRowToTierPrice = (index: number) => {
    setRows((prev) => {
      const row = prev[index];
      if (!row) return prev;
      const catalogProduct = catalogRef.current?.products?.find(
        (p: any) => String(p.id) === String(row.productId),
      );
      const pricing = resolveItemRowPricing(row, catalogProduct, selectedTier);
      const qty = row.quantity ?? 0;
      const discount = row.discount ?? 0;
      const next = [...prev];
      next[index] = {
        ...row,
        ...pricing,
        isManualPrice: false,
        total: Math.max(0, qty * (pricing.price ?? 0) - discount),
      };
      return next;
    });
  };

  // ── Get today's date in Indonesian format for display ──

  // ── Payment method (IGDERP-388: payment_methods master, surface pos) ──
  const [paymentMethod, setPaymentMethod] = useState<string>('cash');

  // ── IGDERP-239: offline mode (cash-only, outbox queue) ──
  // (isOnline declared near top — search/catalog logic reads it)
  const [pendingCount, setPendingCount] = useState(0);
  // Failed (parked after a 4xx) items are shown separately — sync skips them
  // unless the cashier taps Sync (which passes includeFailed).
  const [failedCount, setFailedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  // IGDERP-241 (D5): expandable queue for offline print-from-queue
  const [showQueue, setShowQueue] = useState(false);
  const [pendingSales, setPendingSales] = useState<any[]>([]);
  // Idempotency key for the in-progress sale — stable across retries, rotated after save/queue
  const saleKeyRef = useRef(crypto.randomUUID());
  const draftLoadedRef = useRef(false);
  const skipDraftPersistRef = useRef(false);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const duplicateSaleAppliedRef = useRef(false);
  // IGDERP-350: single-flight guard — one POST per click, button disabled
  // while pending. Growing 4x→5x→6x duplicate POSTs came from re-clicks
  // during the pending request (no guard, key never rotated on 400).
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  const refreshPending = useCallback(async () => {
    try {
      const all = await posOutbox.list();
      setPendingCount(all.filter((p) => p.status === 'pending').length);
      setFailedCount(all.filter((p) => p.status === 'failed').length);
      // IGDERP-241 (D5): keep the printable queue rows fresh
      setPendingSales(all.sort((a, b) => b.createdAt - a.createdAt));
    } catch {
      // IndexedDB unavailable (private mode) — outbox disabled
    }
  }, []);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    try {
      // Manual sync retries parked (failed) sales too — otherwise a failed
      // item is counted in the banner but invisible to sync ("Tidak ada antrean").
      const res = await syncPendingSales({ includeFailed: true });
      if (res.synced === 0 && res.failed === 0) {
        toast.info('Tidak ada antrean offline');
      } else if (res.synced === 0) {
        const first = res.errors[0]?.error || 'perlu diperiksa';
        toast.warning(`${res.failed} transaksi butuh review: ${first}`);
      } else {
        toast.success(`${res.synced} tersinkron` + (res.failed ? `, ${res.failed} butuh review` : ''));
      }
    } catch {
      toast.error('Sync gagal — coba lagi');
    }
    setSyncing(false);
    refreshPending();
  }, [refreshPending]);

  // Heartbeat for stuck states (IGDERP-239 E2E find): after an offline reload
  // some browsers report navigator.onLine=true and never fire `online`, so the
  // queue would sit until manual sync. Reconcile every 15s while pending exists.
  const syncingRef = useRef(false);
  useEffect(() => {
    if (pendingCount === 0) return;
    const t = setInterval(async () => {
      if (!navigator.onLine || syncingRef.current) return;
      syncingRef.current = true;
      try {
        const res = await syncPendingSales();
        if (res.synced > 0) toast.success(`${res.synced} transaksi offline tersinkron`);
        if (res.failed > 0) toast.warning(`${res.failed} transaksi butuh review`);
        if (res.synced > 0 || res.failed > 0) refreshPending();
      } catch {
        // next tick retries — never park on transient errors here
      }
      syncingRef.current = false;
    }, 15000);
    return () => clearInterval(t);
  }, [pendingCount, refreshPending]);

  useEffect(() => {
    refreshPending();
    const goOnline = async () => {
      setIsOnline(true);
      // IGDERP-244: re-store the catalog as soon as we're back online.
      refreshCatalog(gudangRef.current).catch(() => {});
      const res = await syncPendingSales().catch(() => null);
      if (res) {
        if (res.synced > 0) toast.success(`${res.synced} transaksi offline tersinkron`);
        if (res.failed > 0) toast.warning(`${res.failed} transaksi butuh review`);
        refreshPending();
      }
    };
    const goOffline = () => {
      setIsOnline(false);
      setPaymentMethod('cash');
      toast.warning('Offline — mode Tunai saja, transaksi akan diantre');
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [refreshPending]);

  // Draft persistence — restore only an actively-opened server draft.
  // A fresh PoS open always starts clean; stale local form/cart is discarded.
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pos-draft');
      const d = raw ? JSON.parse(raw) : null;
      const hasActiveDraft =
        typeof d?.activeDraftId === 'string' && d.activeDraftId.trim().length > 0;
      if (d && hasActiveDraft) {
        if (d.form) {
          setForm((prev) => {
            const next = { ...prev, ...d.form };
            return {
              ...next,
              barangDikirim: Boolean(next.barangDikirim),
              transferOutlet: Boolean(next.transferOutlet),
              targetWarehouseId:
                typeof next.targetWarehouseId === 'string' ? next.targetWarehouseId : '',
              targetWarehouseName:
                typeof next.targetWarehouseName === 'string' ? next.targetWarehouseName : '',
              downPaymentAmount: (() => {
                const dp = toNullableNumber(next.downPaymentAmount);
                return dp === null ? null : Math.max(0, dp);
              })(),
              expeditionId: typeof next.expeditionId === 'string' ? next.expeditionId : '',
              shippingCost: toNullableNumber(next.shippingCost),
              trackingNumber: typeof next.trackingNumber === 'string' ? next.trackingNumber : '',
              shippingAddress: typeof next.shippingAddress === 'string' ? next.shippingAddress : '',
              shippingBearer:
                next.shippingBearer === 'BUYER' || next.shippingBearer === 'NONE'
                  ? next.shippingBearer
                  : '',
            };
          });
        }
        if (Array.isArray(d.rows) && d.rows.length) {
          setRows(
            d.rows.map((r: any) => {
              const quantity = toNullableNumber(r?.quantity);
              const price = toNullableNumber(r?.price);
              const discount = toNullableNumber(r?.discount);
              return {
                ...createEmptyRow(),
                ...r,
                id: typeof r?.id === 'string' && r.id ? r.id : crypto.randomUUID(),
                quantity,
                price,
                discount,
                total: Math.max(0, (quantity ?? 0) * (price ?? 0) - (discount ?? 0)),
              } as ItemRow;
            }),
          );
        }
        if (typeof d.activeDraftId === 'string' && d.activeDraftId) {
          setActiveDraftId(d.activeDraftId);
        }
        if (d.selectedCustomerLinkedBranchId !== undefined) {
          setSelectedCustomerLinkedBranchId(
            d.selectedCustomerLinkedBranchId
              ? String(d.selectedCustomerLinkedBranchId)
              : null,
          );
        }
        if (d.selectedCustomerLinkedBranchName !== undefined) {
          setSelectedCustomerLinkedBranchName(
            d.selectedCustomerLinkedBranchName
              ? String(d.selectedCustomerLinkedBranchName)
              : null,
          );
        }
      } else if (raw) {
        localStorage.removeItem('pos-draft');
      }
    } catch {
      // corrupt draft — discard and start clean
      try {
        localStorage.removeItem('pos-draft');
      } catch {
        // ignore
      }
    }
    draftLoadedRef.current = true;
    setDraftHydrated(true);
  }, []);

  useEffect(() => {
    if (!draftLoadedRef.current || !draftHydrated) return;
    if (skipDraftPersistRef.current) {
      skipDraftPersistRef.current = false;
      return;
    }
    try {
      localStorage.setItem(
        'pos-draft',
        JSON.stringify({
          form,
          rows,
          activeDraftId,
          selectedCustomerLinkedBranchId,
          selectedCustomerLinkedBranchName,
        }),
      );
    } catch {
      // quota — draft is best-effort
    }
  }, [
    form,
    rows,
    activeDraftId,
    selectedCustomerLinkedBranchId,
    selectedCustomerLinkedBranchName,
    draftHydrated,
  ]);

  // Duplicate sale prefill from Nota Penjualan print page (runs once per navigation state)
  useEffect(() => {
    if (duplicateSaleAppliedRef.current) return;
    const duplicateSale = (location.state as {
      duplicateSale?: {
        branchId?: string | null;
        warehouseId?: string | null;
        customerId?: string | null;
        customerName?: string | null;
        isShipped?: boolean;
        expeditionId?: string | null;
        shippingBearer?: 'BUYER' | 'NONE' | null;
        shippingCost?: number;
        trackingNumber?: string | null;
        shippingAddress?: string | null;
        items?: Array<{
          productId: string;
          productName?: string | null;
          sku?: string | null;
          barcode?: string | null;
          quantity?: number;
          unitPrice?: number;
          discountAmount?: number;
        }>;
      };
    } | null)?.duplicateSale;
    if (!duplicateSale) return;
    duplicateSaleAppliedRef.current = true;

    const matchedCustomer =
      (customerResults as any[]).find((c: any) => c.id === duplicateSale.customerId) ??
      catalogRef.current?.customers?.find((c: any) => c.id === duplicateSale.customerId);
    const dupTierId = matchedCustomer?.tierId || matchedCustomer?.tier?.id || '';
    const dupTierCode = matchedCustomer ? customerTierCode(matchedCustomer) || '' : '';
    const dupTierName = matchedCustomer ? customerTierName(matchedCustomer) || '' : '';
    const dupTierLevel = matchedCustomer ? customerTierLevel(matchedCustomer) : null;

    setForm((prev) => ({
      ...prev,
      ...(duplicateSale.branchId ? { outletPenjual: duplicateSale.branchId } : {}),
      ...(duplicateSale.warehouseId ? { gudang: duplicateSale.warehouseId } : {}),
      ...(duplicateSale.customerId
        ? {
            pelangganId: duplicateSale.customerId,
            pelanggan: matchedCustomer?.name || duplicateSale.customerName || prev.pelanggan,
            pelangganTierId: dupTierId,
            pelangganTierCode: dupTierCode,
            pelangganTierName: dupTierName,
            pelangganTierLevel: dupTierLevel,
          }
        : {}),
      ...(!locked('pengiriman')
        ? {
            ...(duplicateSale.isShipped !== undefined
              ? { barangDikirim: Boolean(duplicateSale.isShipped) }
              : {}),
            ...(duplicateSale.expeditionId
              ? { expeditionId: duplicateSale.expeditionId }
              : {}),
            shippingBearer:
              duplicateSale.shippingBearer ??
              (duplicateSale.isShipped
                ? Number(duplicateSale.shippingCost ?? 0) > 0
                  ? 'BUYER'
                  : 'NONE'
                : ''),
            ...(duplicateSale.shippingCost !== undefined && duplicateSale.shippingCost !== null
              ? { shippingCost: toNullableNumber(duplicateSale.shippingCost) }
              : {}),
            ...(duplicateSale.trackingNumber
              ? { trackingNumber: duplicateSale.trackingNumber }
              : {}),
            ...(duplicateSale.shippingAddress
              ? { shippingAddress: duplicateSale.shippingAddress }
              : {}),
          }
        : {}),
    }));
    if (duplicateSale.customerId) {
      const linkedBranchId = customerLinkedBranchId(matchedCustomer);
      setSelectedCustomerLinkedBranchId(linkedBranchId);
      setSelectedCustomerLinkedBranchName(
        linkedBranchId ? customerLinkedBranchName(matchedCustomer) : null,
      );
      const dupCustomerLabel = matchedCustomer?.name || duplicateSale.customerName || '';
      selectedCustomerLabelRef.current = dupCustomerLabel;
      setCustomerSearch(dupCustomerLabel);
    }

    const items = (duplicateSale.items ?? []).filter((i) => i.productId);
    if (items.length > 0) {
      const duplicatedRows: ItemRow[] = items.map((item) => {
        const quantity = toNullableNumber(item.quantity);
        const price = toNullableNumber(item.unitPrice);
        const discount = toNullableNumber(item.discountAmount);
        const catalogProduct = catalogRef.current?.products?.find(
          (p: any) => String(p.id) === String(item.productId),
        );
        return {
          ...createEmptyRow(),
          ...(catalogProduct ? productRowPricing(catalogProduct) : {}),
          productId: item.productId,
          productSearch: item.productName || '',
          productName: item.productName || '',
          barcode: item.barcode || '',
          refCode: item.sku || '',
          quantity,
          price,
          basePrice: catalogProduct ? productT0(catalogProduct) : null,
          // Duplicated rows keep the historical price, which is an explicit
          // override unless it happens to match current tier pricing.
          isManualPrice: true,
          discount,
          total: Math.max(0, (quantity ?? 0) * (price ?? 0) - (discount ?? 0)),
        };
      });
      setRows((prev) => [
        ...prev.filter((r) => r.productId || r.productName || r.barcode),
        ...duplicatedRows,
      ]);
    }

    toast.info('Item dari nota disalin ke keranjang PoS');
    navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate, customerResults]);

  // ── Build transaction payload ──
  // IGDERP-349: robust term resolution. The master list has no guaranteed
  // 'Tunai' row name (dev had only '30 Hari'/'60 Hari'), so an exact match
  // misses and paymentTermId was silently omitted → every Cashier sale 400d.
  // Resolve case-insensitively, fall back to a 0-day term for Tunai/Cash.
  const resolveTermId = (): string | undefined => {
    const want = (form.termin || '').trim().toLowerCase();
    if (!want) return undefined;
    const list = paymentTerms as any[];
    const byName = list.find((pt) => String(pt.name || '').trim().toLowerCase() === want)?.id;
    if (byName) return byName;
    if (['tunai', 'cash', 'cod', 'tunai/cash'].includes(want)) {
      const zeroDay = list.find((pt) => Number(pt.days) === 0)?.id;
      if (zeroDay) return zeroDay;
    }
    return undefined;
  };

  const buildPayload = (status: 'completed' | 'held' | 'draft') => {
    const items = rows
      .filter((r) => r.productId)
      .map((r) => ({
        productId: r.productId,
        quantity: r.quantity ?? 0,
        unitPrice: r.price ?? 0,
        discountAmount: r.discount ?? 0,
        isManualPrice: r.isManualPrice === true,
      }));
    const termId = selectedTerm?.id ?? resolveTermId();
    const typeId = customerTypes.find((st: any) => st.name === form.tipeCustomer)?.id || undefined;
    const total =
      items.reduce((s, i) => s + i.quantity * i.unitPrice - i.discountAmount, 0) +
      shippingCostValue;
    const payload: any = {
      // IGDERP-239: idempotency key — server dedupes reconnect replays
      clientMutationId: saleKeyRef.current,
      branchId: form.outletPenjual,
      customerId: form.pelangganId || undefined,
      paymentTermId: termId,
      salesPersonId: form.sales || undefined,
      warehouseId: form.gudang || undefined,
      customerTypeId: typeId,
      // IGDERP-334: capability-enforced dates (IGDERP-387: due = invoice + term days)
      invoiceDate: form.tanggalFaktur || undefined,
      dueDate: computedDueDate || undefined,
      taxPercentage: 0, // T21: tax disabled by decision — charge what's shown
      items,
      internalNotes: form.keterangan || undefined,
      receiptNotes: form.keteranganStruk || undefined,
      isTransferOutlet: form.transferOutlet,
      targetWarehouseId: form.transferOutlet ? form.targetWarehouseId : undefined,
      isManualNote: form.manualFaktur || undefined,
      status,
    };
    if (form.barangDikirim) {
      payload.isShipped = true;
      payload.expeditionId = form.expeditionId;
      payload.shippingBearer = form.shippingBearer;
      payload.shippingCost = shippingCostValue;
      payload.shippingAddress = form.shippingAddress.trim() || undefined;
    }
    const downPayment = form.downPaymentAmount;
    if (form.transferOutlet && downPayment !== null && downPayment > 0) {
      payload.payment = { method: paymentMethod, amount: downPayment };
    } else if (status === 'completed' && total > 0 && !isCreditTerm) {
      payload.payment = { method: paymentMethod, amount: total };
    }
    return payload;
  };

  const resetPosTransaction = useCallback(() => {
    setActiveDraftId(null);
    const initialRows = createInitialRows();
    rowsRef.current = initialRows;
    setRows(initialRows);
    setForm((prev) => ({
      ...prev,
      pelanggan: '', pelangganId: '', pelangganTierId: '', pelangganTierCode: '', pelangganTierName: '', pelangganTierLevel: null, keterangan: '', keteranganStruk: '', termin: 'Tunai',
      sales: '', tipeCustomer: '', gudang: '', tanggalJatuhTempo: '',
      barangDikirim: false, expeditionId: '', shippingBearer: '', shippingCost: null, trackingNumber: '', shippingAddress: '',
      transferOutlet: false, targetWarehouseId: '', targetWarehouseName: '', downPaymentAmount: null,
      manualFaktur: false,
    }));
    setSelectedCustomerLinkedBranchId(null);
    setSelectedCustomerLinkedBranchName(null);
    selectedCustomerLabelRef.current = '';
    setCustomerSearch('');
    setQuickSearch('');
    setPaymentMethod('cash');
    setTransferDialogOpen(false);
    skipDraftPersistRef.current = true;
    try {
      localStorage.removeItem('pos-draft');
    } catch {
      // ignore
    }
  }, []);

  // ── Queue an offline cash sale (IGDERP-239) ──
  const queueOfflineSale = async (payload: any, failedOnline = false) => {
    try {
      // IGDERP-241 (D5): freeze display data for offline print-from-queue.
      const saleRows = rows.filter((r) => r.productId);
      const subtotal = saleRows.reduce((s, r) => s + (r.quantity ?? 0) * (r.price ?? 0), 0);
      const discountTotal = saleRows.reduce((s, r) => s + (r.discount ?? 0), 0);
      const selectedBranch = branches.find(
        (b: any) => b.id === form.outletPenjual,
      );
      await posOutbox.add({
        clientMutationId: saleKeyRef.current,
        payload,
        provisionalNumber: provisionalNumber(form.outletPenjual),
        createdAt: Date.now(),
        attempts: 0,
        status: 'pending',
        snapshot: {
          storeName: 'IGD PONSEL',
          branchName: selectedBranch?.name,
          printHeaderTitle: selectedBranch?.printHeaderTitle || undefined,
          printHeaderSubtitle: selectedBranch?.printHeaderSubtitle || undefined,
          cashierName: salesPersons.find((sp: any) => sp.id === form.sales)?.fullName,
          customerName: form.pelanggan || 'Walk-in',
          items: saleRows.map((r) => ({
            name: r.productName || 'Item',
            sku: r.refCode || undefined,
            quantity: r.quantity ?? 0,
            unitPrice: r.price ?? 0,
            discountAmount: r.discount ?? 0,
          })),
          subtotal,
          discountAmount: discountTotal,
          total: subtotal - discountTotal + shippingCostValue,
          paidAmount: subtotal - discountTotal + shippingCostValue,
          createdAt: Date.now(),
          ...(form.barangDikirim
            ? {
                isShipped: true,
                expeditionName: (expeditions as Array<{ id: string; code: string; name: string }>).find(
                  (e) => e.id === form.expeditionId,
                )?.name,
                shippingBearer: form.shippingBearer || undefined,
                trackingNumber: form.trackingNumber.trim() || undefined,
                shippingCost: shippingCostValue,
                shippingAddress: form.shippingAddress.trim() || undefined,
              }
            : {}),
        },
      });
    } catch {
      toast.error('Gagal antre — IndexedDB tidak tersedia, jangan tutup halaman');
      return;
    }
    saleKeyRef.current = crypto.randomUUID();
    refreshPending();
    toast.success(failedOnline ? 'Koneksi putus — penjualan masuk antrean offline' : 'Offline — penjualan Tunai masuk antrean');
    resetPosTransaction();
  };

  // ── Save transaction (completed / true draft workflow) ──
  const saveTransaction = async (status: 'completed' | 'held' | 'draft') => {
    const offline = !isOnline || !navigator.onLine;

    // Transfer Outlet guards.
    if (form.transferOutlet && offline) {
      toast.error('Transfer Outlet memerlukan koneksi online');
      return;
    }
    if (form.transferOutlet && !form.targetWarehouseId) {
      setTransferDialogOpen(true);
      toast.error('Pilih gudang tujuan Transfer Outlet terlebih dahulu');
      return;
    }
    if (form.transferOutlet) {
      const dp = form.downPaymentAmount ?? 0;
      if (dp < 0 || dp >= grandTotal) {
        toast.error('Uang Muka (DP) harus ≥ 0 dan lebih kecil dari total');
        return;
      }
    }
    // Drafts are server-side — require online for draft save and finalize.
    if ((status === 'draft' || status === 'held') && offline) {
      toast.error('Draf butuh koneksi — hanya penjualan selesai (Simpan) yang bisa antre offline');
      return;
    }
    if (activeDraftId && status === 'completed' && offline) {
      toast.error('Finalisasi draf memerlukan koneksi online');
      return;
    }

    // IGDERP-334: capability-driven required checks (legacy set when !enforced).
    const need = (k: string, v: unknown, label: string) => {
      const empty = v === undefined || v === null || v === '' || (typeof v === 'string' && !v.trim());
      if (required(k) && empty) {
        toast.error(`${label} wajib diisi`);
        return false;
      }
      return true;
    };
    if (!need('outlet', form.outletPenjual, 'Outlet Penjual')) return;
    if (!need('sales', form.sales, 'Sales')) return;
    if (!need('tipe_pelanggan', form.tipeCustomer, 'Tipe Customer')) return;
    if (!need('pelanggan', form.pelangganId, 'Pelanggan')) return;
    if (!need('gudang', form.gudang, 'Gudang')) return;
    if (!need('termin', form.termin, 'Termin')) return;
    if (!need('tanggal_faktur', form.tanggalFaktur, 'Tanggal Faktur')) return;
    if (isCreditTerm && !need('tanggal_jatuh_tempo', computedDueDate, 'Tanggal Jatuh Tempo')) return;
    const items = rows.filter((r) => r.productId);
    if (required('daftar_barang') && items.length === 0) { toast.error('Minimal satu barang wajib diisi'); return; }
    if (required('jumlah') && items.some((r) => (r.quantity ?? 0) < 1)) { toast.error('Jumlah wajib diisi (minimal 1)'); return; }
    if (required('harga') && items.some((r) => r.price === undefined || r.price === null)) { toast.error('Harga wajib diisi'); return; }
    if (form.barangDikirim && (!form.expeditionId || !form.shippingBearer)) {
      toast.error('Lengkapi data Pengiriman Barang terlebih dahulu');
      openShippingModal();
      return;
    }

    // IGDERP-349: fail fast when termin is required but unresolvable —
    // never POST a payload the backend must 400 (was: silent undefined).
    if (required('termin') && !selectedTerm && !resolveTermId()) {
      toast.error('Termin tidak ditemukan di master — tambah Termin Tunai di Master Data dulu');
      return;
    }

    // IGDERP-350: single-flight — ignore re-clicks/hotkey repeats while pending.
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);

    const payload = buildPayload(status);

    try {
      // ── F3: save new draft / update existing draft, keep form open ──
      if (status === 'draft' || status === 'held') {
        if (activeDraftId) {
          await api.patch(`/pos/drafts/${activeDraftId}`, payload);
          queryClient.invalidateQueries({ queryKey: ['pos-drafts'] });
          saleKeyRef.current = crypto.randomUUID();
          toast.success('Draf penjualan diperbarui');
        } else {
          const res = await api.post('/pos/transactions', payload);
          const created = unwrapApiData(res?.data);
          const createdId = created?.id ?? created?.draftId ?? created?.transactionId ?? null;
          if (createdId) setActiveDraftId(String(createdId));
          queryClient.invalidateQueries({ queryKey: ['pos-drafts'] });
          saleKeyRef.current = crypto.randomUUID();
          toast.success('Draf penjualan disimpan — stok belum dipotong');
        }
        return;
      }

      // ── F2 with active draft: PATCH latest edits → finalize → clear → print ──
      if (activeDraftId) {
        const draftId = activeDraftId;
        await api.patch(`/pos/drafts/${draftId}`, buildPayload('draft'));
        const finalizePayment = buildPayload('completed').payment;
        const finalizeRes = finalizePayment
          ? await api.post(`/pos/drafts/${draftId}/finalize`, {
              payment: finalizePayment,
            })
          : await api.post(`/pos/drafts/${draftId}/finalize`);
        const finalized = unwrapApiData(finalizeRes?.data);
        const finalizedId =
          finalized?.id ?? finalized?.transactionId ?? finalized?.transaction?.id ?? draftId;
        saleKeyRef.current = crypto.randomUUID();
        queryClient.invalidateQueries({ queryKey: ['pos-drafts'] });
        toast.success('Transaksi berhasil disimpan');
        resetPosTransaction();
        if (finalizedId) {
          // New faktur format: faktur opens in a new tab, cashier stays on PoS.
          window.open(`/sales/transactions/${finalizedId}/print`, '_blank');
        }
        return;
      }

      // IGDERP-239: fully offline → queue, don't lose the sale
      if (offline) {
        await queueOfflineSale(payload);
        return;
      }

      // IGDERP-241/D4: online POST via the api instance so an expired access
      // token triggers silent refresh + retry instead of failing the sale.
      const res = await api.post('/pos/transactions', payload);
      const saved = unwrapApiData(res?.data);
      saleKeyRef.current = crypto.randomUUID();
      toast.success('Transaksi berhasil disimpan');
      resetPosTransaction();
      if (saved?.id) {
        // New faktur format: faktur opens in a new tab, cashier stays on PoS.
        window.open(`/sales/transactions/${saved.id}/print`, '_blank');
      }
    } catch (e: any) {
      // Server responded (4xx/5xx validation) → show it, don't queue.
      // No response at all → network died mid-request, queue instead of losing the sale
      // (server dedupes by clientMutationId if the POST actually landed).
      if (e?.response) {
        toast.error(apiErrorMessage(e, 'Gagal menyimpan transaksi'));
        return;
      }
      if (status !== 'completed' || activeDraftId || form.transferOutlet) {
        toast.error(
          status === 'draft' || status === 'held' || activeDraftId
            ? 'Gagal menyimpan draf — periksa koneksi'
            : 'Gagal menyimpan transaksi Transfer Outlet — periksa koneksi',
        );
        return;
      }
      await queueOfflineSale(payload, true);
    } finally {
      // IGDERP-350: release the single-flight guard on every path.
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  // ── Keyboard shortcuts ──
  // IGDERP-334: capability-gated (OFF = hotkey inert).
  // IGDERP-350: hotkeys respect the single-flight guard too.
  useHotkeys('f2', (e) => {
    e.preventDefault();
    if (isSavingRef.current) return;
    if (!hasPermission('action.pos.create')) return;
    if (enforced && !caps.shortcut_f2) return;
    saveTransaction('completed');
  }, { enableOnFormTags: true });

  useHotkeys('f3', (e) => {
    e.preventDefault();
    if (isSavingRef.current) return;
    if (!hasPermission('action.pos.create')) return;
    if (enforced && !caps.shortcut_f3 && !caps.draf) return;
    saveTransaction('draft');
  }, { enableOnFormTags: true });

  useHotkeys('f5', (e) => {
    e.preventDefault();
    if (enforced && !caps.shortcut_f5) return;
    // Refresh - reload page
    window.location.reload();
  }, { enableOnFormTags: true });

  // ── Fetch options for dropdowns ──
  // IGDERP-244: masters are cached on fetch and read from cache when offline.
  // Cache-through helper: online → fetch + store; offline → stored list.
  const cachedFetch = useCallback(async (key: string, url: string): Promise<any[]> => {
    if (!navigator.onLine) {
      return (await posCatalogCache.get<any[]>(key, CATALOG_TTL)) ?? [];
    }
    try {
      const token = localStorage.getItem('access_token');
      const res = await fetch(url, {
        headers: { Authorization: 'Bearer ' + token }
      });
      if (!res.ok) return (await posCatalogCache.get<any[]>(key, CATALOG_TTL)) ?? [];
      const data = await res.json();
      await posCatalogCache.set(key, data);
      return data;
    } catch {
      return (await posCatalogCache.get<any[]>(key, CATALOG_TTL)) ?? [];
    }
  }, []);

  const {
    data: branches = [],
    isLoading: branchesLoading,
    error: branchesError,
  } = useQuery({
    queryKey: ['pos-branches'],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    queryFn: async () => {
      const filterSales = (rows: any[]) =>
        (Array.isArray(rows) ? rows : []).filter((b: any) => b?.type !== 'NON_SALES');
      if (!navigator.onLine) {
        return filterSales((await posCatalogCache.get<any[]>('pos-branches', CATALOG_TTL)) ?? []);
      }
      try {
        const res = await api.get('/pos/branches');
        const rows = Array.isArray(res.data) ? res.data : res.data?.data || [];
        await posCatalogCache.set('pos-branches', rows);
        return filterSales(rows);
      } catch (err: any) {
        if (err?.response) throw err;
        return filterSales((await posCatalogCache.get<any[]>('pos-branches', CATALOG_TTL)) ?? []);
      }
    },
  });
  const singleBranchLocked = !isGlobalUser && branches.length === 1;

  const { data: paymentTerms = [] } = useQuery({
    queryKey: ['pos-payment-terms'],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    queryFn: () => cachedFetch('pos-payment-terms', '/api/v1/pos/payment-terms'),
  });

  // IGDERP-388: Metode Bayar comes from the payment_methods master
  // (surface pos) — offline cached, Tunai fallback when the list is empty.
  const { data: paymentMethods = [] } = useQuery({
    queryKey: ['pos-payment-methods'],
    networkMode: 'always',
    queryFn: () => cachedFetch('pos-payment-methods', '/api/v1/pos/payment-methods'),
  });
  const PAYMENT_LABELS: Record<string, string> = ((paymentMethods as any[]).length
    ? (paymentMethods as any[])
    : [{ code: 'cash', name: 'Tunai' }]
  ).reduce((acc: Record<string, string>, m: any) => {
    if (m?.code) acc[m.code] = m.name || m.code;
    return acc;
  }, {});

  // IGDERP-388: keep the picker inside the master list — default Tunai.
  useEffect(() => {
    const codes = Object.keys(PAYMENT_LABELS);
    if (codes.length && !codes.includes(paymentMethod)) setPaymentMethod('cash');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentMethods]);

  // IGDERP-387: terms this role may pick (master role list) — offline cached.
  const { data: allowedTerms = [], isLoading: allowedTermsLoading } = useQuery({
    queryKey: ['pos-allowed-terms'],
    networkMode: 'always',
    queryFn: () => cachedFetch('pos-allowed-terms', '/api/v1/payment-terms/allowed'),
  });
  // IGDERP-387 follow-up: no switch — locked to Tunai when the master grants
  // this role no non-system term.
  const termLocked = !(allowedTerms as any[]).some((t) => !t.isSystem);
  const termOptions: any[] = termLocked
    ? (allowedTerms as any[]).filter((t) => t.isSystem)
    : (allowedTerms as any[]);
  const selectedTerm: any =
    termOptions.find((t) => t.name === form.termin) ?? null;
  const isCreditTerm =
    !!selectedTerm && !selectedTerm.isSystem && Number(selectedTerm.days || 0) > 0;
  const computedDueDate = (() => {
    if (!isCreditTerm || !form.tanggalFaktur) return '';
    const base = new Date(form.tanggalFaktur);
    if (Number.isNaN(base.getTime())) return '';
    return new Date(base.getTime() + Number(selectedTerm.days) * 86400000)
      .toISOString()
      .slice(0, 10);
  })();

  // Shared customer selection handler: used by the search combobox and the
  // Quick Add dialog so every PoS side effect (branch link, term, shipping
  // address, transfer-outlet reset, display label) stays identical.
  const handleSelectCustomer = (c: any) => {
    // IGDERP-387: apply the customer's term when this role may pick it.
    const chosenTerm = (allowedTerms as any[]).find(
      (t) => t.id === c.paymentTermId && termOptions.some((o) => o.id === t.id),
    );
    const customerAddress = String(c.address ?? '').trim();
    const linkedBranchId = customerLinkedBranchId(c);
    const linkedBranchName =
      customerLinkedBranchName(c) ||
      (linkedBranchId
        ? (branches as any[]).find((b: any) => b.id === linkedBranchId)?.name ?? null
        : null);
    const kontak = customerKontak(c) || c.email || '';
    const tier = customerTierName(c);
    const nextTierId = c.tierId || c.tier?.id || '';
    const nextTierCode = customerTierCode(c) || '';
    const nextTierName = customerTierName(c) || '';
    const nextTierLevel = customerTierLevel(c);
    const customerLabel = tier
      ? `${c.name || c.fullName} (${tier}) — ${kontak}`
      : `${c.name || c.fullName} — ${kontak}`;
    setSelectedCustomerLinkedBranchId(linkedBranchId);
    setSelectedCustomerLinkedBranchName(linkedBranchId ? linkedBranchName : null);
    setForm((prev) => ({
      ...prev,
      pelanggan: c.name || c.fullName,
      pelangganId: c.id,
      pelangganTierId: nextTierId,
      pelangganTierCode: nextTierCode,
      pelangganTierName: nextTierName,
      pelangganTierLevel: nextTierLevel,
      ...(prev.transferOutlet && prev.pelangganId && prev.pelangganId !== c.id
        ? {
            transferOutlet: false,
            targetWarehouseId: '',
            targetWarehouseName: '',
            downPaymentAmount: null,
          }
        : {}),
      ...(chosenTerm ? { termin: chosenTerm.name } : {}),
      ...(!prev.shippingAddress && customerAddress
        ? { shippingAddress: customerAddress }
        : {}),
    }));
    repriceRowsForTier(
      nextTierId
        ? {
            id: nextTierId,
            code: nextTierCode || undefined,
            name: nextTierName || undefined,
            level: nextTierLevel,
          }
        : null,
      { notify: true },
    );
    selectedCustomerLabelRef.current = customerLabel;
    setCustomerSearch(customerLabel);
  };

  const handleCustomerSearchChange = (value: string) => {
    setCustomerSearch(value);
    if (form.pelangganId && value !== selectedCustomerLabelRef.current) {
      setForm((prev) => ({
        ...prev,
        pelanggan: '',
        pelangganId: '',
        pelangganTierId: '',
        pelangganTierCode: '',
        pelangganTierName: '',
        pelangganTierLevel: null,
        transferOutlet: false,
        targetWarehouseId: '',
        targetWarehouseName: '',
        downPaymentAmount: null,
      }));
      setSelectedCustomerLinkedBranchId(null);
      setSelectedCustomerLinkedBranchName(null);
      selectedCustomerLabelRef.current = '';
      repriceRowsForTier(null, { notify: true });
    }
  };

  // Transfer Outlet eligibility — all guards must pass.
  const selectedOutlet = (branches as any[]).find(
    (b: any) => b.id === form.outletPenjual,
  );
  const outletLevel = selectedOutlet?.outletLevel ?? 1;
  const canUseTransferOutlet =
    isOnline &&
    posTransferOutletEnabled === true &&
    !transferOutletLocked &&
    Number(outletLevel) === 1 &&
    isCreditTerm &&
    !!selectedCustomerLinkedBranchId &&
    selectedCustomerLinkedBranchId !== form.outletPenjual &&
    !form.manualFaktur;
  const transferEligibilityReady =
    !companySettingsLoading && !branchesLoading && !allowedTermsLoading;
  const transferDisabledReason = !canUseTransferOutlet
    ? !isOnline
      ? 'Transfer Outlet memerlukan koneksi online'
      : !posTransferOutletEnabled
        ? 'Fitur Transfer Outlet nonaktif di pengaturan perusahaan'
        : transferOutletLocked
          ? 'Transfer Outlet terkunci untuk peran Anda'
          : Number(outletLevel) !== 1
            ? 'Transfer Outlet hanya untuk outlet level 1'
            : !isCreditTerm
              ? 'Pilih termin Kredit terlebih dahulu'
              : !selectedCustomerLinkedBranchId
                ? 'Pelanggan belum terhubung ke outlet lain'
                : selectedCustomerLinkedBranchId === form.outletPenjual
                  ? 'Pelanggan terhubung ke outlet yang sama'
                  : form.manualFaktur
                    ? 'Tidak dapat digunakan dengan No Faktur manual'
                    : undefined
    : undefined;
  const selectedCustomerBranchName =
    selectedCustomerLinkedBranchName ||
    ((branches as any[]).find((b: any) => b.id === selectedCustomerLinkedBranchId)?.name ??
      '');
  const transferDpActive = form.transferOutlet && (form.downPaymentAmount ?? 0) > 0;

  // Automatically uncheck Transfer Outlet when eligibility becomes false.
  useEffect(() => {
    if (!transferEligibilityReady) return;
    if (!form.transferOutlet || canUseTransferOutlet) return;
    setForm((prev) => {
      if (!prev.transferOutlet) return prev;
      return {
        ...prev,
        transferOutlet: false,
        targetWarehouseId: '',
        targetWarehouseName: '',
        downPaymentAmount: null,
      };
    });
    setTransferDialogOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transferEligibilityReady, canUseTransferOutlet, form.transferOutlet]);

  const { data: customerTypes = [] } = useQuery({
    queryKey: ['pos-customer-types'],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    queryFn: () => cachedFetch('pos-customer-types', '/api/v1/pos/customer-types'),
  });

  // T21: sales persons + warehouses (were empty dropdowns)
  // D5: both scoped to the selected outlet (per-page explicit branch model)
  // IGDERP-393: sales comes from the staff-picker (jabatan-flagged, usage=pos,
  // client Q2) instead of the legacy sales-persons list.
  const { data: salesPersons = [] } = useQuery({
    queryKey: ['pos-staff-picker', form.outletPenjual || 'all'],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    queryFn: () => {
      const url = form.outletPenjual
        ? '/api/v1/users/staff-picker?branchId=' + encodeURIComponent(form.outletPenjual) + '&usage=pos'
        : '/api/v1/users/staff-picker?usage=pos';
      // IGDERP-244: scoped cache key per outlet so offline keeps the right list.
      return cachedFetch(`pos-staff-picker:${form.outletPenjual || 'all'}`, url);
    },
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ['pos-warehouses', form.outletPenjual || 'all'],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    enabled: Boolean(form.outletPenjual),
    queryFn: () => cachedFetch(
      `pos-warehouses:${form.outletPenjual}`,
      '/api/v1/pos/warehouses?outletId=' + encodeURIComponent(form.outletPenjual) + '&usage=pos',
    ),
  });

  // Open POS drafts count for the selected outlet (shared key with drawer).
  const { data: drafts = [] } = useQuery<PosDraft[]>({
    queryKey: ['pos-drafts', form.outletPenjual || 'all'],
    enabled: Boolean(form.outletPenjual) && isOnline,
    queryFn: async () => {
      const res = await api.get('/pos/drafts', {
        params: { branchId: form.outletPenjual },
      });
      return normalizePosDrafts(res?.data);
    },
  });
  const draftCount = drafts.length;

  const { data: expeditions = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ['pos-expeditions'],
    networkMode: 'always',
    queryFn: () => cachedFetch('pos-expeditions', '/api/v1/pos/expeditions'),
  });

  // IGDERP-393: autofill sales with the logged-in staffer (client R3/Q3) when
  // the outlet is locked to them — privileged users (editable outlet) pick
  // manually (client R5). Runs whenever the eligible list arrives.
  const selfId = (() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null')?.id || '';
    } catch {
      return '';
    }
  })();
  useEffect(() => {
    if (!locked('outlet') || form.sales || !selfId) return;
    if ((salesPersons as any[]).some((sp: any) => sp.id === selfId)) {
      setForm((prev) => (prev.sales ? prev : { ...prev, sales: selfId }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesPersons, enforced]);

  // D5: auto-select outlet when only one branch exists (decision #32).
  // For non-global users the backend only returns active contract SALES
  // branches, so a single branch is auto-selected and locked.
  useEffect(() => {
    if (branches.length === 1 && !form.outletPenjual) {
      setForm((prev) => ({ ...prev, outletPenjual: branches[0].id }));
    }
  }, [branches, form.outletPenjual]);

  // IGDERP-351: outlet OFF = locked to the cashier's home branch. Resolve home
  // from the auth assignment (branchIds/userBranches); never guess branches[0]
  // when the user has no branch assignment.
  useEffect(() => {
    if (!enforced || !locked('outlet') || form.outletPenjual || branches.length === 0) return;
    let homeId = '';
    try {
      const raw = localStorage.getItem('user');
      const u = raw ? JSON.parse(raw) : null;
      const ids: string[] = Array.isArray(u?.branchIds)
        ? u.branchIds.filter(Boolean)
        : Array.isArray(u?.userBranches)
          ? u.userBranches.map((b: any) => b.branchId || b.branch?.id).filter(Boolean)
          : [];
      const inList = ids.find((id) => (branches as any[]).some((b) => b.id === id));
      if (inList) homeId = inList;
    } catch {
      // corrupt user cache — leave outlet unselected rather than guessing
    }
    if (homeId) setForm((prev) => (prev.outletPenjual ? prev : { ...prev, outletPenjual: homeId }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enforced, branches, form.outletPenjual]);

  // D5: auto-select warehouse when the outlet has exactly one (skip frozen ones)
  useEffect(() => {
    if (warehouses.length === 1 && !form.gudang && !(warehouses[0] as any).hasActiveOpname) {
      setForm((prev) => ({ ...prev, gudang: warehouses[0].id }));
    }
  }, [warehouses, form.gudang]);

  // IGDERP-387: keep Termin inside the allowed list; Tunai is always the fallback.
  useEffect(() => {
    if (!allowedTerms.length) return;
    setForm((prev) => {
      if (termOptions.some((t) => t.name === prev.termin)) return prev;
      const fallback = termOptions.find((t) => t.isSystem) ?? termOptions[0];
      return fallback ? { ...prev, termin: fallback.name, tanggalJatuhTempo: '' } : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedTerms.length, termLocked]);

  // IGDERP-334: lock OFF-capability fields at their defaults once the set arrives.
  useEffect(() => {
    if (!enforced) return;
    setForm((prev) => {
      const next = { ...prev };
      if (locked('termin')) next.termin = 'Tunai';
      if (locked('tanggal_faktur')) next.tanggalFaktur = today;
      if (locked('tanggal_jatuh_tempo')) next.tanggalJatuhTempo = '';
      if (locked('pelanggan')) {
        next.pelanggan = '';
        next.pelangganId = '';
        next.pelangganTierId = '';
        next.pelangganTierCode = '';
        next.pelangganTierName = '';
        next.pelangganTierLevel = null;
      }
      if (locked('catatan_internal')) next.keterangan = '';
      if (locked('catatan_struk')) next.keteranganStruk = '';
      if (locked('pengiriman')) {
        next.barangDikirim = false;
        next.expeditionId = '';
        next.shippingBearer = '';
        next.shippingCost = null;
        next.trackingNumber = '';
        next.shippingAddress = '';
      }
      if (locked('tipe_pelanggan')) {
        const direct = customerTypes.find((t: any) =>
          String(t.name || '').toLowerCase() === 'direct',
        );
        next.tipeCustomer = direct ? direct.name : '';
      }
      return next;
    });
    if (locked('pelanggan')) {
      setSelectedCustomerLinkedBranchId(null);
      setSelectedCustomerLinkedBranchName(null);
      selectedCustomerLabelRef.current = '';
      repriceRowsForTier(null);
    }
    if (locked('metode_bayar')) setPaymentMethod('cash');
    if (locked('pengiriman')) setShippingModalOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enforced, customerTypes.length]);

  // D5: outlet change resets outlet-scoped selections (warehouse + salesperson)
  const handleOutletChange = (outletId: string) => {
    setForm((prev) => ({ ...prev, outletPenjual: outletId, gudang: '', sales: '' }));
  };

  // T21: top search bar results (was disconnected from quickSearch — never populated)
  // Strip the "qty space" prefix before querying: "2 baterai" → "baterai"
  // D1: pass gudang for stock + tierId for T1.
  const quickClean = quickSearch.trim().replace(/^\d+\s+/, '');
  const [debouncedQuickClean, flushQuickClean] = useDebouncedValue(
    quickClean,
    SEARCH_DEBOUNCE_MS,
    (v) => v.length < 2,
  );
  const { data: quickResults = [], isFetching: quickFetching } = useQuery({
    queryKey: ['pos-quick-products', debouncedQuickClean, form.gudang, form.pelangganTierId],
    networkMode: 'always', // IGDERP-244: run queryFn offline (local catalog fallback)
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      // IGDERP-244: offline → local catalog; online → API with cache fallback.
      if (!navigator.onLine) return filterProducts(catalogRef.current?.products, debouncedQuickClean);
      try {
        const token = localStorage.getItem('access_token');
        const params = new URLSearchParams({ q: debouncedQuickClean, limit: '10' });
        if (form.gudang) params.set('warehouseId', form.gudang);
        if (form.pelangganTierId) params.set('tierId', form.pelangganTierId);
        const res = await fetch('/api/v1/pos/products?' + params.toString(), {
          headers: { Authorization: 'Bearer ' + token },
          signal,
        });
        if (!res.ok) return filterProducts(catalogRef.current?.products, debouncedQuickClean);
        return res.json();
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        return filterProducts(catalogRef.current?.products, debouncedQuickClean);
      }
    },
    enabled: debouncedQuickClean.length >= 2 && !!form.outletPenjual && !!form.gudang,
  });
  const isQuickSearchPending =
    quickClean.length >= 2 && (quickClean !== debouncedQuickClean || quickFetching);

  const handleResumeDraft = (draft: PosDraft) => {
    const d: any = draft;
    const draftCustomer =
      d.customer && typeof d.customer === 'object' ? d.customer : {};
    const customerId = d.customerId ?? draftCustomer.id ?? null;
    const matchedCustomer =
      (catalogRef.current?.customers as any[] | undefined)?.find(
        (c: any) => c.id === customerId,
      ) ??
      (customerResults as any[]).find((c: any) => c.id === customerId) ??
      null;

    const customerName =
      draftCustomer.name ||
      draftCustomer.fullName ||
      d.customerName ||
      matchedCustomer?.name ||
      matchedCustomer?.fullName ||
      '';
    const linkedBranchId =
      draftCustomer.linkedBranchId ??
      draftCustomer.linkedBranch?.id ??
      d.linkedBranchId ??
      d.customerLinkedBranchId ??
      d.targetBranchId ??
      customerLinkedBranchId(matchedCustomer);
    const linkedBranchName =
      draftCustomer.linkedBranchName ??
      draftCustomer.linkedBranch?.name ??
      d.linkedBranchName ??
      d.customerLinkedBranchName ??
      d.targetBranch?.name ??
      customerLinkedBranchName(matchedCustomer) ??
      (linkedBranchId
        ? (branches as any[]).find((b: any) => b.id === linkedBranchId)?.name ?? null
        : null);

    const draftTierId =
      draftCustomer.tierId ||
      draftCustomer.tier?.id ||
      d.customerTierId ||
      matchedCustomer?.tierId ||
      matchedCustomer?.tier?.id ||
      '';
    const draftTierCode =
      draftCustomer.tierCode ||
      draftCustomer.tier?.code ||
      d.customerTierCode ||
      d.customerTier?.code ||
      customerTierCode(matchedCustomer) ||
      '';
    const draftTierName =
      draftCustomer.tierName ||
      draftCustomer.tier?.name ||
      d.customerTierName ||
      customerTierName(matchedCustomer) ||
      '';
    const draftTierLevel =
      customerTierLevel(draftCustomer) ??
      toNullableNumber(d.customerTierLevel ?? d.customerTier?.level) ??
      customerTierLevel(matchedCustomer);
    const resumedTier = draftTierId
      ? {
          id: String(draftTierId),
          code: draftTierCode || undefined,
          name: draftTierName || undefined,
          level: draftTierLevel,
        }
      : null;
    const draftKontak =
      draftCustomer.kontak ??
      draftCustomer.phone ??
      draftCustomer.alternatePhone ??
      matchedCustomer?.kontak ??
      matchedCustomer?.phone ??
      draftCustomer.email ??
      '';
    const searchLabel =
      customerName && draftTierName
        ? `${customerName} (${draftTierName})${draftKontak ? ` — ${draftKontak}` : ''}`
        : customerName && draftKontak
          ? `${customerName} — ${draftKontak}`
          : customerName;

    const outletId = d.branchId ?? d.outletPenjual ?? d.branch?.id ?? '';
    const warehouseId = d.warehouseId ?? d.warehouse?.id ?? '';
    const termId = d.paymentTermId ?? d.paymentTerm?.id ?? '';
    const directTermName = d.termin ?? d.paymentTerm?.name ?? d.paymentTermName ?? '';
    const resolvedTerm =
      (termOptions as any[]).find((t) => t.name === directTermName) ??
      (termOptions as any[]).find((t) => t.id === termId) ??
      [...(allowedTerms as any[]), ...(paymentTerms as any[])].find(
        (t) => t.id === termId,
      );
    const termName = directTermName || resolvedTerm?.name || '';
    const allowedTermName =
      termName &&
      (!termOptions.length ||
        (termOptions as any[]).some((t) => t.name === termName))
        ? termName
        : resolvedTerm?.name || termName;

    const salesId = d.salesPersonId ?? d.sales?.id ?? '';
    const typeId = d.customerTypeId ?? d.customerType?.id ?? '';
    const typeName =
      d.customerType?.name ??
      d.customerTypeName ??
      (customerTypes as any[]).find((t: any) => t.id === typeId)?.name ??
      '';

    const isShipped = Boolean(d.isShipped ?? d.shipping?.isShipped);
    const bearerRaw = d.shippingBearer ?? d.shipping?.shippingBearer ?? '';
    const shippingBearer: '' | 'BUYER' | 'NONE' =
      bearerRaw === 'BUYER' || bearerRaw === 'NONE' ? bearerRaw : '';
    const shippingAddress = d.shippingAddress ?? d.shipping?.shippingAddress ?? '';
    const trackingNumber = d.trackingNumber ?? d.shipping?.trackingNumber ?? '';
    const shippingCostRaw = d.shippingCost ?? d.shipping?.shippingCost;
    const shippingCost = toNullableNumber(shippingCostRaw);
    const expeditionId =
      d.expeditionId ?? d.expedition?.id ?? d.shipping?.expeditionId ?? '';

    const rawItems = Array.isArray(d.items) ? d.items : [];
    const resumedRows: ItemRow[] = rawItems
      .filter((item: any) => item && (item.productId || item.product?.id))
      .map((item: any) => {
        const quantity = toNullableNumber(item.quantity);
        const price = toNullableNumber(item.unitPrice ?? item.price);
        const discount = toNullableNumber(item.discountAmount ?? item.discount);
        const product = item.product && typeof item.product === 'object' ? item.product : {};
        const subtotal =
          toNullableNumber(item.subtotal) ??
          ((quantity ?? 0) * (price ?? 0) - (discount ?? 0));
        const productId = String(item.productId ?? product.id ?? '');
        const catalogProduct =
          catalogRef.current?.products?.find(
            (p: any) => String(p.id) === productId,
          ) ??
          (product?.id ? product : undefined);
        const storedTierPrices = Array.isArray(item.tierPrices)
          ? item.tierPrices
          : Array.isArray(catalogProduct?.tierPrices)
            ? catalogProduct.tierPrices
            : [];
        const basePrice =
          toNullableNumber(item.basePrice) ??
          (catalogProduct ? productT0(catalogProduct) : null);
        const isManualPrice = item.isManualPrice === true;
        const row: ItemRow = {
          id: crypto.randomUUID(),
          productId,
          productSearch: item.productName ?? product.name ?? '',
          barcode: item.barcode ?? product.barcode ?? '',
          productName: item.productName ?? product.name ?? '',
          refCode: item.productSku ?? item.sku ?? product.sku ?? '',
          quantity,
          price,
          basePrice,
          tierPrices: storedTierPrices,
          isManualPrice,
          discount,
          total: Math.max(0, subtotal),
        };
        if (isManualPrice) return row;
        const pricing = resolveItemRowPricing(row, catalogProduct, resumedTier);
        return {
          ...row,
          ...pricing,
          total: Math.max(0, (quantity ?? 0) * (pricing.price ?? 0) - (discount ?? 0)),
        };
      });

    const targetWarehouse =
      d.targetWarehouse && typeof d.targetWarehouse === 'object' ? d.targetWarehouse : {};
    const targetWarehouseId = d.targetWarehouseId ?? targetWarehouse.id ?? '';
    const targetWarehouseName =
      d.targetWarehouseName ?? targetWarehouse.name ?? '';
    const downPaymentRaw = toNullableNumber(
      d.downPaymentAmount ?? d.downPayment ?? d.paymentAmount,
    );
    const downPaymentAmount =
      downPaymentRaw === null ? null : Math.max(0, downPaymentRaw);
    const draftNotes = d.internalNotes ?? d.keterangan ?? d.notes ?? '';
    const draftReceiptNotes = d.receiptNotes ?? d.keteranganStruk ?? '';

    setForm((prev) => ({
      ...prev,
      outletPenjual: outletId || prev.outletPenjual,
      gudang: warehouseId,
      termin: allowedTermName || prev.termin,
      tanggalJatuhTempo: '',
      sales: salesId,
      tipeCustomer: typeName,
      tanggalFaktur:
        typeof d.invoiceDate === 'string' && d.invoiceDate
          ? d.invoiceDate.slice(0, 10)
          : typeof d.transactionDate === 'string' && d.transactionDate
            ? d.transactionDate.slice(0, 10)
            : prev.tanggalFaktur,
      pelanggan: customerName,
      pelangganId: customerId ? String(customerId) : '',
      pelangganTierId: draftTierId ? String(draftTierId) : '',
      pelangganTierCode: draftTierCode || '',
      pelangganTierName: draftTierName || '',
      pelangganTierLevel: draftTierLevel,
      transferOutlet: Boolean(d.isTransferOutlet),
      targetWarehouseId: d.isTransferOutlet ? String(targetWarehouseId || '') : '',
      targetWarehouseName: d.isTransferOutlet ? String(targetWarehouseName || '') : '',
      downPaymentAmount: d.isTransferOutlet ? downPaymentAmount : null,
      barangDikirim: isShipped,
      expeditionId: isShipped ? expeditionId : '',
      shippingBearer: isShipped ? shippingBearer : '',
      shippingCost: isShipped ? shippingCost : null,
      trackingNumber: isShipped ? trackingNumber : '',
      shippingAddress: isShipped ? shippingAddress : '',
      manualFaktur: Boolean(d.isManualNote ?? d.manualFaktur),
      keterangan: draftNotes,
      keteranganStruk: draftReceiptNotes,
    }));
    setSelectedCustomerLinkedBranchId(
      linkedBranchId ? String(linkedBranchId) : null,
    );
    setSelectedCustomerLinkedBranchName(
      linkedBranchName ? String(linkedBranchName) : null,
    );
    selectedCustomerLabelRef.current = searchLabel;
    setCustomerSearch(searchLabel);
    setQuickSearch('');
    const nextRows = resumedRows.length > 0 ? resumedRows : createInitialRows();
    rowsRef.current = nextRows;
    setRows(nextRows);
    setActiveDraftId(String(d.id));
    setDraftsOpen(false);
    setTransferDialogOpen(false);
    repriceRowsForTier(resumedTier, { notify: false });
    saleKeyRef.current = crypto.randomUUID();
  };

  // ── Render ──

  if (!branchesLoading && branchesError) {
    return (
      <div className="flex flex-1 min-h-0 items-center justify-center bg-gray-50 p-6 dark:bg-gray-950">
        <div
          role="alert"
          className="max-w-md rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-700 shadow-sm dark:border-red-800 dark:bg-red-950 dark:text-red-200"
        >
          Gagal memuat daftar outlet: {apiErrorMessage(branchesError, 'Akses ditolak.')}
        </div>
      </div>
    );
  }

  if (!branchesLoading && branches.length === 0) {
    return (
      <div className="flex flex-1 min-h-0 items-center justify-center bg-gray-50 p-6 dark:bg-gray-950">
        <div className="max-w-md rounded-lg border border-gray-200 bg-white px-4 py-3 text-center text-sm text-gray-700 shadow-sm dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          Akun Anda tidak memiliki cabang kontrak aktif (outlet).
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-gray-50 dark:bg-gray-950">
      {/* ═══ Top Alert Banner ═══ */}
      <div className="bg-orange-50 dark:bg-orange-950 border-b border-orange-200 dark:border-orange-800 px-4 py-2 text-center text-sm text-orange-800 dark:text-orange-200">
        Inputkan data lalu tekan tombol <strong>Simpan</strong> untuk menyimpan
        {/* IGDERP-244: catalog freshness + manual refresh (online) */}
        {catalog && (
          <span className="ml-2 text-orange-700 dark:text-orange-300">
            • Katalog {new Date(catalog.cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            <button
              className="ml-1 underline disabled:no-underline disabled:opacity-50"
              disabled={!isOnline || catalogRefreshing}
              title={isOnline ? 'Muat ulang katalog' : 'Butuh online untuk muat ulang'}
              onClick={() => refreshCatalog(gudangRef.current, false)}
            >
              <RefreshCw className={`inline w-3 h-3 ${catalogRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </span>
        )}
      </div>
      {/* IGDERP-239: offline mode + pending-queue banners */}
      {!isOnline && (
        <div className="bg-yellow-50 dark:bg-yellow-950 border-b border-yellow-200 dark:border-yellow-800 px-4 py-2 text-center text-sm text-yellow-800 dark:text-yellow-200">
          Mode offline — Tunai saja. Penjualan akan diantre dan tersinkron otomatis saat online.
          {/* IGDERP-244: catalog freshness — search/scan/dropdown read this offline copy */}
          {catalog && (
            <span className="ml-2 text-yellow-700 dark:text-yellow-300">
              Katalog per {new Date(catalog.cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
        </div>
      )}
      {(pendingCount + failedCount) > 0 && (
        <div className="bg-blue-50 dark:bg-blue-950 border-b border-blue-200 dark:border-blue-800 px-4 py-2 text-sm text-blue-800 dark:text-blue-200">
          <div className="flex items-center justify-center gap-3">
            <button className="underline font-medium" onClick={() => setShowQueue((v) => !v)}>
              {pendingCount > 0 && `${pendingCount} transaksi offline menunggu sync`}
              {pendingCount > 0 && failedCount > 0 && ' • '}
              {failedCount > 0 && `${failedCount} butuh review`}
              {' '}{showQueue ? '▴' : '▾'}
            </button>
            <Button size="sm" variant="outline" onClick={handleSyncNow} disabled={syncing || !isOnline}>
              {syncing ? 'Syncing…' : 'Sync sekarang'}
            </Button>
          </div>
          {/* IGDERP-241 (D5): print-from-queue while items wait */}
          {showQueue && (
            <div className="max-w-xl mx-auto mt-2 text-left bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 rounded">
              {pendingSales.map((s) => (
                <div key={s.clientMutationId} className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-blue-100 last:border-0 text-xs">
                  <span className="font-mono">{s.provisionalNumber}</span>
                  {s.status === 'failed' ? (
                    <span className="text-red-600 dark:text-red-400 font-medium truncate" title={s.lastError || ''}>
                      Butuh review{s.lastError ? ` — ${s.lastError}` : ''}
                    </span>
                  ) : (
                    <span className="text-gray-500 dark:text-gray-400">{new Date(s.createdAt).toLocaleString('id-ID')}</span>
                  )}
                  <a href={`/pos/offline-receipt/${s.clientMutationId}`} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="outline">Cetak</Button>
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 max-w-full">
        {/* ═══ Header Section ═══ */}
        <div className="flex items-start justify-between mb-4">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Pencatatan Transaksi Penjualan</h1>
            <label className="flex items-center gap-2 mt-1 text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
              {/* IGDERP-334: dead control — always disabled until wired */}
              <Checkbox
                checked={form.manualFaktur}
                onCheckedChange={(v) => setForm((prev) => ({ ...prev, manualFaktur: Boolean(v) }))}
                disabled
              />
              Centang untuk menentukan No Faktur Penjualan secara manual
            </label>
            {activeDraftId && (
              <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                Mode Edit Draf
                <button
                  type="button"
                  className="font-medium underline"
                  title="Batalkan edit draf dan mulai transaksi baru"
                  onClick={resetPosTransaction}
                >
                  Batal Edit Draf / Baru
                </button>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {/* IGDERP-334: dead control — always disabled until wired */}
            <Button variant="outline" size="sm" className="text-xs border-primary text-primary hover:bg-primary-50 dark:hover:bg-primary-950" disabled>
              <Copy className="w-3.5 h-3.5 mr-1" />
              Duplikasi Penjualan
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-xs border-primary text-primary hover:bg-primary-50 dark:hover:bg-primary-950"
              onClick={() => saveTransaction('draft')}
              disabled={locked('draf') || isSaving}
              title={activeDraftId ? 'Perbarui draf aktif (F3)' : 'Simpan draf penjualan (F3)'}
            >
              <FileText className="w-3.5 h-3.5 mr-1" />
              {isSaving ? 'Menyimpan…' : 'Draf Penjualan'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-xs border-primary text-primary hover:bg-primary-50 dark:hover:bg-primary-950"
              onClick={() => setDraftsOpen(true)}
              disabled={!isOnline}
              title={!isOnline ? 'Draf memerlukan koneksi online' : 'Lihat draf penjualan'}
            >
              <List className="w-3.5 h-3.5 mr-1" />
              Draf ({draftCount})
            </Button>
            {/* IGDERP-334: dead control — always disabled until wired */}
            <Button size="sm" className="text-xs bg-primary text-primary-foreground hover:bg-primary-700" disabled>
              <Repeat className="w-3.5 h-3.5 mr-1" />
              Tukar Tambah
            </Button>
          </div>
        </div>

        {/* ═══ Form Grid ═══ */}
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm mb-4">
          <div className="p-4">
            {/* Row 1 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-3">
              {/* Outlet Penjual */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('outlet') && (<span className="text-red-500 dark:text-red-400">*</span>)} Outlet Penjual
                </Label>
                <FormSelect
                  value={form.outletPenjual}
                  onChange={(e) => handleOutletChange(e.target.value)}
                  disabled={locked('outlet') || singleBranchLocked}
                >
                  <option value="">Please select</option>
                  {branches.map((b: any) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </FormSelect>
              </div>

              {/* Termin */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('termin') && (<span className="text-red-500 dark:text-red-400">*</span>)} Termin
                </Label>
                <div
                  className="flex items-center gap-1"
                  title={
                    form.transferOutlet
                      ? 'Hapus centang Transfer Outlet untuk mengubah termin'
                      : undefined
                  }
                >
                  <FormSelect wrapperClassName="flex-1"
                    value={form.termin}
                    onChange={(e) => setForm((prev) => ({ ...prev, termin: e.target.value }))}
                    disabled={
                      locked('termin') ||
                      termLocked ||
                      termOptions.length <= 1 ||
                      form.transferOutlet
                    }
                    title={
                      form.transferOutlet
                        ? 'Hapus centang Transfer Outlet untuk mengubah termin'
                        : undefined
                    }
                  >
                    {/* IGDERP-349: keep Tunai selectable even when the master
                        list lacks it, without duplicating once it exists. */}
                    {termOptions.length === 0 ? (
                      <>
                        {!(paymentTerms as any[]).some((pt) => String(pt.name || '').trim().toLowerCase() === 'tunai') && (
                          <option value="Tunai">Tunai</option>
                        )}
                        {(paymentTerms as any[]).map((pt: any) => (
                          <option key={pt.id} value={pt.name}>{pt.name}</option>
                        ))}
                      </>
                    ) : (
                      termOptions.map((t: any) => (
                        <option key={t.id} value={t.name}>{t.name}</option>
                      ))
                    )}
                  </FormSelect>
                  <Info className="w-4 h-4 text-gray-400 dark:text-gray-500 shrink-0 cursor-help" />
                </div>
              </div>

              {/* Jatuh Tempo */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">Tanggal Jatuh Tempo</Label>
                <Input
                  type="date"
                  value={computedDueDate}
                  disabled
                  data-caps="off"
                  className="h-9 text-sm"
                />
              </div>

              {/* Sales */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('sales') && (<span className="text-red-500 dark:text-red-400">*</span>)} Sales
                </Label>
                <div className="flex items-center gap-1">
                  <FormSelect wrapperClassName="flex-1"
                    value={form.sales}
                    onChange={(e) => setForm((prev) => ({ ...prev, sales: e.target.value }))}
                    disabled={locked('sales')}
                  >
                    <option value="">Please select</option>
                    {salesPersons.map((sp: any) => (
                      <option key={sp.id} value={sp.id}>{sp.fullName}{sp.position ? ` · ${sp.position}` : ''}</option>
                    ))}
                  </FormSelect>
                  <Info className="w-4 h-4 text-gray-400 dark:text-gray-500 shrink-0 cursor-help" />
                </div>
              </div>

              {/* Tipe Customer */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('tipe_pelanggan') && (<span className="text-red-500 dark:text-red-400">*</span>)} Tipe Customer
                </Label>
                <FormSelect
                  value={form.tipeCustomer}
                  onChange={(e) => setForm((prev) => ({ ...prev, tipeCustomer: e.target.value }))}
                  disabled={locked('tipe_pelanggan')}
                >
                  <option value="">Please select</option>
                  {customerTypes.map((st: any) => (
                    <option key={st.id} value={st.name}>{st.name}</option>
                  ))}
                </FormSelect>
              </div>
            </div>

            {/* Row 2 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
              {/* Gudang */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('gudang') && (<span className="text-red-500 dark:text-red-400">*</span>)} Gudang
                </Label>
                <FormSelect
                  value={form.gudang}
                  onChange={(e) => setForm((prev) => ({ ...prev, gudang: e.target.value }))}
                  disabled={!form.outletPenjual || locked('gudang')}
                >
                  <option value="">{form.outletPenjual ? 'Pilih Gudang' : 'Tentukan Outlet Penjual'}</option>
                  {warehouses.map((w: any) => (
                    <option key={w.id} value={w.id} disabled={!!w.hasActiveOpname}>
                      {w.name}{w.hasActiveOpname ? ` · opname ${w.activeOpnameNumber || 'berjalan'}` : ''}
                    </option>
                  ))}
                </FormSelect>
              </div>

              {/* Tanggal Faktur */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('tanggal_faktur') && (<span className="text-red-500 dark:text-red-400">*</span>)} Tanggal Faktur
                </Label>
                <Input
                  type="date"
                  value={form.tanggalFaktur}
                  onChange={(e) => setForm((prev) => ({ ...prev, tanggalFaktur: e.target.value }))}
                  disabled={locked('tanggal_faktur')}
                  data-caps="off"
                  className="h-9 text-sm"
                />
              </div>

              {/* Pelanggan */}
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  {required('pelanggan') && (<span className="text-red-500 dark:text-red-400">*</span>)} Pelanggan
                </Label>
                <div className="flex items-center gap-1.5">
                  <CustomerSearchCombobox
                    value={customerSearch}
                    onChange={handleCustomerSearchChange}
                    results={customerResults}
                    loading={
                      customerSearch.trim().length >= 2 &&
                      (customerSearch !== debouncedCustomerSearch || customerFetching)
                    }
                    onSelect={handleSelectCustomer}
                    disabled={locked('pelanggan')}
                    placeholder="Cari pelanggan..."
                    className="flex-1"
                    inputClassName="h-9 text-sm"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0 border-primary px-2 text-primary"
                    onClick={() => setQuickAddCustomerOpen(true)}
                    disabled={!isOnline || locked('pelanggan')}
                    title={
                      !isOnline
                        ? 'Tambah Pelanggan memerlukan koneksi online'
                        : 'Tambah Pelanggan'
                    }
                  >
                    <Plus className="h-4 w-4" />
                    Tambah
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0 px-2"
                    onClick={() => setCustomerPickerOpen(true)}
                    disabled={locked('pelanggan')}
                    title="Daftar Pelanggan"
                    aria-label="Daftar Pelanggan"
                  >
                    <Users className="h-4 w-4" />
                  </Button>
                </div>
                {form.pelangganId && selectedCustomerLinkedBranchId && (
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-gray-400">
                    <Badge
                      variant="outline"
                      className="h-4 border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
                    >
                      Outlet
                    </Badge>
                    <span className="truncate">{form.pelanggan}</span>
                    {selectedCustomerBranchName && (
                      <span className="truncate text-gray-500 dark:text-gray-400">
                        → {selectedCustomerBranchName}
                      </span>
                    )}
                  </div>
                )}
                {/* Checkboxes below pelanggan */}
                <div className="flex flex-wrap items-center gap-4 mt-1.5">
                  <label
                    className={`flex items-center gap-1.5 text-xs ${
                      canUseTransferOutlet
                        ? 'text-gray-600 dark:text-gray-400 cursor-pointer'
                        : 'text-gray-400 dark:text-gray-500 cursor-not-allowed'
                    }`}
                    title={transferDisabledReason}
                  >
                    <Checkbox
                      checked={form.transferOutlet}
                      onCheckedChange={(v) => {
                        if (!v) {
                          setForm((prev) => ({
                            ...prev,
                            transferOutlet: false,
                            targetWarehouseId: '',
                            targetWarehouseName: '',
                            downPaymentAmount: null,
                          }));
                          return;
                        }
                        if (!canUseTransferOutlet) return;
                        setTransferDialogOpen(true);
                      }}
                      disabled={!canUseTransferOutlet}
                      title={transferDisabledReason}
                    />
                    Transfer Outlet
                  </label>
                  {form.transferOutlet && form.targetWarehouseName && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-600 dark:text-gray-400">
                      <span className="max-w-[200px] truncate">
                        Gudang Tujuan: {form.targetWarehouseName}
                      </span>
                      <button
                        type="button"
                        className="underline text-primary hover:text-primary-800 dark:hover:text-primary-200"
                        onClick={() => setTransferDialogOpen(true)}
                      >
                        Edit
                      </button>
                    </span>
                  )}
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
                    <Checkbox
                      checked={form.barangDikirim}
                      onCheckedChange={(v) => {
                        if (Boolean(v)) {
                          openShippingModal();
                        } else {
                          setForm((prev) => ({ ...prev, barangDikirim: false, shippingCost: null }));
                        }
                      }}
                      disabled={locked('pengiriman')}
                    />
                    Barang Dikirim
                  </label>
                  {form.barangDikirim && !locked('pengiriman') && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-600 dark:text-gray-400">
                      <span>
                        {expeditions.find((e) => e.id === form.expeditionId)?.name || '-'}
                        {' · '}
                        {form.shippingBearer === 'BUYER'
                          ? `Ditanggung Pembeli${shippingCostValue > 0 ? ` (${formatCurrency(shippingCostValue)})` : ''}`
                          : form.shippingBearer === 'NONE'
                            ? 'Tanpa Ongkir'
                            : ''}
                      </span>
                      <button
                        type="button"
                        className="underline text-primary hover:text-primary-800 dark:hover:text-primary-200"
                        onClick={openShippingModal}
                      >
                        Ubah
                      </button>
                    </span>
                  )}
                  {form.pelangganId && posDepositBalance !== undefined && (
                    <span className="ml-auto text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950 border border-red-100 rounded-md px-2 py-0.5">
                      Saldo Deposit: {formatCurrency(posDepositBalance)}
                    </span>
                  )}
                </div>
              </div>

              {/* Spacer for remaining columns */}
              <div className="lg:col-span-2"></div>
            </div>

          </div>
        </div>

        {/* ═══ Product Search Bar ═══ */}
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm mb-4">
          <div className="p-4 pb-0">
            <div className="relative">
              <Input
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickClean.length >= 2) {
                    e.preventDefault();
                    flushQuickClean();
                  }
                }}
                data-caps="off"
                placeholder={
                  form.outletPenjual && form.gudang
                    ? 'Qty + spasi + Scan Barcode atau Ketik Nama Barang'
                    : 'Pilih Outlet Penjual dan Gudang terlebih dahulu'
                }
                disabled={!form.outletPenjual || !form.gudang}
                title={!form.outletPenjual || !form.gudang ? 'Pilih Outlet Penjual dan Gudang terlebih dahulu' : undefined}
                className="h-10 text-sm pr-10 border-primary-200 dark:border-primary-800 focus:border-primary disabled:opacity-60"
              />
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary" />
              {/* Quick search results — Stitch design 1:1, labels use membership tier name.
                  Inside .relative so absolute top-full anchors to the input. */}
              {quickClean.length >= 2 && form.outletPenjual && form.gudang && (
              <div className="absolute left-0 right-0 top-full z-40 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl overflow-hidden mt-1">
                <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-500 dark:text-gray-400">Hasil Pencarian Produk</span>
                    {isQuickSearchPending && quickResults.length > 0 && (
                      <span className="text-xs text-gray-400 dark:text-gray-500">· Mencari...</span>
                    )}
                  </div>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {showMemberTierPrice && selectedTier?.name
                      ? `Barcode · Harga User · Harga ${selectedTier.name} · Stok`
                      : 'Barcode · Harga User · Stok'}
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto">
                {quickResults.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-gray-500 dark:text-gray-400">
                    {isQuickSearchPending ? 'Mencari produk...' : 'Produk tidak ditemukan'}
                  </div>
                ) : (
                quickResults.map((p: any, i: number) => {
                  const t0 = productT0(p);
                  const t1 = productT1(p, selectedTier);
                  const stok = p.available ?? null;
                  const memName = selectedTier?.name;
                  return (
                  <button
                    key={p.id || i}
                    type="button"
                    className="w-full text-left px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex flex-col gap-1 border-b border-gray-200 dark:border-gray-700 last:border-b-0"
                    onClick={() => handleQuickSearchSelect(p)}
                  >
                    <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{p.name || p.productName}</span>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                      {p.barcode && <span className="text-gray-500 dark:text-gray-400">Barcode: {p.barcode}</span>}
                      {p.barcode && <span className="text-gray-500 dark:text-gray-400">·</span>}
                      <span className="text-gray-900 dark:text-gray-100">User: {t0 !== null ? formatCurrency(t0) : '-'}</span>
                      {showMemberTierPrice && memName && t1 !== null && <span className="text-gray-500 dark:text-gray-400">·</span>}
                      {showMemberTierPrice && memName && t1 !== null && <span className="text-red-600 dark:text-red-400">{memName}: {formatCurrency(t1)}</span>}
                      <span className="text-gray-500 dark:text-gray-400">·</span>
                      <span className={stok !== null && Number(stok) > 0 ? 'text-green-700 dark:text-green-300' : 'text-red-600 dark:text-red-400'}>
                        stok : {stok !== null ? Number(stok) : '-'}
                      </span>
                    </div>
                  </button>
                  );
                }))}
                </div>
              </div>
            )}
            </div>
          </div>

          {/* ═══ Daftar Barang Table ═══ */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-bold text-gray-800 dark:text-gray-200">Daftar Barang</h2>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
                  {/* IGDERP-334: dead control — always disabled until wired */}
                  <Checkbox disabled />
                  Tampilkan Data Bahan
                </label>
                <button
                  className="text-xs text-primary hover:text-primary-800 dark:hover:text-primary-200 underline flex items-center gap-1"
                  disabled={locked('isi_excel')}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Isi Table via Excel
                </button>
              </div>
            </div>

            {/* Scrollable Table */}
            <div className="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded-lg">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-950 border-b border-gray-200 dark:border-gray-700">
                    <th className="w-10 px-2 py-2 text-center"></th>
                    <th className="w-10 px-2 py-2 text-center text-xs font-semibold text-gray-600 dark:text-gray-400">No</th>
                    <th className="px-2 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400 min-w-[250px]">
                      <span className="text-red-500 dark:text-red-400">*</span> Barcode / Nama Produk / Kode Ref
                    </th>
                    <th className="w-20 px-2 py-2 text-center text-xs font-semibold text-gray-600 dark:text-gray-400">
                      <span className="text-red-500 dark:text-red-400">*</span> Jumlah
                    </th>
                    <th className="w-28 px-2 py-2 text-right text-xs font-semibold text-gray-600 dark:text-gray-400">@Harga</th>
                    <th className="w-24 px-2 py-2 text-right text-xs font-semibold text-gray-600 dark:text-gray-400">@Diskon</th>
                    <th className="w-28 px-2 py-2 text-right text-xs font-semibold text-gray-600 dark:text-gray-400">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={row.id} className="border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50/50 dark:hover:bg-gray-800/50">
                      {/* Delete button */}
                      <td className="px-2 py-1.5 text-center">
                        {(row.productName || row.barcode) && (
                          <button
                            onClick={() => removeRow(i)}
                            className="w-6 h-6 rounded-full bg-red-50 dark:bg-red-950 hover:bg-red-100 dark:hover:bg-red-950 flex items-center justify-center"
                          >
                            <Trash2 className="w-3 h-3 text-red-500 dark:text-red-400" />
                          </button>
                        )}
                      </td>

                      {/* Row number */}
                      <td className="px-2 py-1.5 text-center text-xs text-gray-500 dark:text-gray-400">{i + 1}</td>

                      {/* Product field — read-only (products added via top quick-search / scan) */}
                      <td className="px-2 py-1.5">
                        {row.productName || row.barcode ? (
                          <div>
                            <div className="text-xs font-medium text-gray-900 dark:text-gray-100">{row.productName || '-'}</div>
                            <div className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                              {[row.barcode, row.refCode].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400 dark:text-gray-500">—</span>
                        )}
                      </td>

                      {/* Qty */}
                      <td className="px-2 py-1.5">
                        <NumberInput
                          integer={true}
                          value={row.quantity}
                          onValueChange={(v) => updateRow(i, 'quantity', v)}
                          disabled={locked('jumlah')}
                          data-caps="off"
                          placeholder="0"
                          className="w-full h-8 px-2 border border-gray-300 dark:border-gray-600 rounded text-xs text-center focus:ring-2 focus:ring-primary focus:border-primary"
                        />
                      </td>

                      {/* Price */}
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          <CurrencyInput
                            value={row.price}
                            onValueChange={(v) => updateRow(i, 'price', v)}
                            disabled={locked('harga')}
                            data-caps="off"
                            placeholder="0"
                            className="w-full h-8 px-2 border border-gray-300 dark:border-gray-600 rounded text-xs text-right focus:ring-2 focus:ring-primary focus:border-primary"
                          />
                          {row.productId && row.isManualPrice && !locked('harga') && (
                            <button
                              type="button"
                              onClick={() => resetRowToTierPrice(i)}
                              title="Kembalikan ke harga tier"
                              aria-label="Kembalikan ke harga tier"
                              className="shrink-0 h-8 w-8 inline-flex items-center justify-center rounded border border-gray-300 dark:border-gray-600 text-gray-500 hover:text-primary hover:border-primary"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Discount */}
                      <td className="px-2 py-1.5">
                        <CurrencyInput
                          value={row.discount}
                          onValueChange={(v) => updateRow(i, 'discount', v)}
                          disabled={locked('diskon')}
                          data-caps="off"
                          placeholder="0"
                          className="w-full h-8 px-2 border border-gray-300 dark:border-gray-600 rounded text-xs text-right focus:ring-2 focus:ring-primary focus:border-primary"
                        />
                      </td>

                      {/* Total */}
                      <td className="px-2 py-1.5 text-right text-xs font-medium text-gray-800 dark:text-gray-200">
                        {formatCurrency(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* ═══ Bottom Section: Notes + Summary ═══ */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          {/* Notes */}
          <div className="md:col-span-2 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-4 space-y-4">
            <div>
              <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-2 block">Catatan Internal</Label>
              <Textarea
                value={form.keterangan}
                onChange={(e) => setForm((prev) => ({ ...prev, keterangan: e.target.value }))}
                disabled={locked('catatan_internal')}
                className="w-full min-h-[80px] resize-y"
                placeholder="Catatan untuk tim internal (tidak tercetak di struk)..."
              />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-2 block">Catatan Struk</Label>
              <Textarea
                value={form.keteranganStruk}
                onChange={(e) => setForm((prev) => ({ ...prev, keteranganStruk: e.target.value }))}
                disabled={locked('catatan_struk')}
                className="w-full min-h-[80px] resize-y"
                placeholder="Catatan yang tercetak di struk pembeli..."
              />
            </div>
          </div>

          {/* Summary */}
          <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-4">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Total Qty :</span>
                <span className="font-semibold">{totalQty}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Sub Total :</span>
                <span className="font-semibold">{formatCurrency(subTotal)}</span>
              </div>
              <hr className="my-2" />
              {form.transferOutlet && (
                <div className="flex items-center justify-between gap-2">
                  <Label
                    className="text-xs font-medium text-gray-700 dark:text-gray-300"
                    title="Isi 0 untuk kredit penuh"
                  >
                    Uang Muka (DP)
                  </Label>
                  <CurrencyInput
                    value={form.downPaymentAmount}
                    onValueChange={(v) =>
                      setForm((prev) => ({
                        ...prev,
                        downPaymentAmount: v,
                      }))
                    }
                    data-caps="off"
                    placeholder="0"
                    className="h-8 w-32 text-right text-xs"
                  />
                </div>
              )}
              {/* IGDERP-388: options from the payment_methods master (surface pos) */}
              {/* IGDERP-239: offline forces Tunai (other methods need online) */}
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300">Metode Bayar</Label>
                <FormSelect
                  value={isCreditTerm && !transferDpActive ? 'credit' : paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  disabled={
                    (isCreditTerm && !transferDpActive) ||
                    !isOnline ||
                    locked('metode_bayar')
                  }
                  title={
                    form.transferOutlet && !transferDpActive
                      ? 'Kredit penuh — isi Uang Muka (DP) untuk memilih metode bayar'
                      : !isOnline
                        ? 'Offline: Tunai saja'
                        : undefined
                  }
                >
                  {Object.entries(
                    isCreditTerm && !transferDpActive
                      ? { ...PAYMENT_LABELS, credit: 'Kredit' }
                      : PAYMENT_LABELS,
                  ).map(([key, label]) => (
                    <option key={key} value={key} disabled={key !== 'cash' && !isOnline}>{label}</option>
                  ))}
                </FormSelect>
              </div>
              {!isOnline && (
                <p className="text-[11px] text-yellow-700 dark:text-yellow-300">Offline: pembayaran Tunai saja — opsi lain aktif lagi saat online.</p>
              )}
              {form.barangDikirim && shippingCostValue > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Ongkir :</span>
                  <span className="font-semibold">{formatCurrency(shippingCostValue)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold">
                <span>Total :</span>
                <span className="text-primary font-bold">{formatCurrency(grandTotal)}</span>
              </div>
              {hasPermission('action.pos.create') && (
                <Button
                  onClick={() => saveTransaction('completed')}
                  size="sm"
                  disabled={isSaving}
                  className="w-full bg-primary text-primary-foreground hover:bg-primary-700 disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5 mr-1" />
                  {isSaving ? 'Menyimpan…' : activeDraftId ? 'Simpan Final' : 'Simpan'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ═══ Status Bar ═══ */}
      <div className="shrink-0 bg-primary text-primary-foreground text-xs py-2 px-4 flex items-center gap-6">
        <span><strong>F2</strong> = Simpan</span>
        <span><strong>F3</strong> = Draf Penjualan</span>
        <span><strong>F5</strong> = Refresh</span>
        <div className="ml-auto text-primary-200">ORBIT - POS</div>
      </div>

      {/* ═══ Dialog Pengiriman Barang ═══ */}
      <Dialog
        open={shippingModalOpen}
        onOpenChange={(open) => {
          if (!open) setShippingModalOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md p-4 gap-3">
          <DialogHeader>
            <DialogTitle className="text-base">Pengiriman Barang</DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5">
            <div className="grid grid-cols-[130px_1fr] items-center gap-2">
              <Label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                <span className="text-red-500 dark:text-red-400">*</span>Ekspedisi
              </Label>
              <FormSelect
                value={shippingDraft.expeditionId}
                onChange={(e) =>
                  setShippingDraft((prev) => ({ ...prev, expeditionId: e.target.value }))
                }
                placeholder="Pilih Ekspedisi"
                className="h-9 text-sm"
              >
                {expeditions.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </FormSelect>
            </div>
            <div className="grid grid-cols-[130px_1fr] items-center gap-2">
              <Label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                <span className="text-red-500 dark:text-red-400">*</span>Ongkir
              </Label>
              <FormSelect
                value={shippingDraft.shippingBearer}
                onChange={(e) => {
                  const value = e.target.value as '' | 'BUYER' | 'NONE';
                  setShippingDraft((prev) => ({
                    ...prev,
                    shippingBearer: value,
                    ...(value === 'NONE' ? { shippingCost: null } : {}),
                  }));
                }}
                placeholder="Pilih Ongkir"
                className="h-9 text-sm"
              >
                <option value="BUYER">Ditanggung Pembeli</option>
                <option value="NONE">Tanpa Ongkir</option>
              </FormSelect>
            </div>
            {shippingDraft.shippingBearer === 'BUYER' && (
              <div className="grid grid-cols-[130px_1fr] items-center gap-2">
                <Label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                  Nominal Ongkir (Rp)
                </Label>
                <CurrencyInput
                  value={shippingDraft.shippingCost}
                  onValueChange={(v) =>
                    setShippingDraft((prev) => ({ ...prev, shippingCost: v }))
                  }
                  data-caps="off"
                  placeholder="0 (opsional / COD kurir)"
                  className="h-9 text-sm"
                />
              </div>
            )}
            <div className="grid grid-cols-[130px_1fr] items-start gap-2">
              <Label className="text-xs font-medium text-gray-700 dark:text-gray-300 pt-2">
                Alamat Pengiriman
              </Label>
              <Textarea
                rows={3}
                maxLength={500}
                value={shippingDraft.shippingAddress}
                onChange={(e) =>
                  setShippingDraft((prev) => ({ ...prev, shippingAddress: e.target.value }))
                }
                placeholder="Alamat pengiriman (opsional)"
                className="text-sm resize-none"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShippingModalOpen(false)}
            >
              Batal (Esc)
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (!shippingDraft.expeditionId) {
                  toast.error('Ekspedisi wajib dipilih');
                  return;
                }
                const bearer = shippingDraft.shippingBearer;
                if (!bearer) {
                  toast.error('Ongkir wajib dipilih');
                  return;
                }
                setForm((prev) => ({
                  ...prev,
                  barangDikirim: true,
                  expeditionId: shippingDraft.expeditionId,
                  shippingBearer: bearer,
                  shippingCost: bearer === 'BUYER' ? shippingDraft.shippingCost : null,
                  shippingAddress: shippingDraft.shippingAddress,
                  trackingNumber: '',
                }));
                setShippingModalOpen(false);
              }}
            >
              OK
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ═══ Dialog Gudang Tujuan Transfer Outlet ═══ */}
      <TransferOutletDialog
        open={transferDialogOpen}
        onOpenChange={setTransferDialogOpen}
        targetBranchId={selectedCustomerLinkedBranchId || ''}
        targetBranchName={selectedCustomerBranchName}
        selectedWarehouseId={form.targetWarehouseId}
        onConfirm={(warehouse) => {
          setForm((prev) => ({
            ...prev,
            transferOutlet: true,
            targetWarehouseId: warehouse.id,
            targetWarehouseName: warehouse.name,
          }));
          setTransferDialogOpen(false);
        }}
      />

      <QuickAddCustomerDialog
        open={quickAddCustomerOpen}
        onOpenChange={setQuickAddCustomerOpen}
        onCreated={(customer) => {
          void appendCustomerToCatalogCache(form.gudang, customer);
          if (catalogRef.current && customer?.id) {
            const existing = Array.isArray(catalogRef.current.customers)
              ? catalogRef.current.customers
              : [];
            applyCatalog({
              ...catalogRef.current,
              customers: [
                customer,
                ...existing.filter((c: any) => c.id !== customer.id),
              ],
            });
          }
          handleSelectCustomer(customer);
          queryClient.invalidateQueries({ queryKey: ['pos-customers'] });
        }}
      />
      <CustomerPickerModal
        open={customerPickerOpen}
        onOpenChange={setCustomerPickerOpen}
        onSelect={handleSelectCustomer}
        isOnline={isOnline}
        offlineCustomers={catalog?.customers}
      />

      {/* ═══ Drawer Draf Penjualan ═══ */}
      <PosDraftsDrawer
        open={draftsOpen}
        onOpenChange={setDraftsOpen}
        selectedOutletId={form.outletPenjual}
        onResume={handleResumeDraft}
        onDeleted={(id) => {
          if (id === activeDraftId) setActiveDraftId(null);
        }}
      />
    </div>
  );
}
