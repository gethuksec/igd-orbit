import { useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Save,
  X,
  Loader2,
  User,
  MapPin,
  Award,
  CreditCard,
} from 'lucide-react';
import { customersService } from '../../services/customers.service';
import { toast } from 'sonner';
import KecamatanSearch from '@/components/KecamatanSearch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';

interface CustomerFormModalProps {
  open: boolean;
  onClose: () => void;
  customerId?: string;
}

const defaultFormData = {
  customerType: 'retail',
  greeting: '',
  name: '',
  phone: '',
  alternatePhone: '',
  email: '',
  dateOfBirth: '',
  gender: '',
  address: '',
  subdistrict: '',
  city: 'Jember',
  province: 'Jawa Timur',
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
  creditLimit: 0,
  creditLimitNoteCount: 0,
  paymentTermDays: 0,
  tier: 'REGULAR',
  notes: '',
};

export default function CustomerFormModal({ open, onClose, customerId }: CustomerFormModalProps) {
  const queryClient = useQueryClient();
  const isEdit = !!customerId;
  const [activeTab, setActiveTab] = useState('basic');
  const [formData, setFormData] = useState(defaultFormData);

  const { data: customer, isLoading: loadingCustomer } = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => customersService.getById(customerId!),
    enabled: !!customerId && open,
  });

  // Reset form on open/close
  useEffect(() => {
    if (!open) {
      setFormData(defaultFormData);
      setActiveTab('basic');
    }
  }, [open]);

  // Populate form when editing
  useEffect(() => {
    if (customer) {
      setFormData({
        customerType: customer.customerType || 'retail',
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
        creditLimit: customer.creditLimit || 0,
        creditLimitNoteCount: (customer as any).creditLimitNoteCount || 0,
        paymentTermDays: (customer as any).paymentTermDays || 0,
        tier:
          typeof customer.tier === 'object' && customer.tier !== null
            ? customer.tier.code
            : customer.tier || 'REGULAR',
        notes: (customer as any).notes || '',
      });
    }
  }, [customer]);

  const mutation = useMutation({
    mutationFn: async (data: typeof defaultFormData) => {
      const submitData: any = {
        customerType: data.customerType,
        greeting: (data as any).greeting || undefined,
        name: data.name,
        phone: data.phone,
        email: data.email || undefined,
        dateOfBirth: data.dateOfBirth || undefined,
        gender: data.gender || undefined,
        address: data.address || undefined,
        subdistrict: data.subdistrict || undefined,
        city: data.city || 'Jember',
        province: data.province || 'Jawa Timur',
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
        creditLimit: data.creditLimit || 0,
        creditLimitNoteCount: data.creditLimitNoteCount || 0,
        paymentTermDays: data.paymentTermDays || 0,
        notes: data.notes || undefined,
      };

      if (data.tier) {
        submitData.tierCode = data.tier;
      }

      return isEdit
        ? customersService.update(customerId!, submitData)
        : customersService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer', customerId] });
      toast.success(isEdit ? 'Pelanggan berhasil diupdate' : 'Pelanggan berhasil ditambahkan');
      onClose();
    },
    onError: (error: any) => {
      const errorResponse = error.response?.data;
      let errorMessage = 'Terjadi kesalahan saat menyimpan data';

      if (errorResponse?.message) {
        errorMessage = errorResponse.message;
      } else if (errorResponse?.errors) {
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

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      mutation.mutate(formData);
    },
    [formData, mutation],
  );

  // Handle Escape key
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  const tabs = [
    { id: 'basic', label: 'Informasi Dasar', icon: User },
    { id: 'address', label: 'Alamat & Lokasi', icon: MapPin },
    { id: 'identity', label: 'Identitas & Pajak', icon: CreditCard },
    { id: 'credit', label: 'Kredit & Plafon', icon: Award },
  ];

  const update = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-6 pb-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-3xl mx-4 flex flex-col max-h-[calc(100vh-3rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">
              {isEdit ? 'Edit Pelanggan' : 'Tambah Pelanggan'}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              {isEdit ? 'Ubah informasi pelanggan' : 'Tambahkan pelanggan baru'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sticky Tabs */}
        <div className="border-b border-gray-200 dark:border-gray-700 shrink-0">
          <div className="flex overflow-x-auto px-6">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-5 py-3.5 font-semibold transition-all whitespace-nowrap text-sm ${
                    activeTab === tab.id
                      ? 'text-primary-600 dark:text-primary-400 border-b-2 border-primary-600 bg-primary-50 dark:bg-primary-950'
                      : 'text-gray-500 dark:text-gray-400 hover:text-primary-600 dark:hover:text-primary-400 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading State */}
        {loadingCustomer && (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
          </div>
        )}

        {/* Scrollable Form Body */}
        {!loadingCustomer && (
          <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-6 flex-1">
            {/* Basic Information */}
            {activeTab === 'basic' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Sapaan</Label>
                    <Select
                      value={(formData as any).greeting || ''}
                      onChange={(e) => update('greeting', e.target.value)}
                    >
                      <option value="">—</option>
                      <option value="mas">mas</option>
                      <option value="mbak">mbak</option>
                      <option value="bapak">bapak</option>
                      <option value="ibu">ibu</option>
                      <option value="toko">toko</option>
                    </Select>
                  </div>
                  <div className="lg:col-span-2">
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nama <span className="text-red-500 dark:text-red-400">*</span></Label>
                    <Input
                      type="text"
                      value={formData.name}
                      onChange={(e) => update('name', e.target.value)}
                      required
                      placeholder="Masukkan nama pelanggan"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Pelanggan <span className="text-red-500 dark:text-red-400">*</span></Label>
                    <Select
                      value={formData.customerType}
                      onChange={(e) => update('customerType', e.target.value)}
                      required
                    >
                      <option value="retail">Retail</option>
                      <option value="wholesale">Wholesale</option>
                      <option value="corporate">Corporate</option>
                    </Select>
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Telepon <span className="text-red-500 dark:text-red-400">*</span></Label>
                      <Input
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => update('phone', e.target.value)}
                        required
                        placeholder="08xx-xxxx-xxxx"
                      />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Kecamatan <span className="text-red-500 dark:text-red-400">*</span></Label>
                    <KecamatanSearch
                      value={formData.subdistrict}
                      onChange={(v) => update('subdistrict', v)}
                      onPick={(hit) => setFormData((prev) => ({ ...prev, city: hit.kabupaten, province: hit.provinsi }))}
                      scope="nasional"
                      placeholder="Ketik kecamatan…"
                      required
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Email</Label>
                      <Input
                        type="email"
                        value={formData.email}
                        onChange={(e) => update('email', e.target.value)}
                        placeholder="email@example.com"
                      />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Tier</Label>
                      <Select
                        value={formData.tier}
                        onChange={(e) => update('tier', e.target.value)}
                      >
                        <option value="REGULAR">Regular</option>
                        <option value="SILVER">Silver</option>
                        <option value="GOLD">Gold</option>
                        <option value="PLATINUM">Platinum</option>
                      </Select>
                  </div>
                </div>
              </div>
            )}

            {/* Address & Location */}
            {activeTab === 'address' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="lg:col-span-2">
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Alamat</Label>
                      <Textarea
                        value={formData.address}
                        onChange={(e) => update('address', e.target.value)}
                        rows={3}
                        placeholder="Masukkan alamat lengkap"
                      />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Kecamatan</Label>
                    <KecamatanSearch
                      value={formData.subdistrict}
                      onChange={(v) => update('subdistrict', v)}
                      onPick={(hit) => setFormData((prev) => ({ ...prev, city: hit.kabupaten, province: hit.provinsi }))}
                      scope="nasional"
                      placeholder="Ketik kecamatan…"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Kota</Label>
                    <Input
                      type="text"
                      value={formData.city}
                      onChange={(e) => update('city', e.target.value)}
                      placeholder="Kota / Kabupaten"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Provinsi</Label>
                    <Input
                      type="text"
                      value={formData.province}
                      onChange={(e) => update('province', e.target.value)}
                      placeholder="Provinsi"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Kode Pos</Label>
                    <Input
                      type="text"
                      value={formData.postalCode}
                      onChange={(e) => update('postalCode', e.target.value)}
                      placeholder="Masukkan kode pos"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Negara</Label>
                    <Input
                      type="text"
                      value={formData.country}
                      onChange={(e) => update('country', e.target.value)}
                      placeholder="Masukkan negara"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Tanggal Lahir</Label>
                      <Input
                        type="date"
                        value={formData.dateOfBirth}
                        onChange={(e) => update('dateOfBirth', e.target.value)}
                      />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Kelamin</Label>
                    <Select
                      value={formData.gender}
                      onChange={(e) => update('gender', e.target.value)}
                    >
                      <option value="">Pilih Jenis Kelamin</option>
                      <option value="L">Laki-laki</option>
                      <option value="P">Perempuan</option>
                    </Select>
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Agama</Label>
                    <Input
                      type="text"
                      value={formData.religion}
                      onChange={(e) => update('religion', e.target.value)}
                      placeholder="Masukkan agama"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Identity & Tax */}
            {activeTab === 'identity' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Identitas</Label>
                    <Select
                      value={formData.idType}
                      onChange={(e) => update('idType', e.target.value)}
                    >
                      <option value="">Pilih Jenis Identitas</option>
                      <option value="KTP">KTP</option>
                      <option value="SIM">SIM</option>
                      <option value="PASSPORT">Passport</option>
                      <option value="KITAS">KITAS</option>
                    </Select>
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nomor Identitas</Label>
                    <Input
                      type="text"
                      value={formData.idNumber}
                      onChange={(e) => update('idNumber', e.target.value)}
                      placeholder="Masukkan nomor identitas"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Nama (Pajak)</Label>
                    <Input
                      type="text"
                      value={formData.taxName}
                      onChange={(e) => update('taxName', e.target.value)}
                      placeholder="Masukkan nama untuk pajak"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Jenis Identitas Pajak</Label>
                    <Select
                      value={formData.taxIdType}
                      onChange={(e) => update('taxIdType', e.target.value)}
                    >
                      <option value="">Pilih Jenis Identitas Pajak</option>
                      <option value="NPWP">NPWP</option>
                      <option value="KTP">KTP</option>
                    </Select>
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">No NPWP/KTP</Label>
                    <Input
                      type="text"
                      value={formData.taxId}
                      onChange={(e) => update('taxId', e.target.value)}
                      placeholder="Masukkan nomor NPWP/KTP"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">IDTKU</Label>
                    <Input
                      type="text"
                      value={formData.idTKU}
                      onChange={(e) => update('idTKU', e.target.value)}
                      placeholder="Masukkan IDTKU"
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Detail Transaksi Pajak</Label>
                    <Input
                      type="text"
                      value={formData.taxTransactionDetail}
                      onChange={(e) => update('taxTransactionDetail', e.target.value)}
                      placeholder="01/02/03..dst"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Alamat (Pajak)</Label>
                      <Textarea
                        value={formData.taxAddress}
                        onChange={(e) => update('taxAddress', e.target.value)}
                        rows={3}
                        placeholder="Masukkan alamat untuk pajak"
                      />
                  </div>
                </div>
              </div>
            )}

            {/* Credit & Limit */}
            {activeTab === 'credit' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Plafon Nilai (Credit Limit)</Label>
                      <Input
                        type="number"
                        value={formData.creditLimit}
                        onChange={(e) => update('creditLimit', parseFloat(e.target.value) || 0)}
                        placeholder="0"
                        min={0}
                      />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Plafon Jumlah Nota</Label>
                    <Input
                      type="number"
                      value={formData.creditLimitNoteCount}
                      onChange={(e) => update('creditLimitNoteCount', parseInt(e.target.value) || 0)}
                      placeholder="0"
                      min={0}
                    />
                  </div>

                  <div>
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Payment Term (Hari)</Label>
                    <Input
                      type="number"
                      value={formData.paymentTermDays}
                      onChange={(e) => update('paymentTermDays', parseInt(e.target.value) || 0)}
                      placeholder="0"
                      min={0}
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <Label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5">Keterangan</Label>
                      <Textarea
                        value={formData.notes}
                        onChange={(e) => update('notes', e.target.value)}
                        rows={4}
                        placeholder="Masukkan keterangan tambahan"
                      />
                  </div>
                </div>
              </div>
            )}
          </form>
        )}

        {/* Sticky Footer */}
        {!loadingCustomer && (
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200 dark:border-gray-700 shrink-0 bg-gray-50 dark:bg-gray-950 rounded-b-2xl">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={mutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={mutation.isPending}
              className="flex items-center gap-2"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{isEdit ? 'Simpan Perubahan' : 'Simpan Pelanggan'}</span>
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
