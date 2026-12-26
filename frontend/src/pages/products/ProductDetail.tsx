import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Edit,
  Package,
  Loader2,
  SlidersHorizontal,
  History,
  Search,
  Save,
  X,
  Coins,
} from 'lucide-react';
import { productsService } from '../../services/products.service';
import { suppliersService } from '../../services/suppliers.service';
import { customerTiersService } from '../../services/customer-tiers.service';
import { unitsService } from '../../services/units.service';
import { colorsService } from '../../services/colors.service';
import { productGradesService } from '../../services/productGrades.service';
import { api } from '../../services/api';
import { formatCurrency } from '../../utils/format';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toNullableNumber } from '@/utils/numberInput';

// IGDERP-374: Stitch rework — /products/:id is the read-only detail page with
// an Edit button; /products/:id/edit renders the editable Detail Produk form.
// 3 tabs: Detail Produk, Aktifitas Stok, and Asal Stok & Harga Beli. Dropped
// vs old view (explicit): batch/expiry inputs (no product column — lot-level),
// size master, subCategory, tracking flags, minStock/low-stock, margin,
// branch carousel, sales stats.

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
  costPrice: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  weightGrams: number | null;
  packageWeightGrams: number | null;
  minStock: number | null;
  description: string;
  isActive: boolean;
  isService: boolean;
  tierPrice: Record<string, number | null>;
  tierWarranty: Record<string, number | null>;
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
  costPrice: null,
  lengthCm: null,
  widthCm: null,
  heightCm: null,
  weightGrams: null,
  packageWeightGrams: null,
  minStock: null,
  description: '',
  isActive: true,
  isService: false,
  tierPrice: {},
  tierWarranty: {},
});

const ViewField = ({
  label,
  value,
  mono,
}: {
  label: string;
  value: string | number | null | undefined;
  mono?: boolean;
}) => (
  <div>
    <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
    <p className={`mt-1 text-sm text-gray-900 dark:text-gray-100 ${mono ? 'font-mono tabular-nums' : ''}`}>
      {value === null || value === undefined || value === '' ? '—' : value}
    </p>
  </div>
);

const resolveListName = (list: any[], id: any): string => {
  if (!id) return '';
  const visit = (items: any[]): string => {
    for (const item of items || []) {
      if (String(item.id) === String(id)) return item.name || '';
      const child = item.children ? visit(item.children) : '';
      if (child) return child;
    }
    return '';
  };
  return visit(list);
};

