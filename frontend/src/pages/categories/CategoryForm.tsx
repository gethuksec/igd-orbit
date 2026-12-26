import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Loader2, Tag, DollarSign } from 'lucide-react';
import { api } from '../../services/api';
import { toast } from 'sonner';
import { BreadcrumbHeader } from '@/components/shared';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { toNullableNumber } from '@/utils/numberInput';

export default function CategoryForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    isActive: true,
    tierMargins: {} as Record<string, number | null>,
  });

  const { data: customerTiers } = useQuery({
    queryKey: ['customer-tiers'],
    queryFn: async () => {
      const res = await api.get('/customers/tiers');
      return res.data.data || res.data || [];
    },
  });

  const { data: category, isLoading: loadingCategory } = useQuery({
    queryKey: ['category', id],
    queryFn: async () => {
      const res = await api.get(`/categories/${id}`);
      return res.data.data || res.data;
    },
    enabled: !!id,
  });

  useEffect(() => {
    if (category) {
      setFormData({
        name: category.name || '',
        description: category.description || '',
        isActive: category.isActive !== false,
        tierMargins: Object.fromEntries(
          Object.entries((category as any).tierMargins || {}).map(([k, v]) => [k, toNullableNumber(v)]),
        ) as Record<string, number | null>,
      });
    }
  }, [category]);

  const mutation = useMutation({
    mutationFn: (data: any) => {
      // Remove code from data - backend will auto-generate
      const submitData = { ...data };
      delete submitData.code;
      if (isEdit) {
        return api.put(`/categories/${id}`, submitData);
      }
      return api.post('/categories', submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      toast.success(isEdit ? 'Kategori berhasil diupdate' : 'Kategori berhasil ditambahkan');
      navigate('/categories');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Terjadi kesalahan');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // IGDERP-324 R4: category names must be at least 5 chars (BE also guards).
    if (!formData.name || formData.name.trim().length < 5) {
      toast.error('Nama kategori minimal 5 karakter');
      return;
    }
    const cleanedMargins: Record<string, number> = {};
    for (const [k, v] of Object.entries(formData.tierMargins)) {
      if (v !== null && v >= 0) cleanedMargins[k] = v;
    }
    mutation.mutate({ ...formData, tierMargins: cleanedMargins });
  };

  if (loadingCategory) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader
        title={isEdit ? 'Edit Kategori' : 'Tambah Kategori'}
        subtitle={isEdit ? 'Ubah informasi kategori' : 'Tambahkan kategori baru'}
      >

      </BreadcrumbHeader>

      {/* Form Card */}
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
        <div className="p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
              <Tag className="h-5 w-5" />
            </div>
            <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Informasi Kategori</h2>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Kategori <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                required
                minLength={5}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Nama kategori (min. 5 karakter)"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Minimal 5 karakter</p>
            </div>
            {isEdit && category?.code && (
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Kode Kategori
                </label>
                <input
                  type="text"
                  value={category.code}
                  disabled
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-gray-50 dark:bg-gray-950 text-gray-500 dark:text-gray-400 cursor-not-allowed"
                  placeholder="Kode kategori (auto-generated)"
                  data-caps="off"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Kode kategori dibuat otomatis dan tidak dapat diubah</p>
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Deskripsi
              </label>
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={4}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Deskripsi kategori"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Status
              </label>
              <FormSelect
                value={formData.isActive ? 'active' : 'inactive'}
                onChange={(e) => setFormData({ ...formData, isActive: e.target.value === 'active' })}
              >
                <option value="active">Aktif</option>
                <option value="inactive">Tidak Aktif</option>
              </FormSelect>
            </div>
          </div>
        </div>

        {/* Margin per Tier */}
        {customerTiers && Array.isArray(customerTiers) && customerTiers.length > 0 && (
          <div className="p-4 border-t border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <DollarSign className="h-5 w-5" />
              </div>
              <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Margin per Tier</h2>
            </div>
            <div className="space-y-3">
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
                Margin tambahan untuk setiap tier customer. Harga tier = Harga Jual + Margin.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {customerTiers.map((tier: any) => (
                  <div key={tier.id}>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Margin {tier.name}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 text-sm">Rp</span>
                      <CurrencyInput
                        value={formData.tierMargins[tier.id] ?? null}
                        onValueChange={(v) =>
                          setFormData((prev) => ({
                            ...prev,
                            tierMargins: {
                              ...prev.tierMargins,
                              [tier.id]: v,
                            },
                          }))
                        }
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                        placeholder="0"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="p-4 bg-gray-50 dark:bg-gray-950 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate('/categories')}
            className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="px-6 py-2 bg-primary text-primary-foreground rounded-lg font-medium shadow-sm hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {mutation.isPending ? (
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
          </button>
        </div>
      </form>
    </div>
  );
}
