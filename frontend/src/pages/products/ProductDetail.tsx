import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Package,
  Loader2,
  SlidersHorizontal,
  History,
  Search,
  Save,
  X,
} from 'lucide-react';
import { productsService } from '../../services/products.service';
import { suppliersService } from '../../services/suppliers.service';
import { customerTiersService } from '../../services/customer-tiers.service';
import { unitsService } from '../../services/units.service';
import { colorsService } from '../../services/colors.service';
import { productGradesService } from '../../services/productGrades.service';
import { api } from '../../services/api';

// IGDERP-374: Stitch rework — /products/:id is a single editable page with
// 2 tabs (Detail Produk form + Aktifitas Stok table). /products/:id/edit
// redirects here. Dropped vs old view (explicit): batch/expiry inputs (no
// product column — lot-level), size master, subCategory, tracking flags,
// minStock/low-stock, margin, branch carousel, sales stats.

// ── number helpers (id-ID thousand separator) ──
const formatNum = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return '';
  const digits = String(v).replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const parseNum = (v: string | number | null | undefined): number => {
  if (typeof v === 'number') return v;
  const digits = String(v ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

// ── Stitch Jenis options + mapping from backend activity types ──
const JENIS_OPTIONS = [
  'Stok Keluar',
  'Pembatalan Stok Keluar',
  'Penjualan',
  'Pemindahan Barang',
  'Koreksi Stok',
  'Faktur Pembelian',
];
function mapJenis(a: any): string {
  const t = String(a?.type || '');
  if (t.startsWith('SALES')) return 'Penjualan';
  if (t === 'STOCK_OUT') return 'Stok Keluar';
  if (t === 'STOCK_IN') return 'Faktur Pembelian';
  if (t === 'STOCK_TRANSFER') return 'Pemindahan Barang';
  if (t === 'STOCK_ADJUSTMENT' || t === 'STOCK_CHANGE') return 'Koreksi Stok';
  const d = String(a?.description || '').toLowerCase();
  if (d.includes('pembatalan') || d.includes('retur')) return 'Pembatalan Stok Keluar';
  if (d.includes('penjualan') || d.includes('terjual')) return 'Penjualan';
  if (d.includes('pemindahan') || d.includes('transfer')) return 'Pemindahan Barang';
  if (d.includes('koreksi') || d.includes('penyesuaian')) return 'Koreksi Stok';
  if (d.includes('faktur') || d.includes('pembelian')) return 'Faktur Pembelian';
  return 'Stok Keluar';
}
function activityKode(a: any): string {
  const m = String(a?.description || '').match(/\(([^)]+)\)/);
  if (m) return m[1];
  const ref = String(a?.referenceId || a?.id || '');
  return ref.slice(0, 8).toUpperCase() || '-';
}
const activityOperator = (a: any): string =>
  a?.branch?.name || (a?.createdBy ? String(a.createdBy).slice(0, 8) : '-') || '-';

function formatStockDate(v: string): string {
  try {
    const d = new Date(v);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} +0700`;
  } catch {
    return String(v);
  }
}

interface DetailForm {
  name: string;
  printedName: string;
  sku: string;
  barcode: string;
  unitId: string;
  categoryId: string;
  brandId: string;
  colorId: string;
  supplierId: string;
  gradeId: string;
  costPrice: string;
  sellingPrice: string;
  minSellingPrice: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  weightGrams: string;
  packageWeightGrams: string;
  description: string;
  isActive: boolean;
  isService: boolean;
  tierPrice: Record<string, string>;
  tierWarranty: Record<string, string>;
}

const emptyForm = (): DetailForm => ({
  name: '',
  printedName: '',
  sku: '',
  barcode: '',
  unitId: '',
  categoryId: '',
  brandId: '',
  colorId: '',
  supplierId: '',
  gradeId: '',
  costPrice: '',
  sellingPrice: '',
  minSellingPrice: '',
  lengthCm: '',
  widthCm: '',
  heightCm: '',
  weightGrams: '',
  packageWeightGrams: '',
  description: '',
  isActive: true,
  isService: false,
  tierPrice: {},
  tierWarranty: {},
});

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'detail' | 'stock'>('detail');
  const [form, setForm] = useState<DetailForm>(emptyForm);
  const [formReady, setFormReady] = useState(false);
  const initialRef = useRef<DetailForm>(emptyForm());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Stock tab: search + filter modal (draft applied on Terapkan)
  const [stockSearch, setStockSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterJenis, setFilterJenis] = useState('');
  const [filterOperator, setFilterOperator] = useState('');
  const [draftJenis, setDraftJenis] = useState('');
  const [draftOperator, setDraftOperator] = useState('');

  // ── data hooks ──
  const { data: product, isLoading } = useQuery({
    queryKey: ['product', id],
    queryFn: () => productsService.getById(id!),
    enabled: !!id,
  });
  const { data: activityData, isLoading: loadingActivity } = useQuery({
    queryKey: ['product-activity', id],
    queryFn: async () => {
      const response = await api.get(`/products/${id}/activity`, {
        params: { page: 1, limit: 50 },
      });
      return response.data;
    },
    enabled: !!id,
    staleTime: 30000,
  });
  const { data: tiersData } = useQuery({
    queryKey: ['customer-tiers-active'],
    queryFn: () => customerTiersService.getAll({ limit: 50 }),
    staleTime: 300000,
  });
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      const res = await api.get('/categories');
      return res.data.data || res.data || [];
    },
  });
  const { data: brands } = useQuery({
    queryKey: ['brands'],
    queryFn: async () => {
      const res = await api.get('/brands');
      return res.data.data || res.data || [];
    },
  });
  const { data: unitsResp } = useQuery({
    queryKey: ['units'],
    queryFn: () => unitsService.getAll({ limit: 100 }),
    staleTime: 300000,
  });
  const { data: colorsResp } = useQuery({
    queryKey: ['colors'],
    queryFn: () => colorsService.getAll({ limit: 100 }),
    staleTime: 300000,
  });
  const { data: suppliers } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      try {
        const res = await suppliersService.getAll({ limit: 100, page: 1 });
        return res.data || [];
      } catch {
        return [];
      }
    },
  });
  const { data: grades = [] } = useQuery({
    queryKey: ['product-grades', 'active'],
    queryFn: () => productGradesService.list({ activeOnly: true }),
    staleTime: 300000,
  });

  const activeTiers = useMemo(() => {
    const list = (tiersData?.data || []).filter(
      (t: any) => t.isActive !== false && Number(t.discountPercentage) > 0,
    );
    // Stitch order: highest discount first (Lead … Platinum)
    return [...list].sort(
      (a: any, b: any) => Number(b.discountPercentage) - Number(a.discountPercentage),
    );
  }, [tiersData]);

  // ── init form from product ──
  useEffect(() => {
    if (!product || formReady) return;
    const p: any = product;
    const tierPrice: Record<string, string> = {};
    const tierWarranty: Record<string, string> = {};
    for (const t of activeTiers) {
      const stored = p?.memberPricing?.[t.id];
      const selling = Number(p?.sellingPrice) || 0;
      let price = 0;
      if (typeof stored === 'number' && stored > 0) price = stored;
      else if (stored && typeof stored.price === 'number' && stored.price > 0) price = stored.price;
      else if (stored && typeof stored.discount === 'number')
        price = Math.round(selling * (1 - Number(stored.discount) / 100));
      else price = Math.round(selling * (1 - Number(t.discountPercentage) / 100));
      tierPrice[t.id] = price > 0 ? formatNum(price) : '';
      const key = String(t.code || t.name || '').toLowerCase();
      const w = p?.warrantyByTier?.[key];
      tierWarranty[t.id] = w != null && w !== '' ? String(w) : '';
    }
    const next: DetailForm = {
      name: p?.name || '',
      printedName: p?.printedName || '',
      sku: p?.sku || '',
      barcode: p?.barcode || '',
      unitId: p?.unitId || p?.unit?.id || '',
      categoryId: p?.categoryId || '',
      brandId: p?.brandId || '',
      colorId: p?.colorId || p?.color?.id || '',
      supplierId: p?.supplierId || '',
      gradeId: p?.gradeId || '',
      costPrice: p?.costPrice != null ? formatNum(p.costPrice) : '',
      sellingPrice: p?.sellingPrice != null ? formatNum(p.sellingPrice) : '',
      minSellingPrice: p?.minSellingPrice != null ? formatNum(p.minSellingPrice) : '',
      lengthCm: p?.lengthCm != null ? String(p.lengthCm) : '',
      widthCm: p?.widthCm != null ? String(p.widthCm) : '',
      heightCm: p?.heightCm != null ? String(p.heightCm) : '',
      weightGrams: p?.weightGrams != null ? String(p.weightGrams) : '',
      packageWeightGrams: p?.packageWeightGrams != null ? String(p.packageWeightGrams) : '',
      description: p?.description || '',
      isActive: p?.isActive !== false,
      isService: !!p?.isService,
      tierPrice,
      tierWarranty,
    };
    initialRef.current = next;
    setForm(next);
    setFormReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, activeTiers.length]);

  const set = (patch: Partial<DetailForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setSaveError(null);
  };

  const mutation = useMutation({
    mutationFn: (data: any) => productsService.update(id!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product', id] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e: any) => {
      setSaveError(e?.response?.data?.message || e?.message || 'Gagal menyimpan perubahan');
    },
  });

  const handleSave = () => {
    if (!form.name.trim()) {
      setSaveError('Nama Produk wajib diisi');
      return;
    }
    if (!form.categoryId) {
      setSaveError('Kategori wajib dipilih');
      return;
    }
    const cost = parseNum(form.costPrice);
    const sell = parseNum(form.sellingPrice);
    const min = parseNum(form.minSellingPrice);
    if (!cost || !sell || !min) {
      setSaveError('Harga Beli, Harga Jual, dan Harga Jual Minimum wajib diisi');
      return;
    }
    if (min > sell) {
      setSaveError(`Harga jual minimum (${form.minSellingPrice}) tidak boleh lebih besar dari harga jual (${form.sellingPrice})`);
      return;
    }
    const memberPricing: Record<string, number> = {};
    for (const t of activeTiers) {
      const v = parseNum(form.tierPrice[t.id]);
      if (v > 0) memberPricing[t.id] = v;
    }
    const warrantyByTier: Record<string, number> = {};
    for (const t of activeTiers) {
      const raw = (form.tierWarranty[t.id] || '').trim();
      if (raw !== '') warrantyByTier[String(t.code || t.name || '').toLowerCase()] = Number(raw) || 0;
    }
    const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
    mutation.mutate({
      name: form.name.trim(),
      printedName: form.printedName.trim() || null,
      sku: form.sku.trim(),
      barcode: form.barcode.trim() || null,
      categoryId: form.categoryId,
      brandId: form.brandId || null,
      supplierId: form.supplierId || null,
      unitId: form.unitId || null,
      colorId: form.colorId || null,
      gradeId: form.gradeId || null,
      costPrice: cost,
      sellingPrice: sell,
      minSellingPrice: min,
      lengthCm: numOrNull(form.lengthCm),
      widthCm: numOrNull(form.widthCm),
      heightCm: numOrNull(form.heightCm),
      weightGrams: numOrNull(form.weightGrams),
      packageWeightGrams: numOrNull(form.packageWeightGrams),
      description: form.description.trim() || null,
      isActive: form.isActive,
      isService: form.isService,
      memberPricing: Object.keys(memberPricing).length ? memberPricing : null,
      warrantyByTier: Object.keys(warrantyByTier).length ? warrantyByTier : null,
    });
  };

  const handleReset = () => {
    setForm(initialRef.current);
    setSaveError(null);
  };

  // ── header chips ──
  const p: any = product;
  const unitName =
    typeof p?.unit === 'string' ? p.unit : p?.unit?.name || '';
  const categoryName = p?.category?.name || '';
  const brandName = p?.brand?.name || '';
  const gradeName = p?.productGrade?.name || p?.grade || '';

  // ── stock tab rows ──
  const stockRows: any[] = useMemo(() => {
    const list = activityData?.data || [];
    return list.map((a: any) => ({
      raw: a,
      tanggal: a?.createdAt ? formatStockDate(a.createdAt) : '-',
      kode: activityKode(a),
      jenis: mapJenis(a),
      keterangan: a?.description || '-',
      operator: activityOperator(a),
    }));
  }, [activityData]);
  const operatorOptions = useMemo(() => {
    const s = new Set(stockRows.map((r) => r.operator).filter((o) => o && o !== '-'));
    return [...s];
  }, [stockRows]);
  const filteredRows = useMemo(() => {
    const q = stockSearch.toLowerCase().trim();
    return stockRows.filter((r) => {
      if (q) {
        const hay = `${r.kode} ${r.jenis} ${r.keterangan} ${r.operator}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filterJenis && r.jenis !== filterJenis) return false;
      if (filterOperator && r.operator !== filterOperator) return false;
      return true;
    });
  }, [stockRows, stockSearch, filterJenis, filterOperator]);

  const ageLine = useMemo(() => {
    if (!p) return '';
    const last = p.lastPurchaseAt || p.lastRestockAt;
    let lastStr = '';
    if (last) {
      try {
        lastStr = new Date(last).toLocaleDateString('id-ID', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
      } catch {
        lastStr = '';
      }
    }
    const days = p.umurHari ?? p.usiaHari ?? null;
    let ageStr = '';
    if (days != null) {
      const m = Math.floor(Number(days) / 30);
      const d = Number(days) % 30;
      ageStr = `Berumur ${m} bulan ${d} hari (${days} hari)`;
    }
    return [last ? `Terakhir dibeli/diterima ${lastStr}` : '', ageStr].filter(Boolean).join(' · ');
  }, [p]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="w-full text-center py-12">
        <p className="text-gray-600 dark:text-gray-400 text-lg">Produk tidak ditemukan</p>
        <button
          onClick={() => navigate('/products')}
          className="mt-4 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium"
        >
          Kembali ke daftar produk
        </button>
      </div>
    );
  }

  const units: any[] = unitsResp?.data || [];
  const colors: any[] = colorsResp?.data || [];
  const totalStock = p?.totalStock ?? 0;

  const inputCls =
    'h-10 rounded-md border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500';
  const labelCls =
    'text-sm font-medium text-gray-900 dark:text-gray-100';

  return (
    <div className="w-full flex flex-col gap-3">
      {/* Header card */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-5 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            onClick={() => navigate('/products')}
            aria-label="Kembali ke daftar produk"
            className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-10 h-10 rounded-lg bg-primary-600 text-white flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100 truncate">
              {p?.name}
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="font-mono text-xs text-gray-500 dark:text-gray-400">{p?.sku}</span>
              {categoryName && (
                <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300">
                  {categoryName}
                </span>
              )}
              {brandName && (
                <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300">
                  {brandName}
                </span>
              )}
              {gradeName && (
                <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-500 dark:text-gray-400">
                  Grade {gradeName}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2-tab nav */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-x-auto">
        <div role="tablist" aria-label="Detail Produk" className="flex items-center border-b border-gray-200 dark:border-gray-700">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'detail'}
            onClick={() => setActiveTab('detail')}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
              activeTab === 'detail'
                ? 'text-primary-600 dark:text-primary-400 border-b-2 border-primary-600 dark:border-primary-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            Detail Produk
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stock'}
            onClick={() => setActiveTab('stock')}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
              activeTab === 'stock'
                ? 'text-primary-600 dark:text-primary-400 border-b-2 border-primary-600 dark:border-primary-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
            }`}
          >
            <History className="w-4 h-4" />
            Aktifitas Stok
          </button>
        </div>
      </section>

      {activeTab === 'detail' ? (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 flex flex-col gap-8">
          {/* Informasi Dasar */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Informasi Dasar</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Identitas utama, kode SKU, barcode, dan deskripsi produk
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Nama Produk <span className="text-primary-500">*</span></span>
                <input type="text" value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Nama Tercetak</span>
                <input type="text" value={form.printedName} onChange={(e) => set({ printedName: e.target.value })} className={inputCls} />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>SKU</span>
                <input type="text" value={form.sku} onChange={(e) => set({ sku: e.target.value })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Barcode</span>
                <input type="text" value={form.barcode} onChange={(e) => set({ barcode: e.target.value })} placeholder="Otomatis jika kosong" className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Satuan</span>
                <select value={form.unitId} onChange={(e) => set({ unitId: e.target.value })} className={`${inputCls} bg-white dark:bg-gray-900`}>
                  <option value="">Pilih Satuan</option>
                  {units.map((u: any) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>Deskripsi</span>
              <textarea rows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} className="rounded-md border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 py-2 text-sm text-gray-900 dark:text-gray-100" />
            </label>
          </section>

          {/* Kategori & Brand */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Kategori &amp; Brand</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Pengelompokan, merek, warna, supplier, dan grade produk
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Kategori <span className="text-primary-500">*</span></span>
                <select value={form.categoryId} onChange={(e) => set({ categoryId: e.target.value })} className={`${inputCls} bg-white dark:bg-gray-900`}>
                  <option value="">Pilih Kategori</option>
                  {(categories || []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Brand</span>
                <select value={form.brandId} onChange={(e) => set({ brandId: e.target.value })} className={`${inputCls} bg-white dark:bg-gray-900`}>
                  <option value="">Pilih Brand</option>
                  {(brands || []).map((b: any) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Warna</span>
                <select value={form.colorId} onChange={(e) => set({ colorId: e.target.value })} className={`${inputCls} bg-white dark:bg-gray-900`}>
                  <option value="">Pilih Warna</option>
                  {colors.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className={labelCls}>Supplier</span>
                <select value={form.supplierId} onChange={(e) => set({ supplierId: e.target.value })} className={`${inputCls} bg-white dark:bg-gray-900`}>
                  <option value="">Pilih Supplier</option>
                  {(suppliers || []).map((s: any) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Grade</span>
                <select value={form.gradeId} onChange={(e) => set({ gradeId: e.target.value })} className={`${inputCls} bg-white dark:bg-gray-900`}>
                  <option value="">Pilih Grade</option>
                  {(grades || []).map((g: any) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Harga Dasar */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Harga Dasar</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Harga pokok, harga jual standar, dan batas bawah penjualan
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Harga Beli <span className="text-primary-500">*</span></span>
                <input type="text" inputMode="numeric" value={form.costPrice} onChange={(e) => set({ costPrice: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Harga Jual <span className="text-primary-500">*</span></span>
                <input type="text" inputMode="numeric" value={form.sellingPrice} onChange={(e) => set({ sellingPrice: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Harga Jual Minimum <span className="text-primary-500">*</span></span>
                <input type="text" inputMode="numeric" value={form.minSellingPrice} onChange={(e) => set({ minSellingPrice: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
            </div>
          </section>

          {/* Harga & Garansi per Tier */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Harga &amp; Garansi per Tier</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Daftar tier mengikuti master data; kosongkan garansi untuk default 30 hari
              </p>
            </header>
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-950">
                    <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Tier</th>
                    <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-center">Harga Jual (Rp)</th>
                    <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-center">Garansi (Hari)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {activeTiers.map((t: any) => (
                    <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                      <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">
                        {t.name}
                        <span className="ml-1 text-[11px] text-gray-400 dark:text-gray-500">
                          ({Number(t.discountPercentage)}%)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={form.tierPrice[t.id] || ''}
                          onChange={(e) =>
                            set({ tierPrice: { ...form.tierPrice, [t.id]: formatNum(e.target.value) } })
                          }
                          aria-label={`Harga ${t.name}`}
                          data-testid={`tier-price-${t.id}`}
                          className="mx-auto h-9 w-full max-w-[220px] rounded-md border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 text-center font-mono text-sm text-gray-900 dark:text-gray-100 tabular-nums"
                        />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={form.tierWarranty[t.id] || ''}
                          onChange={(e) =>
                            set({ tierWarranty: { ...form.tierWarranty, [t.id]: formatNum(e.target.value) } })
                          }
                          aria-label={`Garansi ${t.name}`}
                          placeholder="30"
                          data-testid={`tier-warranty-${t.id}`}
                          className="mx-auto h-9 w-28 rounded-md border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 text-center font-mono text-sm text-gray-900 dark:text-gray-100 tabular-nums"
                        />
                      </td>
                    </tr>
                  ))}
                  {activeTiers.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-sm text-gray-400 dark:text-gray-500">
                        Tidak ada tier aktif
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Dimensi & Berat */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Dimensi &amp; Berat</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Ukuran fisik dan berat pengiriman produk
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Panjang (cm)</span>
                <input type="text" inputMode="numeric" value={form.lengthCm} onChange={(e) => set({ lengthCm: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Lebar (cm)</span>
                <input type="text" inputMode="numeric" value={form.widthCm} onChange={(e) => set({ widthCm: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Tinggi (cm)</span>
                <input type="text" inputMode="numeric" value={form.heightCm} onChange={(e) => set({ heightCm: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Berat Barang (gram)</span>
                <input type="text" inputMode="numeric" value={form.weightGrams} onChange={(e) => set({ weightGrams: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Berat Paket (gram)</span>
                <input type="text" inputMode="numeric" value={form.packageWeightGrams} onChange={(e) => set({ packageWeightGrams: formatNum(e.target.value) })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
            </div>
          </section>

          {/* Pengaturan Produk */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Pengaturan Produk</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Status ketersediaan dan tipe produk
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center justify-between gap-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-4 py-3 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Status Produk</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Aktifkan agar produk tampil di transaksi</p>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Status Produk Aktif"
                  checked={form.isActive}
                  onChange={(e) => set({ isActive: e.target.checked })}
                  className="w-11 h-6 shrink-0 accent-primary-600"
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-4 py-3 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Produk Jasa</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Tandai sebagai layanan tanpa stok fisik</p>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Tipe Produk Jasa"
                  checked={form.isService}
                  onChange={(e) => set({ isService: e.target.checked })}
                  className="w-11 h-6 shrink-0 accent-primary-600"
                />
              </label>
            </div>
          </section>

          {saveError && (
            <p className="text-sm text-red-600 dark:text-red-400" role="alert">{saveError}</p>
          )}
          {mutation.isSuccess && !saveError && (
            <p className="text-sm text-green-600 dark:text-green-400">Perubahan tersimpan.</p>
          )}

          {/* Save bar */}
          <footer className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center rounded-md h-10 px-4 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-800 text-sm font-medium"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={mutation.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-md h-10 px-4 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium disabled:opacity-60"
            >
              {mutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Simpan Perubahan
            </button>
          </footer>
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-x-auto shadow-sm">
          <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Aktifitas Stok</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {ageLine || 'Belum ada data umur stok'}
              </p>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 shrink-0">
              <span className="text-xs text-gray-500 dark:text-gray-400">Total Seluruh Gudang: </span>
              <span className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
                {totalStock} {unitName || 'PCS'}
              </span>
            </div>
          </div>
          <div className="px-6 py-3 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
                <Search className="w-4 h-4" />
              </span>
              <input
                type="search"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Cari kode, jenis, keterangan, operator..."
                className="h-10 w-full rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 pl-9 pr-3 py-2 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setDraftJenis(filterJenis);
                setDraftOperator(filterOperator);
                setFilterOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-md h-10 px-4 border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-gray-900 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-800 text-sm font-medium transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4 text-gray-500 dark:text-gray-400" />
              Filter
              {(filterJenis || filterOperator) && (
                <span className="w-2 h-2 rounded-full bg-primary-600" />
              )}
            </button>
          </div>
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="h-12 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">Tanggal</th>
                <th className="h-12 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">Kode</th>
                <th className="h-12 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">Jenis</th>
                <th className="h-12 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Keterangan</th>
                <th className="h-12 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">Operator</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {filteredRows.map((r, i) => (
                <tr key={`${r.raw?.id || i}`} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                  <td className="px-4 py-3.5 font-mono text-sm text-gray-600 dark:text-gray-400 tabular-nums whitespace-nowrap">{r.tanggal}</td>
                  <td className="px-4 py-3.5 font-mono text-sm font-medium text-gray-900 dark:text-gray-100 tabular-nums whitespace-nowrap">{r.kode}</td>
                  <td className="px-4 py-3.5 text-sm text-gray-900 dark:text-gray-100 whitespace-nowrap">{r.jenis}</td>
                  <td className="px-4 py-3.5 text-sm text-gray-900 dark:text-gray-100">{r.keterangan}</td>
                  <td className="px-4 py-3.5 text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">{r.operator}</td>
                </tr>
              ))}
              {!loadingActivity && filteredRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-gray-400 dark:text-gray-500">
                    {stockRows.length === 0 ? 'Belum ada aktivitas' : 'Tidak ada hasil untuk filter ini'}
                  </td>
                </tr>
              )}
              {loadingActivity && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center">
                    <Loader2 className="w-6 h-6 text-primary-500 animate-spin mx-auto" />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Filter modal */}
      {filterOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="filter-modal-title">
          <div className="w-full max-w-sm rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 id="filter-modal-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">Filter</h2>
              <button
                type="button"
                aria-label="Tutup filter"
                onClick={() => setFilterOpen(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>Jenis Aktifitas</span>
              <select
                value={draftJenis}
                onChange={(e) => setDraftJenis(e.target.value)}
                className={`${inputCls} bg-white dark:bg-gray-950`}
              >
                <option value="">Semua Jenis Aktifitas</option>
                {JENIS_OPTIONS.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>Operator</span>
              <select
                value={draftOperator}
                onChange={(e) => setDraftOperator(e.target.value)}
                className={`${inputCls} bg-white dark:bg-gray-950`}
              >
                <option value="">Semua Operator</option>
                {operatorOptions.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </label>
            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDraftJenis('');
                  setDraftOperator('');
                  setFilterJenis('');
                  setFilterOperator('');
                }}
                className="h-10 px-4 rounded-md border border-gray-300 dark:border-gray-700 text-sm font-medium text-gray-900 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterJenis(draftJenis);
                  setFilterOperator(draftOperator);
                  setFilterOpen(false);
                }}
                className="h-10 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium"
              >
                Terapkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