function DetailView({
  p,
  categories,
  brands,
  colors,
  units,
  suppliers,
  grades,
  activeTiers,
  categoryName,
  brandName,
  gradeName,
  unitName,
}: {
  p: any;
  categories: any[];
  brands: any[];
  colors: any[];
  units: any[];
  suppliers: any[];
  grades: any[];
  activeTiers: any[];
  categoryName: string;
  brandName: string;
  gradeName: string;
  unitName: string;
}) {
  const categoryLabel = categoryName || resolveListName(categories, p?.categoryId || p?.category?.id);
  const brandLabel = brandName || resolveListName(brands, p?.brandId || p?.brand?.id);
  const colorLabel = p?.color?.name || resolveListName(colors, p?.colorId || p?.color?.id);
  const supplierLabel = p?.supplier?.name || resolveListName(suppliers, p?.supplierId);
  const gradeLabel = gradeName || resolveListName(grades, p?.gradeId);
  const unitLabel = unitName || resolveListName(units, p?.unitId || p?.unit?.id);
  const displayNum = (v: any) => {
    if (v === null || v === undefined || v === '') return '';
    return String(v);
  };
  const tierPrice = (tier: any): number | null => {
    const stored = p?.memberPricing?.[tier.id];
    const raw = typeof stored === 'object' && stored !== null ? stored.price : stored;
    return toNullableNumber(raw);
  };
  const tierWarranty = (tier: any): string => {
    const w = toNullableNumber(p?.warrantyByTier?.[tier.id]);
    return w !== null ? String(w) : '30';
  };

  return (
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
          <ViewField label="Nama Produk" value={p?.name} />
          <ViewField label="Nama Tercetak" value={p?.printedName} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <ViewField label="SKU" value={p?.sku} mono />
          <ViewField label="Barcode" value={p?.barcode} mono />
          <ViewField label="Satuan" value={unitLabel} />
        </div>
        <ViewField label="Deskripsi" value={p?.description} />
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
          <ViewField label="Kategori" value={categoryLabel} />
          <ViewField label="Brand" value={brandLabel} />
          <ViewField label="Warna" value={colorLabel} />
          <div className="sm:col-span-2">
            <ViewField label="Supplier" value={supplierLabel} />
          </div>
          <ViewField label="Grade" value={gradeLabel} />
        </div>
      </section>

      {/* Harga Dasar */}
      <section className="flex flex-col gap-4">
        <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Harga Dasar</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Harga modal manual — harga jual mengikuti tabel tier di bawah
          </p>
        </header>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <ViewField label="Harga Beli" value={formatCurrency(Number(p?.costPrice || 0))} mono />
        </div>
      </section>

      {/* Harga & Garansi per Tier */}
      <section className="flex flex-col gap-4">
        <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Harga &amp; Garansi per Tier</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Daftar tier mengikuti master data; garansi kosong memakai default 30 hari
          </p>
        </header>
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-950">
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Tier</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-center">Harga Tier (Rp)</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-center">Garansi (Hari)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {activeTiers.map((t: any) => {
                const price = tierPrice(t);
                return (
                  <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">
                      {t.name}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-sm text-gray-900 dark:text-gray-100 tabular-nums">
                      {price !== null ? formatCurrency(price) : '—'}
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-sm text-gray-900 dark:text-gray-100 tabular-nums">
                      {tierWarranty(t)}
                    </td>
                  </tr>
                );
              })}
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
          <ViewField label="Panjang (cm)" value={displayNum(p?.lengthCm)} mono />
          <ViewField label="Lebar (cm)" value={displayNum(p?.widthCm)} mono />
          <ViewField label="Tinggi (cm)" value={displayNum(p?.heightCm)} mono />
          <ViewField label="Berat Barang (gram)" value={displayNum(p?.weightGrams)} mono />
          <ViewField label="Berat Paket (gram)" value={displayNum(p?.packageWeightGrams)} mono />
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
          <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-4 py-3">
            <ViewField label="Status Produk" value={p?.isActive !== false ? 'Aktif' : 'Nonaktif'} />
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-4 py-3">
            <ViewField label="Produk Jasa" value={p?.isService ? 'Ya' : 'Tidak'} />
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-4 py-3">
            <ViewField
              label="Min Stock"
              value={p?.minStock === null || p?.minStock === undefined || p?.minStock === '' ? '-' : p.minStock}
              mono
            />
          </div>
        </div>
      </section>
    </div>
  );
}

