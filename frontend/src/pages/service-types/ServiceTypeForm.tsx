import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Loader2, Wrench, Clock, DollarSign } from 'lucide-react';
import { BreadcrumbHeader } from '@/components/shared';
import { serviceTypesService } from '../../services/service-types.service';
import { api } from '../../services/api';
import { toast } from 'sonner';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';

export default function ServiceTypeForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    basePrice: null as number | null,
    minPrice: null as number | null,
    maxPrice: null as number | null,
    slaDays: 1 as number | null,
    slaHoursRemainder: null as number | null,
    durationHours: null as number | null,
    tierPricing: {} as Record<string, number | null>,
    isActive: true,
  });

  const { data: serviceType, isLoading: loadingServiceType } = useQuery({
    queryKey: ['service-type', id],
    queryFn: () => serviceTypesService.getById(id!),
    enabled: !!id,
  });

  // IGDERP-187: tier list for per-tier price inputs
  const { data: customerTiers = [] } = useQuery({
    queryKey: ['service-type-form', 'customer-tiers'],
    queryFn: async () => {
      const res = await api.get('/customers/tiers');
      return res.data.data || res.data || [];
    },
  });

  useEffect(() => {
    if (serviceType) {
      const hours = toNullableNumber(serviceType.slaHours) ?? 24;
      setFormData({
        name: serviceType.name || '',
        description: serviceType.description || '',
        basePrice: toNullableNumber(serviceType.basePrice),
        minPrice: toNullableNumber(serviceType.minPrice),
        maxPrice: toNullableNumber(serviceType.maxPrice),
        slaDays: Math.floor(hours / 24),
        slaHoursRemainder: hours % 24,
        durationHours: toNullableNumber(serviceType.durationHours),
        tierPricing: (serviceType as any).tierPricing || {},
        isActive: serviceType.isActive !== false,
      });
    }
  }, [serviceType]);

  const mutation = useMutation({
    mutationFn: (data: any) => {
      // Calculate SLA hours from days and hours remainder
      const slaHours = (data.slaDays ?? 0) * 24 + (data.slaHoursRemainder ?? 0);

      const submitData: any = {
        name: data.name,
        description: data.description || undefined,
        basePrice: data.basePrice,
        slaHours: slaHours,
        isActive: data.isActive,
      };

      if (data.minPrice !== null) {
        submitData.minPrice = data.minPrice;
      }
      if (data.maxPrice !== null) {
        submitData.maxPrice = data.maxPrice;
      }
      // IGDERP-186: auto duration per service type (optional)
      if (data.durationHours !== null) {
        submitData.durationHours = data.durationHours;
      }
      // IGDERP-187: per-tier service prices (optional; empty = null)
      if (data.tierPricing && Object.keys(data.tierPricing).length > 0) {
        const cleaned: Record<string, number> = {};
        for (const [k, v] of Object.entries(data.tierPricing)) {
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0) cleaned[k] = v;
        }
        submitData.tierPricing = Object.keys(cleaned).length > 0 ? cleaned : null;
      }

      if (isEdit) {
        return serviceTypesService.update(id!, submitData);
      }
      return serviceTypesService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-types'] });
      toast.success(isEdit ? 'Layanan berhasil diupdate' : 'Layanan berhasil ditambahkan');
      navigate('/service-types');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Terjadi kesalahan');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.basePrice === null || formData.basePrice < 0) {
      toast.error('Harga Dasar wajib diisi dan minimal 0');
      return;
    }
    mutation.mutate(formData);
  };

  if (loadingServiceType) {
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
        title={isEdit ? 'Edit Layanan' : 'Tambah Layanan'}
        subtitle={isEdit ? 'Ubah informasi layanan' : 'Tambahkan layanan baru'}
      >

      </BreadcrumbHeader>

      {/* Form Card */}
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
        <div className="p-6 space-y-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
              <Wrench className="h-5 w-5" />
            </div>
            <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Informasi Layanan</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {isEdit && serviceType?.code && (
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                  Kode Layanan
                </label>
                <input
                  type="text"
                  value={serviceType.code}
                  disabled
                  className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-950 text-gray-500 dark:text-gray-400 cursor-not-allowed"
                  placeholder="Kode layanan (auto-generated)"
                  data-caps="off"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Kode layanan dibuat otomatis dan tidak dapat diubah</p>
              </div>
            )}

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                Nama Layanan <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                placeholder="Screen Replacement (HP)"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Deskripsi</label>
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={4}
                className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all resize-none"
                placeholder="Deskripsi layanan"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                Harga Dasar <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <DollarSign className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                </div>
                <CurrencyInput
                  value={formData.basePrice}
                  onValueChange={(value) =>
                    setFormData({ ...formData, basePrice: value })
                  }
                  className="w-full pl-12 pr-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                  placeholder="0"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Harga Minimum (Opsional)</label>
              <CurrencyInput
                value={formData.minPrice}
                onValueChange={(value) =>
                  setFormData({ ...formData, minPrice: value })
                }
                className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                placeholder="0"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Harga Maksimum (Opsional)</label>
              <CurrencyInput
                value={formData.maxPrice}
                onValueChange={(value) =>
                  setFormData({ ...formData, maxPrice: value })
                }
                className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                placeholder="0"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                SLA (Service Level Agreement) <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    <Clock className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                  </div>
                  <NumberInput
                    integer={true}
                    value={formData.slaDays}
                    onValueChange={(value) =>
                      setFormData({ ...formData, slaDays: value })
                    }
                    className="w-full pl-12 pr-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                    placeholder="1"
                  />
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Hari (0-30)</p>
                </div>
                <div className="relative">
                  <NumberInput
                    integer={false}
                    value={formData.slaHoursRemainder}
                    onValueChange={(value) =>
                      setFormData({ ...formData, slaHoursRemainder: value })
                    }
                    className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                    placeholder="0"
                  />
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Jam (0-23.5, step 0.5)</p>
                </div>
              </div>
              <div className="mt-2 p-2 bg-blue-50 dark:bg-blue-950 rounded-lg border border-blue-200 dark:border-blue-800">
                <p className="text-xs text-blue-600 dark:text-blue-400">
                  Total: <span className="font-semibold">{(formData.slaDays ?? 0) * 24 + (formData.slaHoursRemainder ?? 0)} jam</span>
                  {(formData.slaDays ?? 0) > 0 && ` (${formData.slaDays} hari${(formData.slaHoursRemainder ?? 0) > 0 ? ` ${formData.slaHoursRemainder} jam` : ''})`}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                Estimasi Durasi (opsional)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Clock className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                </div>
                <NumberInput
                  integer={false}
                  value={formData.durationHours}
                  onValueChange={(value) => {
                    setFormData({ ...formData, durationHours: value });
                  }}
                  className="w-full pl-12 pr-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                  placeholder="0"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Jam (step 0.5) — tampil otomatis saat pilih layanan di Smart Repair</p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                Harga per Tier (opsional)
              </label>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Kosongkan = ikut harga dasar. Terisi = harga otomatis mengikuti tier customer di Smart Repair.</p>
              <div className="grid grid-cols-2 gap-3">
                {(customerTiers as any[]).map((tier: any) => (
                  <div key={tier.id}>
                    <CurrencyInput
                      value={formData.tierPricing[tier.id] ?? null}
                      onValueChange={(value) => {
                        setFormData((prev) => {
                          const next = { ...prev.tierPricing };
                          if (value === null) delete next[tier.id];
                          else next[tier.id] = value;
                          return { ...prev, tierPricing: next };
                        });
                      }}
                      className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all"
                      placeholder="0"
                    />
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{tier.name}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Status</label>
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

        {/* Actions */}
        <div className="p-6 bg-gray-50 dark:bg-gray-950 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate('/service-types')}
            className="px-6 py-3 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-xl hover:bg-white dark:hover:bg-gray-800 hover:border-primary-500 hover:text-primary-600 dark:hover:text-primary-400 transition-all font-semibold"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="flex items-center gap-2 px-8 py-3 bg-primary text-primary-foreground rounded-lg font-medium shadow-sm hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="w-5 h-5" />
                Simpan
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

