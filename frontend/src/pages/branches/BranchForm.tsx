import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Loader2, ArrowLeft, Store, MapPin, ChevronRight } from 'lucide-react';
import { branchesService, type BranchType } from '../../services/branches.service';
import { api } from '../../services/api';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import WilayahCascade from '@/components/WilayahCascade';
import LocationMapPicker, { formatCoordPair, parseCoordInput } from '@/components/branch/LocationMapPicker';
import { FormSelect } from '@/components/ui/form-select';

const parseOptionalNumber = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

const labelCls = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';

export default function BranchForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    code: '',
    name: '',
    type: 'SALES' as BranchType,
    latitude: '',
    longitude: '',
    attendanceRadiusM: 100 as number | null,
    outletLevel: 1 as number | null,
    group: '',
    phone: '',
    email: '',
    address: '',
    subdistrict: '',
    city: '',
    province: '',
    director: '',
    contactPerson: '',
    mobilePhone: '',
    headOfServiceId: '',
    isActive: true,
    operatingHours: {} as Record<string, any>,
  });
  const [coordInput, setCoordInput] = useState('');

  const { data: branch, isLoading: loadingBranch } = useQuery({
    queryKey: ['branch', id],
    queryFn: () => branchesService.getById(id!),
    enabled: !!id,
  });

  const { data: hsUsers = [], isLoading: loadingHSUsers } = useQuery({
    queryKey: ['hs-users'],
    queryFn: async () => {
      const response = await api.get('/branches/hs-users/list');
      return response.data;
    },
  });

  useEffect(() => {
    if (branch) {
      const latitude = branch.latitude != null ? String(branch.latitude) : '';
      const longitude = branch.longitude != null ? String(branch.longitude) : '';
      setFormData({
        code: branch.code || '',
        name: branch.name || '',
        type: branch.type || 'SALES',
        latitude,
        longitude,
        attendanceRadiusM: toNullableNumber(branch.attendanceRadiusM),
        outletLevel: toNullableNumber(branch.outletLevel) ?? 1,
        group: branch.group || '',
        phone: branch.phone || '',
        email: branch.email || '',
        address: branch.address || '',
        subdistrict: (branch as any).subdistrict || '',
        city: branch.city || '',
        province: branch.province || '',
        director: branch.director || '',
        contactPerson: branch.contactPerson || '',
        mobilePhone: branch.mobilePhone || '',
        headOfServiceId: branch.headOfServiceId || '',
        isActive: branch.isActive !== false,
        operatingHours: branch.operatingHours || {},
      });
      setCoordInput(formatCoordPair(latitude, longitude));
    }
  }, [branch]);

  const mutation = useMutation({
    mutationFn: (data: any) => {
      if (isEdit) {
        return branchesService.update(id!, data);
      }
      return branchesService.create(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      toast.success(isEdit ? 'Cabang berhasil diupdate' : 'Cabang berhasil ditambahkan');
      navigate('/branches');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Terjadi kesalahan');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { code, ...rest } = formData;
    const payload: any = {
      ...rest,
      latitude: parseOptionalNumber(formData.latitude),
      longitude: parseOptionalNumber(formData.longitude),
      attendanceRadiusM: formData.attendanceRadiusM,
      outletLevel: Math.max(1, formData.outletLevel ?? 1),
      headOfServiceId: formData.headOfServiceId || null,
    };
    if (!isEdit && code.trim()) {
      payload.code = code.trim();
    }
    mutation.mutate(payload);
  };

  const handleCoordInputChange = (value: string) => {
    setCoordInput(value);
    if (value.trim() === '') {
      setFormData((prev) => ({ ...prev, latitude: '', longitude: '' }));
      return;
    }
    const parsed = parseCoordInput(value);
    if (parsed) {
      setFormData((prev) => ({
        ...prev,
        latitude: parsed.lat.toFixed(6),
        longitude: parsed.lng.toFixed(6),
      }));
    }
  };

  const handleMapChange = (next: { latitude: string; longitude: string }) => {
    setFormData((prev) => ({
      ...prev,
      latitude: next.latitude,
      longitude: next.longitude,
    }));
    setCoordInput(formatCoordPair(next.latitude, next.longitude));
  };

  if (loadingBranch) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => navigate('/branches')}
            className="h-9 w-9 shrink-0"
            aria-label="Kembali ke daftar cabang"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-emerald-600 dark:border-gray-700 dark:bg-gray-950 dark:text-emerald-400">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Link to="/admin" className="hover:text-foreground">Beranda</Link>
              <ChevronRight className="h-3 w-3" />
              <Link to="/branches" className="hover:text-foreground">Cabang</Link>
              <ChevronRight className="h-3 w-3" />
              <span className="font-medium text-foreground">
                {isEdit ? 'Edit Cabang' : 'Tambah Cabang'}
              </span>
            </div>
            <h1 className="mt-0.5 truncate text-xl font-semibold tracking-tight text-foreground">
              {isEdit ? 'Edit Cabang' : 'Tambah Cabang Baru'}
            </h1>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {/* Informasi Cabang */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-3 flex items-center gap-2 border-b border-gray-100 pb-3 dark:border-gray-800">
            <Store className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-foreground">Informasi Cabang</h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelCls}>Kode Cabang</label>
              <Input
                type="text"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                placeholder={isEdit ? '-' : 'Auto (BR-xxxx)'}
                disabled={isEdit}
                readOnly={isEdit}
                className={`font-mono ${isEdit ? 'bg-gray-50 dark:bg-gray-950' : ''}`}
                data-caps="off"
              />
            </div>
            <div>
              <label className={labelCls}>
                Nama Cabang <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Contoh: Cabang Jakarta Pusat"
              />
            </div>
            <div>
              <label className={labelCls}>Tipe Cabang</label>
              <FormSelect
                value={formData.type}
                onChange={(e) =>
                  setFormData({ ...formData, type: e.target.value as BranchType })
                }
              >
                <option value="SALES">Sales / Outlet</option>
                <option value="NON_SALES">Non-Sales (Kantor / Operasional)</option>
              </FormSelect>
            </div>
            <div>
              <label className={labelCls}>Status</label>
              <div className="flex h-10 items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={formData.isActive}
                  aria-label="Status cabang"
                  onClick={() => setFormData((prev) => ({ ...prev, isActive: !prev.isActive }))}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.isActive ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
                <span className="text-sm text-gray-600 dark:text-gray-400">
                  {formData.isActive ? 'Aktif' : 'Tidak Aktif'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelCls}>Grup</label>
              <Input
                type="text"
                value={formData.group}
                onChange={(e) => setFormData({ ...formData, group: e.target.value })}
                placeholder="Contoh: Pusat, Cabang"
              />
            </div>
            <div>
              <label className={labelCls}>Level Outlet</label>
              <NumberInput
                integer={true}
                min={1}
                step={1}
                value={formData.outletLevel}
                onValueChange={(outletLevel) =>
                  setFormData({ ...formData, outletLevel })
                }
                placeholder="1"
                className="font-mono"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Level 1 = Pusat/Distributor, dapat melakukan Transfer Outlet
              </p>
            </div>
            <div>
              <label className={labelCls}>
                Head of Service (HS){' '}
                {formData.type === 'SALES' ? (
                  <span className="text-red-500 dark:text-red-400">*</span>
                ) : (
                  <span className="font-normal text-muted-foreground">(Opsional)</span>
                )}
              </label>
              {loadingHSUsers ? (
                <div className="flex h-10 items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memuat data HS...
                </div>
              ) : (
                <FormSelect
                  required={formData.type === 'SALES'}
                  value={formData.headOfServiceId}
                  onChange={(e) => setFormData({ ...formData, headOfServiceId: e.target.value })}
                >
                  <option value="">Pilih Head of Service</option>
                  {hsUsers.map((user: any) => (
                    <option key={user.id} value={user.id}>
                      {user.fullName || user.email} {user.phone ? `(${user.phone})` : ''}
                    </option>
                  ))}
                </FormSelect>
              )}
            </div>
            <div>
              <label className={labelCls}>Direktur</label>
              <Input
                type="text"
                value={formData.director}
                onChange={(e) => setFormData({ ...formData, director: e.target.value })}
                placeholder="Nama direktur"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Contact Person</label>
              <Input
                type="text"
                value={formData.contactPerson}
                onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                placeholder="Nama contact person"
              />
            </div>
            <div>
              <label className={labelCls}>No. HP / WhatsApp</label>
              <Input
                type="tel"
                value={formData.mobilePhone}
                onChange={(e) => setFormData({ ...formData, mobilePhone: e.target.value })}
                placeholder="081234567890"
                data-caps="off"
              />
            </div>
          </div>
        </div>

        {/* Alamat & Kontak */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-3 flex items-center gap-2 border-b border-gray-100 pb-3 dark:border-gray-800">
            <MapPin className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-foreground">Alamat & Kontak</h2>
          </div>

          <div className="space-y-3">
            <div>
              <label className={labelCls}>Alamat Lengkap</label>
              <Input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                placeholder="Jl. Contoh No. 123"
              />
            </div>

            <WilayahCascade
              value={{
                province: formData.province,
                city: formData.city,
                subdistrict: formData.subdistrict,
              }}
              onChange={(next) => setFormData({ ...formData, ...next })}
              required
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Telepon</label>
                <Input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="081234567890"
                  data-caps="off"
                />
              </div>
              <div>
                <label className={labelCls}>Email</label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="cabang@example.com"
                  data-caps="off"
                />
              </div>
            </div>

            <LocationMapPicker
              latitude={formData.latitude}
              longitude={formData.longitude}
              radiusM={
                formData.attendanceRadiusM != null ? String(formData.attendanceRadiusM) : ''
              }
              label={formData.name || 'Lokasi Cabang'}
              onChange={handleMapChange}
              heightClass="h-56"
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Titik Lokasi</label>
                <Input
                  type="text"
                  value={coordInput}
                  onChange={(e) => handleCoordInputChange(e.target.value)}
                  placeholder="-6.200000, 106.816666"
                  className="font-mono"
                  data-caps="off"
                />
              </div>
              <div>
                <label className={labelCls}>Radius Absensi (meter)</label>
                <NumberInput
                  integer={true}
                  min={0}
                  value={formData.attendanceRadiusM}
                  onValueChange={(attendanceRadiusM) =>
                    setFormData({ ...formData, attendanceRadiusM })
                  }
                  placeholder="100"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/branches')}
            disabled={mutation.isPending}
          >
            Batal
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="mr-1 h-4 w-4" />
                {isEdit ? 'Simpan Perubahan' : 'Simpan Cabang'}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
