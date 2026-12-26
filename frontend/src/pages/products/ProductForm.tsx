import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Loader2, Package, DollarSign, FileText, Tag } from 'lucide-react';
import { productsService } from '../../services/products.service';
import { suppliersService } from '../../services/suppliers.service';
import { productGradesService } from '../../services/productGrades.service';
import { api } from '../../services/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import { BreadcrumbHeader } from '@/components/shared';

// IGDERP-309: barcode 12-digit (DDMMYYYY + lifetime sequence) dibuat di backend.
// Form tidak generate sendiri — kosongkan agar backend yang mengisi.

export default function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    name: '',
    printedName: '',
    sku: '',
    barcode: '',
    categoryId: '',
    subCategoryId: '',
    brandId: '',
    supplierId: '',
    gradeId: '',
    costPrice: null as number | null,
    unit: 'pcs',
    size: '',
    color: '',
    lengthCm: null as number | null,
    widthCm: null as number | null,
    heightCm: null as number | null,
    weightGrams: null as number | null,
    packageWeightGrams: null as number | null,
    minStock: null as number | null,
    description: '',
    isActive: true,
    isService: false,
    trackSerial: false,
    trackBatch: false,
    trackExpiry: false,
    expiryReturnLimitDays: null as number | null,
    memberPricing: {} as Record<string, number | null>,
    warrantyByTier: {} as Record<string, number | null>, // IGDERP-359: garansi hari per tier code (lowercase)
  });
  const [printedNameEdited, setPrintedNameEdited] = useState(false);
  const [userTypedName, setUserTypedName] = useState('');
  const autoFormatLocked = useRef(false);
  const formInitialized = useRef(false);
  // IGDERP-65: snapshot of the values loaded from the API in edit mode.
  // The auto-format effect skips runs while the inputs still match this
  // snapshot, so opening an edit form never re-formats the already-formatted
  // name (double/triple Kategori-Brand prefix). Any user change (typing the
  // name, or changing kategori/warna/brand) breaks equality and re-enables
  // auto-format — edit-time auto-format keeps working (c7da427 intent).
  const loadedSnapshot = useRef<{
    name: string;
    categoryId: string;
    color: string;
    brandId: string;
  } | null>(null);

  const formatProductName = (catId: string, title: string, clr: string, brdId: string) => {
    const catName = Array.isArray(categories)
      ? categories.find((c: any) => c.id === catId)?.name || ''
      : '';
    const brandName = Array.isArray(brands)
      ? brands.find((b: any) => b.id === brdId)?.name || ''
      : '';
    const parts = [catName, title, clr, brandName].filter(Boolean);
    return parts.join(' - ');
  };

  const autoFormatTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const autoFormatHasModified = useRef(false);
  useEffect(() => {
    if (!formInitialized.current || autoFormatLocked.current) return;
    if (!formData.categoryId && !formData.color && !formData.brandId) return;
    // IGDERP-65: on edit-load the name is already formatted — skip until the
    // user actually changes something (see loadedSnapshot).
    const snap = loadedSnapshot.current;
    if (
      snap &&
      userTypedName === snap.name &&
      formData.categoryId === snap.categoryId &&
      formData.color === snap.color &&
      formData.brandId === snap.brandId
    ) {
      return;
    }

    if (autoFormatTimer.current) clearTimeout(autoFormatTimer.current);
    autoFormatTimer.current = setTimeout(() => {
      const formatted = formatProductName(formData.categoryId, userTypedName, formData.color, formData.brandId);
      if (formatted && formatted !== formData.name) {
        setFormData((prev) => ({ ...prev, name: formatted }));
        autoFormatHasModified.current = true;
      }
      if (formatted === formData.name) {
        autoFormatHasModified.current = true;
      }
    }, 500);

    return () => { if (autoFormatTimer.current) clearTimeout(autoFormatTimer.current); };
  }, [formData.categoryId, formData.color, formData.brandId, userTypedName]);

  useEffect(() => {
    if (!isEdit) formInitialized.current = true;
  }, []);

  useEffect(() => {
    if (!printedNameEdited && formData.name) {
      setFormData((prev) => ({ ...prev, printedName: formData.name }));
    }
  }, [formData.name]);

  const { data: product, isLoading: loadingProduct } = useQuery({
    queryKey: ['product', id],
    queryFn: () => productsService.getById(id!),
    enabled: !!id,
  });

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      const res = await api.get('/categories');
      return res.data.data || res.data;
    },
  });

  const { data: customerTiers } = useQuery({
    queryKey: ['customer-tiers'],
    queryFn: async () => {
      const res = await api.get('/customers/tiers');
      return res.data.data || res.data || [];
    },
  });

  const { data: brands } = useQuery({
    queryKey: ['brands'],
    queryFn: async () => {
      const res = await api.get('/brands');
      return res.data.data || res.data;
    },
  });

  const { data: suppliers } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      try {
        const res = await suppliersService.getAll({ limit: 100, page: 1 });
        return res.data || [];
      } catch (error) {
        console.error('Error fetching suppliers:', error);
        return [];
      }
    },
  });

  // IGDERP-333: global grades — one list for every category (active only).
  const { data: grades = [] } = useQuery({
    queryKey: ['product-grades', 'active'],
    queryFn: () => productGradesService.list({ activeOnly: true }),
  });

  useEffect(() => {
    if (product) {
      const existingPrintedName = (product as any).printedName || '';
      setPrintedNameEdited(!!existingPrintedName && existingPrintedName !== product.name);
      setUserTypedName(product.name || '');
      const storedPricing = (product as any).memberPricing || {};
      setFormData({
        name: product.name || '',
        printedName: existingPrintedName || product.name || '',
        sku: product.sku || '',
        barcode: product.barcode || '',
        categoryId: product.categoryId || '',
        subCategoryId: (product as any).subCategoryId || '',
        brandId: product.brandId || '',
        supplierId: (product as any).supplierId || '',
        gradeId: (product as any).gradeId || '',
        costPrice: toNullableNumber(product.costPrice),
        unit: typeof (product as any).unit === 'object' ? (product as any).unit?.name || '' : (product as any).unit || product.unit || 'pcs',
        size: typeof (product as any).size === 'object' ? (product as any).size?.name || '' : (product as any).size || '',
        color: typeof (product as any).color === 'object' ? (product as any).color?.name || '' : (product as any).color || '',
        lengthCm: toNullableNumber((product as any).lengthCm),
        widthCm: toNullableNumber((product as any).widthCm),
        heightCm: toNullableNumber((product as any).heightCm),
        weightGrams: toNullableNumber((product as any).weightGrams),
        packageWeightGrams: toNullableNumber((product as any).packageWeightGrams),
        minStock: toNullableNumber(product.minStock),
        description: (product as any).description || '',
        isActive: (product as any).isActive !== undefined ? (product as any).isActive : (product.status === 'ACTIVE' || product.status === 'active'),
        isService: (product as any).isService || false,
        trackSerial: (product as any).trackSerial || product.trackSerial || false,
        trackBatch: (product as any).trackBatch || product.trackBatch || false,
        trackExpiry: (product as any).trackExpiry || false,
        expiryReturnLimitDays: toNullableNumber((product as any).expiryReturnLimitDays),
        memberPricing: Object.fromEntries(
          Object.entries((product as any).memberPricing || {}).map(([k, v]) => [k, toNullableNumber(v)]),
        ) as Record<string, number | null>,
        warrantyByTier: Object.fromEntries(
          Object.entries((product as any).warrantyByTier || {}).map(([k, v]) => [k, toNullableNumber(v)]),
        ) as Record<string, number | null>, // IGDERP-359
      });
      // IGDERP-311: stored tier prices count as manual overrides — the
      // auto-cascade below only fills tiers without a stored value.
      touchedTiers.current = new Set(
        Object.entries(storedPricing)
          .filter(([, v]) => toNullableNumber(v) !== null)
          .map(([k]) => k),
      );
      // IGDERP-65: remember exactly what was loaded so the auto-format
      // effect can tell "untouched after load" apart from "user edited".
      loadedSnapshot.current = {
        name: product.name || '',
        categoryId: product.categoryId || '',
        color: typeof (product as any).color === 'object' ? (product as any).color?.name || '' : (product as any).color || '',
        brandId: product.brandId || '',
      };
      formInitialized.current = true;
    }
  }, [product]);

  // IGDERP-385: tier table is the single price input. Rank0 (USER) is the
  // base price; lower tiers cascade prev − Rp1.000 until typed.
  const touchedTiers = useRef<Set<string>>(new Set());
  const sortedTiers = useMemo(() => {
    if (!customerTiers || !Array.isArray(customerTiers)) return [];
    return [...customerTiers]
      .filter((t: any) => t.isActive !== false)
      .sort((a: any, b: any) => (Number(a.level ?? 0) || 0) - (Number(b.level ?? 0) || 0));
  }, [customerTiers]);
  const rank0Tier = sortedTiers[0];
  const rank1Tier = sortedTiers[1];

  // Cascade effect: the tier table auto-fills lower tiers (prev − Rp1.000)
  // until manually typed (never overwritten).
  useEffect(() => {
    if (!sortedTiers.length) return;
    const ordered = [rank0Tier, rank1Tier, ...sortedTiers.filter((t: any) => t.id !== rank0Tier?.id && t.id !== rank1Tier?.id)].filter(Boolean);
    const expected: Record<string, number | null> = {};
    ordered.forEach((tier: any, i: number) => {
      if (i < 2) return; // rank0/rank1 are typed directly
      const prevId = ordered[i - 1].id;
      const prevPrice = prevId in expected ? expected[prevId] : toNullableNumber(formData.memberPricing?.[prevId]);
      expected[tier.id] = prevPrice !== null && prevPrice > 1000 ? prevPrice - 1000 : null;
    });
    setFormData((prev) => {
      const nextPricing = { ...prev.memberPricing };
      let changed = false;
      for (const tier of ordered.slice(2)) {
        const exp = expected[tier.id];
        if (exp === null || exp === undefined || exp <= 0) continue;
        if (!touchedTiers.current.has(tier.id) && nextPricing[tier.id] !== exp) {
          nextPricing[tier.id] = exp;
          changed = true;
        }
      }
      if (!changed) return prev;
      return { ...prev, memberPricing: nextPricing };
    });
  }, [formData.memberPricing, sortedTiers, rank0Tier, rank1Tier]);

  const mutation = useMutation({
    mutationFn: (data: any) => {
      const submitData = { ...data };
      if (submitData.memberPricing && Object.keys(submitData.memberPricing).length === 0) {
        submitData.memberPricing = null;
      }
      return isEdit
        ? productsService.update(id!, submitData)
        : productsService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      navigate('/products');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.costPrice === null) return;
    // IGDERP-309: barcode kosong = backend generate 12 digit (DDMMYYYY + no urut lifetime)
    const barcode = formData.barcode.trim() || undefined;
    // Tier table is the single price input (pivot rework); mirrors are
    // derived live by the effect above and by the backend on save.
    const memberPricing: Record<string, number | null> = { ...formData.memberPricing };
    const cleanedPricing: Record<string, number> = {};
    for (const [k, v] of Object.entries(memberPricing)) {
      if (v !== null && v >= 0) cleanedPricing[k] = v;
    }
    // IGDERP-359: warranty days per tier code (lowercase); empty = fallback 30d at transaction.
    const cleanedWarranty: Record<string, number> = {};
    for (const [k, v] of Object.entries(formData.warrantyByTier || {})) {
      if (v !== null && Number.isInteger(v) && v >= 0) cleanedWarranty[String(k).toLowerCase()] = v;
    }
    const submitData = {
      ...formData,
      barcode,
      lengthCm: formData.lengthCm ?? undefined,
      widthCm: formData.widthCm ?? undefined,
      heightCm: formData.heightCm ?? undefined,
      weightGrams: formData.weightGrams ?? undefined,
      packageWeightGrams: formData.packageWeightGrams ?? undefined,
      minStock: formData.minStock ?? (isEdit ? null : undefined),
      expiryReturnLimitDays: formData.expiryReturnLimitDays ?? undefined,
      memberPricing: Object.keys(cleanedPricing).length > 0 ? cleanedPricing : null,
      warrantyByTier: Object.keys(cleanedWarranty).length > 0 ? cleanedWarranty : null,
      subCategoryId: formData.subCategoryId || undefined,
      brandId: formData.brandId || undefined,
      supplierId: formData.supplierId || undefined,
    };
    mutation.mutate(submitData);
  };

  if (loadingProduct) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Page Header */}
      <BreadcrumbHeader
        title={isEdit ? 'Edit Produk' : 'Tambah Produk'}
        subtitle={isEdit ? 'Ubah informasi produk' : 'Tambahkan produk baru ke inventori'}
      >

      </BreadcrumbHeader>

      {/* Single Long-Scroll Form */}
      <Card className="shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
        <CardContent className="p-8">
          <form onSubmit={handleSubmit} className="space-y-10">

            {/* ---- Section 1: Informasi Dasar ---- */}
            <div>
              <div className="flex items-center gap-3 mb-6 pb-3 border-b border-gray-200 dark:border-gray-700">
                <div className="p-2 bg-primary-50 dark:bg-primary-950 rounded-lg">
                  <Package className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Informasi Dasar</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Informasi utama produk</p>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">
                    Nama Produk <span className="text-red-500 dark:text-red-400">*</span>
                  </Label>
                  <Input
                    type="text"
                    value={formData.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (autoFormatHasModified.current) {
                        autoFormatLocked.current = true;
                      }
                      setUserTypedName(val);
                      setFormData((prev) => ({ ...prev, name: val }));
                    }}
                    required
                    placeholder="Masukkan nama produk"
                    maxLength={250}
                  />
                  <span className="text-xs text-gray-400 dark:text-gray-500 mt-1">{formData.name.length}/250</span>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">SKU</Label>
                  <Input
                    type="text"
                    data-caps='off'
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    placeholder="Auto-generate jika kosong"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Barcode</Label>
                  <Input
                    type="text"
                    data-caps='off'
                    value={formData.barcode}
                    onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                    placeholder="Kosongkan untuk generate otomatis (12 digit)"
                  />
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">Biarkan kosong — backend mengisi barcode 12 digit otomatis</p>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nama Tercetak</Label>
                  <Input
                    type="text"
                    value={formData.printedName}
                    onChange={(e) => {
                      setPrintedNameEdited(true);
                      setFormData({ ...formData, printedName: e.target.value });
                    }}
                    placeholder="Nama yang tercetak di label/sticker"
                    maxLength={200}
                  />
                  <div className="flex justify-between mt-1">
                    <span className="text-xs text-gray-400 dark:text-gray-500">
                      {formData.printedName.length > 100 ? '⚠️ Akan terpotong di nota (max 100)' : ''}
                    </span>
                    <span className={`text-xs ${formData.printedName.length > 100 ? 'text-red-500 dark:text-red-400 font-semibold' : 'text-gray-400 dark:text-gray-500'}`}>
                      {formData.printedName.length}/200
                    </span>
                  </div>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Satuan</Label>
                  <Input
                    type="text"
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    placeholder="pcs, box, kg, dll"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Ukuran</Label>
                  <Input
                    type="text"
                    value={formData.size}
                    onChange={(e) => setFormData({ ...formData, size: e.target.value })}
                    placeholder="Contoh: 256GB, 6.2 inch, dll"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Warna</Label>
                  <Input
                    type="text"
                    value={formData.color}
                    onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                    placeholder="Contoh: Black, Blue, dll"
                  />
                </div>
              </div>
            </div>

            {/* ---- Section 2: Kategori & Brand ---- */}
            <div>
              <div className="flex items-center gap-3 mb-6 pb-3 border-b border-gray-200 dark:border-gray-700">
                <div className="p-2 bg-primary-50 dark:bg-primary-950 rounded-lg">
                  <Tag className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Kategori & Brand</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Pengelompokan dan merek produk</p>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">
                    Kategori <span className="text-red-500 dark:text-red-400">*</span>
                  </Label>
                  <FormSelect
                    value={formData.categoryId}
                    onChange={(e) => setFormData({ ...formData, categoryId: e.target.value, subCategoryId: '' })}
                    required
                  >
                    <option value="">Pilih Kategori</option>
                    {(categories || []).map((cat: any) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Sub Kategori</Label>
                  <FormSelect
                    value={formData.subCategoryId}
                    onChange={(e) => setFormData({ ...formData, subCategoryId: e.target.value })}
                  >
                    <option value="">Pilih Sub Kategori</option>
                    {categories && Array.isArray(categories) && categories
                      .filter((cat: any) => cat.parentCategoryId === formData.categoryId)
                      .map((cat: any) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Brand</Label>
                  <FormSelect
                    value={formData.brandId}
                    onChange={(e) => setFormData({ ...formData, brandId: e.target.value })}
                  >
                    <option value="">Pilih Brand</option>
                    {(brands || []).map((brand: any) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Supplier</Label>
                  <FormSelect
                    value={formData.supplierId}
                    onChange={(e) => setFormData({ ...formData, supplierId: e.target.value })}
                  >
                    <option value="">Pilih Supplier</option>
                    {(suppliers || []).map((supplier: any) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Grade</Label>
                  <FormSelect
                    value={formData.gradeId}
                    onChange={(e) => setFormData({ ...formData, gradeId: e.target.value })}
                  >
                    <option value="">
                      {grades.length === 0 ? "Tidak ada grade" : "Pilih Grade"}
                    </option>
                    {(grades || []).map((grade: any) => (
                      <option key={grade.id} value={grade.id}>
                        {grade.name}
                      </option>
                    ))}
                  </FormSelect>
                  {grades.length === 0 && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Belum ada grade — tambahkan di Grade Produk, atau isi lewat import.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* ---- Section 3: Harga & Stok ---- */}
            <div>
              <div className="flex items-center gap-3 mb-6 pb-3 border-b border-gray-200 dark:border-gray-700">
                <div className="p-2 bg-primary-50 dark:bg-primary-950 rounded-lg">
                  <DollarSign className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Harga & Stok</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Informasi harga dan inventori</p>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div>
                  <Label htmlFor="costPrice" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">
                    Harga Beli <span className="text-red-500 dark:text-red-400">*</span>
                  </Label>
                  <CurrencyInput
                    id="costPrice"
                    value={formData.costPrice}
                    onValueChange={(v) => setFormData({ ...formData, costPrice: v })}
                    required
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                <div>
                  <Label htmlFor="lengthCm" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Panjang (cm)</Label>
                  <NumberInput
                    id="lengthCm"
                    value={formData.lengthCm}
                    onValueChange={(v) => setFormData({ ...formData, lengthCm: v })}
                    integer={false}
                    placeholder="0"
                  />
                </div>

                <div>
                  <Label htmlFor="widthCm" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Lebar (cm)</Label>
                  <NumberInput
                    id="widthCm"
                    value={formData.widthCm}
                    onValueChange={(v) => setFormData({ ...formData, widthCm: v })}
                    integer={false}
                    placeholder="0"
                  />
                </div>

                <div>
                  <Label htmlFor="heightCm" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Tinggi (cm)</Label>
                  <NumberInput
                    id="heightCm"
                    value={formData.heightCm}
                    onValueChange={(v) => setFormData({ ...formData, heightCm: v })}
                    integer={false}
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                <div>
                  <Label htmlFor="weightGrams" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Berat Barang (gram)</Label>
                  <NumberInput
                    id="weightGrams"
                    value={formData.weightGrams}
                    onValueChange={(v) => setFormData({ ...formData, weightGrams: v })}
                    integer={false}
                    placeholder="0"
                  />
                </div>

                <div>
                  <Label htmlFor="packageWeightGrams" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Berat Paket (gram)</Label>
                  <NumberInput
                    id="packageWeightGrams"
                    value={formData.packageWeightGrams}
                    onValueChange={(v) => setFormData({ ...formData, packageWeightGrams: v })}
                    integer={false}
                    placeholder="0"
                  />
                </div>

                <div>
                  <Label htmlFor="minStock" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Min Stock</Label>
                  <NumberInput
                    id="minStock"
                    value={formData.minStock}
                    onValueChange={(v) => setFormData({ ...formData, minStock: v })}
                    integer={true}
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="mt-6 pt-6 border-t border-gray-200 dark:border-gray-700">
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Harga per Tipe Pelanggan</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 mb-4">
                  Rank 0 (USER) adalah harga dasar, rank 1 (SILVER) harga minimum, tier di bawahnya selisih Rp1.000 otomatis. Ketikan manual tidak ditimpa otomatis.
                </p>
                {sortedTiers.length === 0 ? (
                  <p className="text-xs text-gray-400 dark:text-gray-500">Memuat tipe pelanggan…</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {sortedTiers.map((tier: any) => {
                      const isAuto = tier.id !== rank0Tier?.id && tier.id !== rank1Tier?.id;
                      const autoFrom = 'tier di atas − Rp1.000';
                      return (
                        <div key={tier.id}>
                          <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">
                            {tier.name}{' '}
                            {isAuto && (
                              <span className="ml-1 rounded bg-primary-50 dark:bg-primary-950 px-1.5 py-0.5 text-[10px] font-semibold text-primary-600 dark:text-primary-400">
                                Auto
                              </span>
                            )}
                          </Label>
                          <CurrencyInput
                            value={formData.memberPricing?.[tier.id] ?? null}
                            onValueChange={(v) => {
                              touchedTiers.current.add(tier.id);
                              setFormData((prev) => ({
                                ...prev,
                                memberPricing: { ...prev.memberPricing, [tier.id]: v },
                              }));
                            }}
                            placeholder="0"
                          />
                          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">Auto dari {autoFrom}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* ---- Section 3b: Garansi per Tier (IGDERP-359) ---- */}
            <div>
              <div className="flex items-center gap-3 mb-6 pb-3 border-b border-gray-200 dark:border-gray-700">
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Garansi per Tier</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Masa garansi (hari) per tier — transaksi auto-detect dari tier pelanggan, kosong = 30 hari</p>
                </div>
              </div>
              {Array.isArray(sortedTiers) && sortedTiers.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
                  {sortedTiers.map((tier: any) => {
                    const key = String(tier.code || tier.name || '').toLowerCase();
                    return (
                      <div key={tier.id || key}>
                        <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">
                          {tier.name || tier.code}
                        </Label>
                        <NumberInput
                          value={formData.warrantyByTier?.[key] ?? null}
                          onValueChange={(v) =>
                            setFormData((prev) => ({
                              ...prev,
                              warrantyByTier: { ...prev.warrantyByTier, [key]: v },
                            }))
                          }
                          integer={true}
                          placeholder="30"
                        />
                        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">hari</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ---- Section 4: Deskripsi & Status ---- */}
            <div>
              <div className="flex items-center gap-3 mb-6 pb-3 border-b border-gray-200 dark:border-gray-700">
                <div className="p-2 bg-primary-50 dark:bg-primary-950 rounded-lg">
                  <FileText className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Deskripsi & Status</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Informasi tambahan dan pengaturan produk</p>
                </div>
              </div>
              <div className="space-y-6">
                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Deskripsi</Label>
                  <Textarea
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    rows={5}
                    placeholder="Masukkan deskripsi produk"
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="flex items-center gap-3 p-4 bg-gray-50 dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-gray-700">
                    <Checkbox
                      id="isActive"
                      checked={formData.isActive}
                      onCheckedChange={(checked) => setFormData({ ...formData, isActive: checked })}
                    />
                    <div>
                      <Label htmlFor="isActive" className="font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                        Produk Aktif
                      </Label>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Produk tersedia untuk dijual</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-4 bg-gray-50 dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-gray-700">
                    <Checkbox
                      id="isService"
                      checked={formData.isService}
                      onCheckedChange={(checked) => setFormData({ ...formData, isService: checked })}
                    />
                    <div>
                      <Label htmlFor="isService" className="font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                        Produk Jasa
                      </Label>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Bukan barang fisik</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-4 bg-gray-50 dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-gray-700">
                    <Checkbox
                      id="trackSerial"
                      checked={formData.trackSerial}
                      onCheckedChange={(checked) => setFormData({ ...formData, trackSerial: checked })}
                    />
                    <div>
                      <Label htmlFor="trackSerial" className="font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                        Track Serial Number
                      </Label>
                      <p className="text-xs text-gray-500 dark:text-gray-400">SN(1)/Bahan(2) = 1</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-4 bg-gray-50 dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-gray-700">
                    <Checkbox
                      id="trackBatch"
                      checked={formData.trackBatch}
                      onCheckedChange={(checked) => setFormData({ ...formData, trackBatch: checked })}
                    />
                    <div>
                      <Label htmlFor="trackBatch" className="font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                        Menggunakan No Batch
                      </Label>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Track by batch number</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-4 bg-gray-50 dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-gray-700">
                    <Checkbox
                      id="trackExpiry"
                      checked={formData.trackExpiry}
                      onCheckedChange={(checked) => setFormData({ ...formData, trackExpiry: checked })}
                    />
                    <div>
                      <Label htmlFor="trackExpiry" className="font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                        Menggunakan Tgl Kadaluarsa
                      </Label>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Track expiry date</p>
                    </div>
                  </div>

                  {formData.trackExpiry && (
                    <div>
                      <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Batas Retur Kadaluarsa (hari)</Label>
                      <NumberInput
                        value={formData.expiryReturnLimitDays}
                        onValueChange={(v) => setFormData({ ...formData, expiryReturnLimitDays: v })}
                        integer={true}
                        placeholder="0"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Submit Buttons */}
            <div className="flex justify-end gap-4 pt-6 border-t border-gray-200 dark:border-gray-700">
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate('/products')}
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="default"
                disabled={mutation.isPending}
              >
                {mutation.isPending ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-5 h-5" />
                    <span>{isEdit ? 'Update Produk' : 'Simpan Produk'}</span>
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
