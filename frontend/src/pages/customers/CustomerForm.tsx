import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Save,
  Loader2,
  User,
  MapPin,
  Award,
  CreditCard,
} from 'lucide-react';
import { BreadcrumbHeader } from '@/components/shared';
import WilayahCascade from '@/components/WilayahCascade';
import GreetingSelect from '@/components/GreetingSelect';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import { customersService } from '../../services/customers.service';
import { paymentTermsService } from '../../services/payment-terms.service';
import { toast } from 'sonner';

export default function CustomerForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    greeting: '',
    name: '',
    phone: '',
    alternatePhone: '',
    email: '',
    dateOfBirth: '',
    gender: '',
    address: '',
    subdistrict: '',
    city: 'JEMBER',
    province: 'JAWA TIMUR',
    postalCode: '',
    country: 'Indonesia',
    religion: '',
    idType: '',
    idNumber: '',
    taxId: '',
    taxName: '',
    taxIdType: '',
    taxAddress: '',
    idTKU: '',
    taxTransactionDetail: '',
    creditLimit: null as number | null,
    creditLimitNoteCount: null as number | null,
    paymentTermDays: 0,
    paymentTermId: '',
    tier: 'USER', // Will be converted to tierId
    notes: '',
    isActive: true,
  });

  const { data: customer, isLoading: loadingCustomer } = useQuery({
    queryKey: ['customer', id],
    queryFn: () => customersService.getById(id!),
    enabled: !!id,
  });

  // IGDERP-387: termin master options (one term field, days follow the term).
  const { data: paymentTermsResp } = useQuery({
    queryKey: ['payment-terms', 'customer-form'],
    queryFn: () => paymentTermsService.getAll({ limit: 100, status: 'active' }),
  });
  const termOptions: any[] = (paymentTermsResp as any)?.data || [];

  // Tier conversion will be handled in the submit handler via tierCode

  useEffect(() => {
    if (customer) {
      setFormData({
        greeting: (customer as any).greeting || '',
        name: customer.name || '',
        phone: customer.phone || '',
        alternatePhone: (customer as any).alternatePhone || '',
        email: customer.email || '',
        dateOfBirth: (customer as any).dateOfBirth
          ? new Date((customer as any).dateOfBirth).toISOString().split('T')[0]
          : '',
        gender: (customer as any).gender || '',
        address: customer.address || '',
        subdistrict: (customer as any).subdistrict || '',
        city: (customer as any).city || '',
        province: (customer as any).province || '',
        postalCode: (customer as any).postalCode || '',
        country: (customer as any).country || 'Indonesia',
        religion: (customer as any).religion || '',
        idType: (customer as any).idType || '',
        idNumber: (customer as any).idNumber || '',
        taxId: (customer as any).taxId || '',
        taxName: (customer as any).taxName || '',
        taxIdType: (customer as any).taxIdType || '',
        taxAddress: (customer as any).taxAddress || '',
        idTKU: (customer as any).idTKU || '',
        taxTransactionDetail: (customer as any).taxTransactionDetail || '',
        creditLimit: toNullableNumber(customer.creditLimit),
        creditLimitNoteCount: toNullableNumber((customer as any).creditLimitNoteCount),
        paymentTermDays: (customer as any).paymentTermDays || 0,
        paymentTermId: (customer as any).paymentTermId || '',
        tier:
          typeof customer.tier === 'object' && customer.tier !== null
            ? customer.tier.code
            : customer.tier || 'USER',
        notes: (customer as any).notes || '',
        isActive: (customer as any).isActive !== false,
      });
    }
  }, [customer]);

  const mutation = useMutation({
    mutationFn: async (data: any) => {
      const submitData: any = {
        greeting: data.greeting || undefined,
        name: data.name,
        phone: data.phone,
        email: data.email || undefined,
        dateOfBirth: data.dateOfBirth || undefined,
        gender: data.gender || undefined,
        address: data.address || undefined,
        subdistrict: data.subdistrict || undefined,
        city: data.city || 'JEMBER',
        province: data.province || 'JAWA TIMUR',
        postalCode: data.postalCode || undefined,
        country: data.country || undefined,
        religion: data.religion || undefined,
        idType: data.idType || undefined,
        idNumber: data.idNumber || undefined,
        taxId: data.taxId || undefined,
        taxName: data.taxName || undefined,
        taxIdType: data.taxIdType || undefined,
        taxAddress: data.taxAddress || undefined,
        idTKU: data.idTKU || undefined,
        taxTransactionDetail: data.taxTransactionDetail || undefined,
        creditLimit: data.creditLimit ?? undefined,
        creditLimitNoteCount: data.creditLimitNoteCount ?? undefined,
        paymentTermDays: data.paymentTermDays || 0,
        paymentTermId: data.paymentTermId || '',
        notes: data.notes || undefined,
        isActive: data.isActive,
      };

      // Convert tier code to tierCode field for backend
      if (data.tier) {
        submitData.tierCode = data.tier; // Backend will lookup tier ID from code
      }

      return isEdit
        ? customersService.update(id!, submitData)
        : customersService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
      toast.success(isEdit ? 'Pelanggan berhasil diupdate' : 'Pelanggan berhasil ditambahkan');
      navigate('/customers');
    },
    onError: (error: any) => {
      // Extract validation errors from backend
      const errorResponse = error.response?.data;
      let errorMessage = 'Terjadi kesalahan saat menyimpan data';

      if (errorResponse?.message) {
        // Single error message
        errorMessage = errorResponse.message;
      } else if (errorResponse?.errors) {
        // Multiple validation errors (from class-validator)
        const errors = Array.isArray(errorResponse.errors) 
          ? errorResponse.errors 
          : Object.values(errorResponse.errors).flat();
        errorMessage = errors.join(', ');
      } else if (errorResponse?.error) {
        errorMessage = errorResponse.error;
      }

      toast.error(errorMessage);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate(formData);
  };

  if (loadingCustomer) {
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
        title={isEdit ? 'Edit Pelanggan' : 'Tambah Pelanggan'}
        subtitle={isEdit ? 'Ubah informasi pelanggan' : 'Tambahkan pelanggan baru'}
      >

      </BreadcrumbHeader>

      {/* Form — stacked sections, no tabs (same structure as detail page) */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Section: Informasi Dasar */}
        <section className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 sm:p-8">
          <div className="flex items-center gap-3 pb-4 mb-6 border-b border-gray-200 dark:border-gray-700">
            <span className="p-2 rounded-lg bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400">
              <User className="w-5 h-5" />
            </span>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Informasi Dasar</h2>
          </div>
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Sapaan</Label>
                  <GreetingSelect
                    value={(formData as any).greeting || ''}
                    onChange={(v) => setFormData({ ...formData, greeting: v })}
                  />
                </div>
                <div className="lg:col-span-2">
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nama <span className="text-red-500 dark:text-red-400">*</span></Label>
                  <Input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    required
                    placeholder="Masukkan nama pelanggan"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Telepon <span className="text-red-500 dark:text-red-400">*</span></Label>
                    <Input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      required
                      placeholder="08xx-xxxx-xxxx"
                      data-caps="off"
                    />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Email</Label>
                    <Input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="email@example.com"
                      data-caps="off"
                    />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Tier</Label>
                    <FormSelect
                      value={formData.tier}
                      onChange={(e) => setFormData({ ...formData, tier: e.target.value })}
                    >
                      <option value="USER">User</option>
                      <option value="SILVER">Silver</option>
                      <option value="GOLD">Gold</option>
                      <option value="PLATINUM">Platinum</option>
                    </FormSelect>
                </div>

                {isEdit && (
                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Status</Label>
                    <div className="flex h-10 items-center gap-2.5">
                      <Switch
                        checked={formData.isActive}
                        onCheckedChange={(v) => setFormData({ ...formData, isActive: v })}
                        aria-label="Status pelanggan"
                      />
                      <span className="text-sm text-gray-600 dark:text-gray-400">
                        {formData.isActive ? 'Aktif' : 'Tidak Aktif'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
        </section>

        {/* Section: Alamat & Lokasi */}
        <section className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 sm:p-8">
          <div className="flex items-center gap-3 pb-4 mb-6 border-b border-gray-200 dark:border-gray-700">
            <span className="p-2 rounded-lg bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400">
              <MapPin className="w-5 h-5" />
            </span>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Alamat &amp; Lokasi</h2>
          </div>
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="lg:col-span-2">
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Alamat</Label>
                    <Textarea
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      rows={4}
                      placeholder="Masukkan alamat lengkap"
                    />
                </div>

                <div className="lg:col-span-2">
                  <WilayahCascade
                    value={{ province: formData.province, city: formData.city, subdistrict: formData.subdistrict }}
                    onChange={(next) => setFormData({ ...formData, ...next })}
                    required
                    postalCode={formData.postalCode}
                    onPostalCodeChange={(v) => setFormData({ ...formData, postalCode: v })}
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Negara</Label>
                  <Input
                    type="text"
                    value={formData.country}
                    onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    placeholder="Masukkan negara"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Tanggal Lahir</Label>
                    <Input
                      type="date"
                      value={formData.dateOfBirth}
                      onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                    />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Kelamin</Label>
                  <FormSelect
                    value={formData.gender}
                    onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                  >
                    <option value="">Pilih Jenis Kelamin</option>
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Agama</Label>
                  <Input
                    type="text"
                    value={formData.religion}
                    onChange={(e) => setFormData({ ...formData, religion: e.target.value })}
                    placeholder="Masukkan agama"
                  />
                </div>
              </div>
            </div>
        </section>

        {/* Section: Identitas & Pajak */}
        <section className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 sm:p-8">
          <div className="flex items-center gap-3 pb-4 mb-6 border-b border-gray-200 dark:border-gray-700">
            <span className="p-2 rounded-lg bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400">
              <CreditCard className="w-5 h-5" />
            </span>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Identitas &amp; Pajak</h2>
          </div>
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Identitas</Label>
                  <FormSelect
                    value={formData.idType}
                    onChange={(e) => setFormData({ ...formData, idType: e.target.value })}
                  >
                    <option value="">Pilih Jenis Identitas</option>
                    <option value="KTP">KTP</option>
                    <option value="SIM">SIM</option>
                    <option value="PASSPORT">Passport</option>
                    <option value="KITAS">KITAS</option>
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nomor Identitas</Label>
                  <Input
                    type="text"
                    value={formData.idNumber}
                    onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                    placeholder="Masukkan nomor identitas"
                    data-caps="off"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nama (Pajak)</Label>
                  <Input
                    type="text"
                    value={formData.taxName}
                    onChange={(e) => setFormData({ ...formData, taxName: e.target.value })}
                    placeholder="Masukkan nama untuk pajak"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Identitas Pajak</Label>
                  <FormSelect
                    value={formData.taxIdType}
                    onChange={(e) => setFormData({ ...formData, taxIdType: e.target.value })}
                  >
                    <option value="">Pilih Jenis Identitas Pajak</option>
                    <option value="NPWP">NPWP</option>
                    <option value="KTP">KTP</option>
                  </FormSelect>
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">No NPWP/KTP</Label>
                  <Input
                    type="text"
                    value={formData.taxId}
                    onChange={(e) => setFormData({ ...formData, taxId: e.target.value })}
                    placeholder="Masukkan nomor NPWP/KTP"
                    data-caps="off"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">IDTKU</Label>
                  <Input
                    type="text"
                    value={formData.idTKU}
                    onChange={(e) => setFormData({ ...formData, idTKU: e.target.value })}
                    placeholder="Masukkan IDTKU"
                    data-caps="off"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Detail Transaksi Pajak</Label>
                  <Input
                    type="text"
                    value={formData.taxTransactionDetail}
                    onChange={(e) => setFormData({ ...formData, taxTransactionDetail: e.target.value })}
                    placeholder="01/02/03..dst"
                    data-caps="off"
                  />
                </div>

                <div className="lg:col-span-2">
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Alamat (Pajak)</Label>
                    <Textarea
                      value={formData.taxAddress}
                      onChange={(e) => setFormData({ ...formData, taxAddress: e.target.value })}
                      rows={4}
                      placeholder="Masukkan alamat untuk pajak"
                    />
                </div>
              </div>
            </div>
        </section>

        {/* Section: Kredit & Plafon */}
        <section className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 sm:p-8">
          <div className="flex items-center gap-3 pb-4 mb-6 border-b border-gray-200 dark:border-gray-700">
            <span className="p-2 rounded-lg bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400">
              <Award className="w-5 h-5" />
            </span>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Kredit &amp; Plafon</h2>
          </div>
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Plafon Nilai (Credit Limit)</Label>
                    <CurrencyInput
                      value={formData.creditLimit}
                      onValueChange={(v) => setFormData({ ...formData, creditLimit: v })}
                      placeholder="0"
                    />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Plafon Jumlah Nota</Label>
                  <NumberInput
                    value={formData.creditLimitNoteCount}
                    onValueChange={(v) => setFormData({ ...formData, creditLimitNoteCount: v })}
                    integer={true}
                    placeholder="0"
                  />
                </div>

                <div>
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Termin Pembayaran</Label>
                  <FormSelect
                    value={formData.paymentTermId}
                    onChange={(e) => setFormData({ ...formData, paymentTermId: e.target.value })}
                  >
                    <option value="">Tanpa termin</option>
                    {termOptions.map((term: any) => (
                      <option key={term.id} value={term.id}>{term.name}</option>
                    ))}
                  </FormSelect>
                </div>

                <div className="lg:col-span-2">
                  <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Keterangan</Label>
                    <Textarea
                      value={formData.notes}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      rows={6}
                      placeholder="Masukkan keterangan tambahan"
                    />
                </div>
              </div>
            </div>
        </section>

        {/* Form Actions */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 px-6 sm:px-8 py-5 flex items-center justify-end gap-4">
          <button
            type="button"
            onClick={() => navigate('/customers')}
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
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Save className="w-5 h-5" />
            )}
            <span>{isEdit ? 'Simpan Perubahan' : 'Simpan Pelanggan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
