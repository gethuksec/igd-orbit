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
    costPrice: 0,
    sellingPrice: 0,
    minSellingPrice: 0,
    unit: 'pcs',
    size: '',
    color: '',
    lengthCm: 0,
    widthCm: 0,
    heightCm: 0,
    weightGrams: 0,
    packageWeightGrams: 0,
    minStock: 0,
    description: '',
    isActive: true,
    isService: false,
    trackSerial: false,
    trackBatch: false,
    trackExpiry: false,
    expiryReturnLimitDays: 0,
    memberPricing: {} as Record<string, number>,
    warrantyByTier: {} as Record<string, number>, // IGDERP-359: garansi hari per tier code (lowercase)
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
        costPrice: product.costPrice || 0,
        sellingPrice: product.sellingPrice || 0,
        minSellingPrice: (product as any).minSellingPrice || 0,
        unit: typeof (product as any).unit === 'object' ? (product as any).unit?.name || '' : (product as any).unit || product.unit || 'pcs',
        size: typeof (product as any).size === 'object' ? (product as any).size?.name || '' : (product as any).size || '',
        color: typeof (product as any).color === 'object' ? (product as any).color?.name || '' : (product as any).color || '',
        lengthCm: (product as any).lengthCm || 0,
        widthCm: (product as any).widthCm || 0,
        heightCm: (product as any).heightCm || 0,
        weightGrams: (product as any).weightGrams || 0,
        packageWeightGrams: (product as any).packageWeightGrams || 0,
        minStock: product.minStock || 0,
        description: (product as any).description || '',
        isActive: (product as any).isActive !== undefined ? (product as any).isActive : (product.status === 'ACTIVE' || product.status === 'active'),
        isService: (product as any).isService || false,
        trackSerial: (product as any).trackSerial || product.trackSerial || false,
        trackBatch: (product as any).trackBatch || product.trackBatch || false,
        trackExpiry: (product as any).trackExpiry || false,
        expiryReturnLimitDays: (product as any).expiryReturnLimitDays || 0,
        memberPricing: (product as any).memberPricing || {},
        warrantyByTier: (product as any).warrantyByTier || {}, // IGDERP-359
      });
      // IGDERP-311: stored tier prices count as manual overrides — the
      // auto-cascade below only fills tiers without a stored value.
      touchedTiers.current = new Set(
        Object.entries(storedPricing)
          .filter(([, v]) => (typeof v === 'number' ? v > 0 : v != null))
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

  // IGDERP-311: harga per tipe pelanggan. Tier diurut murah→mahal? tidak —
  // diurut dari termahal (diskon terkecil): REGULAR/USER teratas, lalu
  // SILVER, GOLD, PLATINUM. Harga User = Harga Jual, Silver = Harga Minimum,
  // tier di bawahnya selisih Rp1.000. Nilai ketikan manual tidak ditimpa.
  const touchedTiers = useRef<Set<string>>(new Set());
  const sortedTiers = useMemo(() => {
    if (!customerTiers || !Array.isArray(customerTiers)) return [];
    return [...customerTiers]
      .filter((t: any) => t.isActive !== false)
      .sort((a: any, b: any) => (Number(a.discountPercentage) || 0) - (Number(b.discountPercentage) || 0));
  }, [customerTiers]);
  const regularTier = sortedTiers.find((t: any) => t.code === 'REGULAR') || sortedTiers[0];
  const silverTier = sortedTiers.find((t: any) => t.code === 'SILVER') || sortedTiers[1];

  useEffect(() => {
    if (!sortedTiers.length) return;
    if (formData.sellingPrice <= 0 && formData.minSellingPrice <= 0) return;
    const ordered = [
      regularTier,
      silverTier,
      ...sortedTiers.filter((t: any) => t.id !== regularTier?.id && t.id !== silverTier?.id),
    ].filter(Boolean);
    const expected: Record<string, number> = {};
    ordered.forEach((tier: any, i: number) => {
      if (tier.id === regularTier?.id) {
        expected[tier.id] = formData.sellingPrice;
      } else if (tier.id === silverTier?.id) {
        expected[tier.id] = formData.minSellingPrice;
      } else {
        const prevPrice = expected[ordered[i - 1].id] || 0;
        expected[tier.id] = prevPrice > 1000 ? prevPrice - 1000 : 0;
      }
    });
    setFormData((prev) => {
      const next = { ...prev.memberPricing };
      let changed = false;
      for (const tier of ordered) {
        const exp = expected[tier.id] || 0;
        if (exp <= 0) continue;
        const isAuto = tier.id === regularTier?.id || tier.id === silverTier?.id;
        if (isAuto || !touchedTiers.current.has(tier.id)) {
          if (next[tier.id] !== exp) {
            next[tier.id] = exp;
            changed = true;
          }
        }
      }
      return changed ? { ...prev, memberPricing: next } : prev;
    });
  }, [formData.sellingPrice, formData.minSellingPrice, sortedTiers, regularTier, silverTier]);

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
    // IGDERP-309: barcode kosong = backend generate 12 digit (DDMMYYYY + no urut lifetime)
    const barcode = formData.barcode.trim() || undefined;
    // IGDERP-311: pastikan harga auto (User = Harga Jual, Silver = Harga
    // Minimum) ikut tersimpan walau effect cascade belum sempat jalan.
    const memberPricing: Record<string, any> = { ...formData.memberPricing };
    if (regularTier && formData.sellingPrice > 0) memberPricing[regularTier.id] = formData.sellingPrice;
    if (silverTier && formData.minSellingPrice > 0) memberPricing[silverTier.id] = formData.minSellingPrice;
    const cleanedPricing: Record<string, any> = {};
    for (const [k, v] of Object.entries(memberPricing)) {
      if (typeof v === 'number' ? v > 0 : v != null) cleanedPricing[k] = v;
    }
    // IGDERP-359: warranty days per tier code (lowercase); empty = fallback 30d at transaction.
    const cleanedWarranty: Record<string, number> = {};
    for (const [k, v] of Object.entries((formData as any).warrantyByTier || {})) {
      const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10);
      if (Number.isInteger(n) && (n as number) >= 0 && (n as number) > 0) cleanedWarranty[String(k).toLowerCase()] = n as number;
    }
    const submitData = {
      ...formData,
      barcode,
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
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    placeholder="Auto-generate jika kosong"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Barcode</Label>
                  <Input
                    type="text"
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
                  <Input
                    id="costPrice"
                    type="number"
                    value={formData.costPrice}
                    onChange={(e) => setFormData({ ...formData, costPrice: parseFloat(e.target.value) || 0 })}
                    required
                    min="0"
                    step="1000"
                  />
                </div>

                <div>
                  <Label htmlFor="sellingPrice" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">
                    Harga Jual <span className="text-red-500 dark:text-red-400">*</span>
                  </Label>
                  <Input
                    id="sellingPrice"
                    type="number"
                    value={formData.sellingPrice}
                    onChange={(e) => setFormData({ ...formData, sellingPrice: parseFloat(e.target.value) || 0 })}
                    required
                    min="0"
                    step="1000"
                  />
                </div>

                <div>
                  <Label htmlFor="minSellingPrice" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Harga Jual Minimum <span className="text-red-500 dark:text-red-400">*</span></Label>
                  <Input
                    id="minSellingPrice"
                    type="number"
                    value={formData.minSellingPrice}
                    onChange={(e) => setFormData({ ...formData, minSellingPrice: parseFloat(e.target.value) || 0 })}
                    required
                    min="0"
                    step="1000"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                <div>
                  <Label htmlFor="lengthCm" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Panjang (cm)</Label>
                  <Input
                    id="lengthCm"
                    type="number"
                    value={formData.lengthCm}
                    onChange={(e) => setFormData({ ...formData, lengthCm: parseFloat(e.target.value) || 0 })}
                    min="0"
                    step="0.1"
                  />
                </div>

                <div>
                  <Label htmlFor="widthCm" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Lebar (cm)</Label>
                  <Input
                    id="widthCm"
                    type="number"
                    value={formData.widthCm}
                    onChange={(e) => setFormData({ ...formData, widthCm: parseFloat(e.target.value) || 0 })}
                    min="0"
                    step="0.1"
                  />
                </div>

                <div>
                  <Label htmlFor="heightCm" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Tinggi (cm)</Label>
                  <Input
                    id="heightCm"
                    type="number"
                    value={formData.heightCm}
                    onChange={(e) => setFormData({ ...formData, heightCm: parseFloat(e.target.value) || 0 })}
                    min="0"
                    step="0.1"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                <div>
                  <Label htmlFor="weightGrams" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Berat Barang (gram)</Label>
                  <Input
                    id="weightGrams"
                    type="number"
                    value={formData.weightGrams}
                    onChange={(e) => setFormData({ ...formData, weightGrams: parseFloat(e.target.value) || 0 })}
                    min="0"
                    step="0.1"
                  />
                </div>

                <div>
                  <Label htmlFor="packageWeightGrams" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Berat Paket (gram)</Label>
                  <Input
                    id="packageWeightGrams"
                    type="number"
                    value={formData.packageWeightGrams}
                    onChange={(e) => setFormData({ ...formData, packageWeightGrams: parseFloat(e.target.value) || 0 })}
                    min="0"
                    step="0.1"
                  />
                </div>

                <div>
                  <Label htmlFor="minStock" className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Min Stock</Label>
                  <Input
                    id="minStock"
                    type="number"
                    value={formData.minStock}
                    onChange={(e) => setFormData({ ...formData, minStock: parseInt(e.target.value) || 0 })}
                    min="0"
                  />
                </div>
              </div>

              <div className="mt-6 pt-6 border-t border-gray-200 dark:border-gray-700">
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Harga per Tipe Pelanggan</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 mb-4">
                  User mengikuti Harga Jual, Silver mengikuti Harga Minimum, tier di bawahnya selisih Rp1.000 otomatis. Ketikan manual tidak ditimpa otomatis.
                </p>
                {sortedTiers.length === 0 ? (
                  <p className="text-xs text-gray-400 dark:text-gray-500">Memuat tipe pelanggan…</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {sortedTiers.map((tier: any) => {
                      const isAuto = tier.id === regularTier?.id || tier.id === silverTier?.id;
                      const autoFrom =
                        tier.id === regularTier?.id
                          ? 'Harga Jual'
                          : tier.id === silverTier?.id
                            ? 'Harga Minimum'
                            : 'tier di atas − Rp1.000';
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
                          <Input
                            type="number"
                            value={formData.memberPricing?.[tier.id] ?? ''}
                            onChange={(e) => {
                              touchedTiers.current.add(tier.id);
                              const v = parseFloat(e.target.value) || 0;
                              setFormData((prev) => ({
                                ...prev,
                                memberPricing: { ...prev.memberPricing, [tier.id]: v },
                              }));
                            }}
                            min="0"
                            step="1000"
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
                        <Input
                          type="number"
                          value={(formData as any).warrantyByTier?.[key] ?? ''}
                          onChange={(e) => {
                            const v = parseInt(e.target.value, 10);
                            setFormData((prev: any) => ({
                              ...prev,
                              warrantyByTier: { ...(prev.warrantyByTier || {}), [key]: Number.isNaN(v) ? '' : v },
                            }));
                          }}
                          min="0"
                          step="1"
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
                      <Input
                        type="number"
                        value={formData.expiryReturnLimitDays}
                        onChange={(e) => setFormData({ ...formData, expiryReturnLimitDays: parseInt(e.target.value) || 0 })}
                        min="0"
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