export default function ProductDetail({ mode = 'view' }: { mode?: 'view' | 'edit' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isView = mode === 'view';
  const [activeTab, setActiveTab] = useState<'detail' | 'stock' | 'cost'>('detail');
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

  // IGDERP-385: tier table is the single price input (no mirrors).
  const activeTiers = useMemo(() => {
    const list = (tiersData?.data || []).filter((t: any) => t.isActive !== false);
    return [...list].sort((a: any, b: any) => (Number(a.level ?? 0) || 0) - (Number(b.level ?? 0) || 0));
  }, [tiersData]);

  // ── init form from product ──
  useEffect(() => {
    if (!product || formReady) return;
    const p: any = product;
    const tierPrice: Record<string, number | null> = {};
    const tierWarranty: Record<string, number | null> = {};
    for (const t of activeTiers) {
      const stored = p?.memberPricing?.[t.id];
      const rawPrice = typeof stored === 'object' && stored !== null ? stored.price : stored;
      tierPrice[t.id] = toNullableNumber(rawPrice);
      tierWarranty[t.id] = toNullableNumber(p?.warrantyByTier?.[t.id]);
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
      costPrice: toNullableNumber(p?.costPrice),
      lengthCm: toNullableNumber(p?.lengthCm),
      widthCm: toNullableNumber(p?.widthCm),
      heightCm: toNullableNumber(p?.heightCm),
      weightGrams: toNullableNumber(p?.weightGrams),
      packageWeightGrams: toNullableNumber(p?.packageWeightGrams),
      minStock: toNullableNumber(p?.minStock),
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

  // IGDERP-385: price mirrors removed — the tier table is the only price input.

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
    const cost = form.costPrice;
    if (!cost) {
      setSaveError('Harga Beli wajib diisi');
      return;
    }
    const memberPricing: Record<string, number> = {};
    for (const t of activeTiers) {
      const v = form.tierPrice[t.id];
      if (v !== null && v !== undefined && v >= 0) memberPricing[t.id] = v;
    }
    const warrantyByTier: Record<string, number> = {};
    for (const t of activeTiers) {
      const v = form.tierWarranty[t.id];
      if (v !== null && v !== undefined && Number.isInteger(v) && v >= 0) {
        warrantyByTier[String(t.code || t.name || '').toLowerCase()] = v;
      }
    }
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
      lengthCm: form.lengthCm,
      widthCm: form.widthCm,
      heightCm: form.heightCm,
      weightGrams: form.weightGrams,
      packageWeightGrams: form.packageWeightGrams,
      minStock: form.minStock,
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
        {isView && (
          <Link
            to={`/products/${id}/edit`}
            onClick={() => setActiveTab('detail')}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium shrink-0"
          >
            <Edit className="w-4 h-4" />
            Edit
          </Link>
        )}
      </section>

      {/* 3-tab nav */}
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
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cost'}
            onClick={() => setActiveTab('cost')}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
              activeTab === 'cost'
                ? 'text-primary-600 dark:text-primary-400 border-b-2 border-primary-600 dark:border-primary-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
            }`}
          >
            <Coins className="w-4 h-4" />
            Asal Stok &amp; Harga Beli
          </button>
        </div>
      </section>

      {activeTab === 'detail' ? (
        isView ? (
          <DetailView
            p={p}
            categories={Array.isArray(categories) ? categories : (categories as any)?.data || []}
            brands={Array.isArray(brands) ? brands : (brands as any)?.data || []}
            colors={colors}
            units={units}
            suppliers={Array.isArray(suppliers) ? suppliers : (suppliers as any)?.data || []}
            grades={Array.isArray(grades) ? grades : []}
            activeTiers={activeTiers}
            categoryName={categoryName}
            brandName={brandName}
            gradeName={gradeName}
            unitName={unitName}
          />
        ) : (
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
                <Input type="text" value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Nama Tercetak</span>
                <Input type="text" value={form.printedName} onChange={(e) => set({ printedName: e.target.value })} className={inputCls} />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>SKU</span>
                <Input type="text" data-caps='off' value={form.sku} onChange={(e) => set({ sku: e.target.value })} className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Barcode</span>
                <Input type="text" data-caps='off' value={form.barcode} onChange={(e) => set({ barcode: e.target.value })} placeholder="Otomatis jika kosong" className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Satuan</span>
                <FormSelect value={form.unitId} onChange={(e) => set({ unitId: e.target.value })}>
                  <option value="">Pilih Satuan</option>
                  {units.map((u: any) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </FormSelect>
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>Deskripsi</span>
              <Textarea rows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} className="rounded-md border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 py-2 text-sm text-gray-900 dark:text-gray-100" />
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
                <FormSelect value={form.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
                  <option value="">Pilih Kategori</option>
                  {(categories || []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </FormSelect>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Brand</span>
                <FormSelect value={form.brandId} onChange={(e) => set({ brandId: e.target.value })}>
                  <option value="">Pilih Brand</option>
                  {(brands || []).map((b: any) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </FormSelect>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Warna</span>
                <FormSelect value={form.colorId} onChange={(e) => set({ colorId: e.target.value })}>
                  <option value="">Pilih Warna</option>
                  {colors.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </FormSelect>
              </label>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className={labelCls}>Supplier</span>
                <FormSelect value={form.supplierId} onChange={(e) => set({ supplierId: e.target.value })}>
                  <option value="">Pilih Supplier</option>
                  {(suppliers || []).map((s: any) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </FormSelect>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Grade</span>
                <FormSelect value={form.gradeId} onChange={(e) => set({ gradeId: e.target.value })}>
                  <option value="">Pilih Grade</option>
                  {(grades || []).map((g: any) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </FormSelect>
              </label>
            </div>
          </section>

          {/* Harga Dasar */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Harga Dasar</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Harga modal manual — harga jual mengikuti tabel tier di bawah
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Harga Beli <span className="text-primary-500">*</span></span>
                <CurrencyInput
                  value={form.costPrice}
                  onValueChange={(v) => set({ costPrice: v })}
                  placeholder="0"
                  className={`${inputCls} font-mono tabular-nums`}
                />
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
                    <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-center">Harga Tier (Rp)</th>
                    <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-center">Garansi (Hari)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {activeTiers.map((t: any) => (
                    <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                      <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">
                        {t.name}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <CurrencyInput
                          value={form.tierPrice[t.id] ?? null}
                          onValueChange={(v) =>
                            set({ tierPrice: { ...form.tierPrice, [t.id]: v } })
                          }
                          aria-label={`Harga ${t.name}`}
                          placeholder="0"
                          data-testid={`tier-price-${t.id}`}
                          className="mx-auto h-9 w-full max-w-[220px] rounded-md border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 text-center font-mono text-sm text-gray-900 dark:text-gray-100 tabular-nums"
                        />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <NumberInput
                          value={form.tierWarranty[t.id] ?? null}
                          onValueChange={(v) =>
                            set({ tierWarranty: { ...form.tierWarranty, [t.id]: v } })
                          }
                          integer={true}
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
                <NumberInput value={form.lengthCm} onValueChange={(v) => set({ lengthCm: v })} integer={false} placeholder="0" className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Lebar (cm)</span>
                <NumberInput value={form.widthCm} onValueChange={(v) => set({ widthCm: v })} integer={false} placeholder="0" className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Tinggi (cm)</span>
                <NumberInput value={form.heightCm} onValueChange={(v) => set({ heightCm: v })} integer={false} placeholder="0" className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Berat Barang (gram)</span>
                <NumberInput value={form.weightGrams} onValueChange={(v) => set({ weightGrams: v })} integer={false} placeholder="0" className={`${inputCls} font-mono tabular-nums`} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Berat Paket (gram)</span>
                <NumberInput value={form.packageWeightGrams} onValueChange={(v) => set({ packageWeightGrams: v })} integer={false} placeholder="0" className={`${inputCls} font-mono tabular-nums`} />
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
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Min Stock</span>
                <NumberInput
                  value={form.minStock}
                  onValueChange={(v) => set({ minStock: v })}
                  integer={true}
                  placeholder="0"
                  className={`${inputCls} font-mono tabular-nums`}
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
        )
      ) : activeTab === 'stock' ? (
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
                data-caps='off'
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
      ) : (
        <CostOriginTab productId={id!} />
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
              <FormSelect
                value={draftJenis}
                onChange={(e) => setDraftJenis(e.target.value)}
              >
                <option value="">Semua Jenis Aktifitas</option>
                {JENIS_OPTIONS.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </FormSelect>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>Operator</span>
              <FormSelect
                value={draftOperator}
                onChange={(e) => setDraftOperator(e.target.value)}
              >
                <option value="">Semua Operator</option>
                {operatorOptions.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </FormSelect>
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

// ── IGDERP-385: "Asal Stok & Harga Beli" tab ──
// Batches are FIFO cost lots (one per receipt line); legacy stock with no lot
// shows as a single Harga Modal row so valuation never reads 0.
function CostOriginTab({ productId }: { productId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['product-cost-origin', productId],
    queryFn: async () => {
      const res = await api.get(`/products/${productId}/cost-origin`);
      return res.data;
    },
    enabled: !!productId,
  });

  const fmtDate = (v: string | null | undefined) => {
    if (!v) return '—';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}, ${d
      .toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false })
      .replace(/\./g, ':')}`;
  };

  if (isLoading) {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 py-16 flex justify-center">
        <Loader2 className="w-6 h-6 text-primary-500 animate-spin" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 py-16 text-center text-sm text-gray-500 dark:text-gray-400">
        Gagal memuat asal stok.
      </div>
    );
  }

  const batches: any[] = data.batches ?? [];
  const showLegacy = Number(data.legacyQty ?? 0) > 0;
  const rows = [...batches];
  if (showLegacy) {
    rows.push({
      id: 'legacy',
      unitCost: Number(data.costPrice ?? 0),
      quantityRemaining: Number(data.legacyQty ?? 0),
      value: Number(data.legacyValue ?? 0),
      sourceType: 'HARGA_MODAL',
      sourceNumber: null,
      supplierName: null,
      receivedAt: null,
      lastMovedAt: null,
    });
  }

  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 flex flex-col gap-6">
      {rows.length === 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          <b>Belum ada penerimaan PO/GR.</b> Nilai stok dihitung dari Harga Modal produk.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-4">
          <h4 className="text-xs font-semibold tracking-wide text-gray-500 dark:text-gray-400 uppercase mb-3">Harga Jual</h4>
          <div className="flex items-baseline justify-between gap-3 py-1">
            <span className="text-sm text-gray-500 dark:text-gray-400">Harga Jual (USER)</span>
            <span className="text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(Number(data.sellingPrice ?? 0))}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-1">
            <span className="text-sm text-gray-500 dark:text-gray-400">Harga Minimum (SILVER)</span>
            <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(Number(data.minSellingPrice ?? 0))}</span>
          </div>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-2">Diambil dari harga tier pelanggan</p>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-4">
          <h4 className="text-xs font-semibold tracking-wide text-gray-500 dark:text-gray-400 uppercase mb-3">Harga Pokok &amp; Margin</h4>
          <div className="flex items-baseline justify-between gap-3 py-1">
            <span className="text-sm text-gray-500 dark:text-gray-400">Modal Rata-rata</span>
            <span className="text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(Number(data.avgCost ?? 0))}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-1">
            <span className="text-sm text-gray-500 dark:text-gray-400">Margin</span>
            <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
              {formatCurrency(Number(data.margin ?? 0))}
              <span className="ml-2 rounded bg-green-50 dark:bg-green-950 px-1.5 py-0.5 text-xs font-semibold text-green-700 dark:text-green-300">
                {Number(data.marginPct ?? 0)}%
              </span>
            </span>
          </div>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-2">
            {rows.length === 0 ? 'Modal rata-rata memakai Harga Modal produk' : 'Persentase dihitung atas harga modal'}
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between mb-3">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Harga Supplier / Modal</h3>
          <span className="text-xs text-gray-400 dark:text-gray-500">
            {rows.length === 0 ? 'Belum ada batch penerimaan' : 'Batch tertua dipakai lebih dulu (FIFO)'}
          </span>
        </div>
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-950">
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">No</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-right">Harga Modal</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Supplier</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Sumber</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-right">Total Stok</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400 text-right">Total</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Diterima</th>
                <th className="h-11 px-4 border-b border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-500 dark:text-gray-400">Terakhir Bergerak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {rows.map((r, i) => (
                <tr key={r.id || i} className={Number(r.quantityRemaining) === 0 ? 'text-gray-400 dark:text-gray-600' : ''}>
                  <td className="px-4 py-3 text-sm tabular-nums">{r.sourceType === 'HARGA_MODAL' ? '—' : i + 1}</td>
                  <td className="px-4 py-3 text-sm font-semibold tabular-nums text-right">{formatCurrency(Number(r.unitCost ?? 0))}</td>
                  <td className="px-4 py-3 text-sm">{r.supplierName || '—'}</td>
                  <td className="px-4 py-3 text-sm font-mono text-gray-500 dark:text-gray-400">
                    {r.sourceType === 'HARGA_MODAL'
                      ? <span className="rounded border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-xs font-semibold">Harga Modal Produk</span>
                      : r.sourceNumber || r.sourceType}
                  </td>
                  <td className="px-4 py-3 text-sm tabular-nums text-right">{Number(r.quantityRemaining ?? 0)}</td>
                  <td className="px-4 py-3 text-sm tabular-nums text-right">{formatCurrency(Number(r.value ?? 0))}</td>
                  <td className="px-4 py-3 text-sm whitespace-nowrap">{fmtDate(r.receivedAt)}</td>
                  <td className="px-4 py-3 text-sm whitespace-nowrap">{fmtDate(r.lastMovedAt)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-400 dark:text-gray-500">Belum ada penerimaan PO/GR untuk produk ini</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="bg-gray-50 dark:bg-gray-950">
                <td colSpan={4} className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">Total Nilai Stok</td>
                <td className="px-4 py-3 text-sm font-semibold tabular-nums text-right">{Number(data.onHand ?? 0)}</td>
                <td className="px-4 py-3 text-sm font-semibold tabular-nums text-right">{formatCurrency(Number(data.totalValue ?? 0))}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
