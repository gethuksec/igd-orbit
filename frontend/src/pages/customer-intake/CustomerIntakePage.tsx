import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { FormSelect } from '@/components/ui/form-select';
import {
  customerIntakeService,
  type CustomerIntakeSubmitResult,
} from '@/services/customer-intake.service';

const inputCls =
  'min-h-[46px] text-[15px] border-gray-300 dark:border-gray-600 focus-visible:ring-red-600 focus-visible:border-red-600';
const selectCls =
  'w-full min-h-[46px] text-[15px] px-3 border-[1.5px] border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-900 focus:outline-none focus:border-red-600';

const PHONE_BRANDS = [
  'Apple (iPhone)',
  'Samsung',
  'Xiaomi',
  'Redmi',
  'POCO',
  'OPPO',
  'vivo',
  'realme',
  'Infinix',
  'TECNO',
  'Huawei',
  'HONOR',
  'ASUS',
  'Lenovo',
  'Nokia',
  'Sony',
  'Motorola',
  'Advan',
  'Lainnya',
];

const RELIGIONS = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'];

const INFO_SOURCES = [
  'Facebook',
  'Google Maps',
  'Google Search',
  'Instagram',
  'Lewat Depan Toko',
  'Pernah Kesini Sebelumnya',
  'Rekomendasi teman atau keluarga',
  'Threads',
  'TikTok',
  'WhatsApp',
  'Youtube',
  'Lainnya',
];

interface FormState {
  queueNumber: string;
  hasVisitedBefore: string;
  fullName: string;
  nickname: string;
  phone: string;
  alternatePhone: string;
  gender: string;
  birthDate: string;
  religion: string;
  phoneBrand: string;
  phoneType: string;
  phoneIssue: string;
  provinceCode: string;
  regencyCode: string;
  districtCode: string;
  address: string;
  postalCode: string;
  email: string;
  occupation: string;
  instagram: string;
  tiktok: string;
  facebook: string;
  youtube: string;
  threads: string;
  infoSource: string;
}

const emptyForm = (): FormState => ({
  queueNumber: '',
  hasVisitedBefore: '',
  fullName: '',
  nickname: '',
  phone: '',
  alternatePhone: '',
  gender: '',
  birthDate: '',
  religion: '',
  phoneBrand: '',
  phoneType: '',
  phoneIssue: '',
  provinceCode: '',
  regencyCode: '',
  districtCode: '',
  address: '',
  postalCode: '',
  email: '',
  occupation: '',
  instagram: '',
  tiktok: '',
  facebook: '',
  youtube: '',
  threads: '',
  infoSource: '',
});

const PHONE_RE = /^(\+62|62|0)[0-9]{8,13}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cleanPhone = (raw: string) => raw.replace(/[\s\-().]/g, '');

const getErrorMessage = (e: unknown): string => {
  if (typeof e !== 'object' || e === null || !('response' in e)) return '';
  const response = (e as { response?: { data?: { message?: unknown } } }).response;
  const msg = response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  if (typeof msg === 'string') return msg;
  return '';
};

export default function CustomerIntakePage() {
  const { token = '' } = useParams<{ token: string }>();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formErr, setFormErr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<CustomerIntakeSubmitResult | null>(null);

  const ctx = useQuery({
    queryKey: ['customer-intake-context', token],
    queryFn: () => customerIntakeService.getContext(token),
    retry: false,
  });

  const provincesQuery = useQuery({
    queryKey: ['customer-intake-provinces', token],
    queryFn: () => customerIntakeService.getProvinces(token),
    enabled: !!ctx.data,
    staleTime: Infinity,
    retry: false,
  });

  const regenciesQuery = useQuery({
    queryKey: ['customer-intake-regencies', token, form.provinceCode],
    queryFn: () => customerIntakeService.getRegencies(token, form.provinceCode),
    enabled: !!ctx.data && !!form.provinceCode,
    staleTime: Infinity,
    retry: false,
  });

  const districtsQuery = useQuery({
    queryKey: ['customer-intake-districts', token, form.regencyCode],
    queryFn: () => customerIntakeService.getDistricts(token, form.regencyCode),
    enabled: !!ctx.data && !!form.regencyCode,
    staleTime: Infinity,
    retry: false,
  });

  const set = (patch: Partial<FormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (formErr) setFormErr('');
  };

  const resetForm = () => {
    setForm(emptyForm());
    setFormErr('');
    setDone(null);
    window.scrollTo(0, 0);
  };

  const submit = async () => {
    setFormErr('');
    if (!form.hasVisitedBefore) {
      setFormErr('Pilih jawaban apakah sebelumnya pernah berkunjung ke IGD Ponsel.');
      return;
    }
    if (!form.fullName.trim()) {
      setFormErr('Nama Lengkap wajib diisi.');
      return;
    }
    if (!form.nickname.trim()) {
      setFormErr('Nama Panggilan wajib diisi.');
      return;
    }
    if (!form.phone.trim()) {
      setFormErr('Nomor HP yang Digunakan wajib diisi.');
      return;
    }
    if (!PHONE_RE.test(cleanPhone(form.phone))) {
      setFormErr('Nomor HP tidak valid. Format: 08… atau +62….');
      return;
    }
    if (form.alternatePhone.trim() && !PHONE_RE.test(cleanPhone(form.alternatePhone))) {
      setFormErr('Nomor HP Alternatif tidak valid. Format: 08… atau +62….');
      return;
    }
    if (!form.gender) {
      setFormErr('Jenis Kelamin wajib dipilih.');
      return;
    }
    if (!form.phoneBrand) {
      setFormErr('Merek HP wajib dipilih.');
      return;
    }
    if (!form.phoneType.trim()) {
      setFormErr('Tipe HP wajib diisi.');
      return;
    }
    if (!form.provinceCode) {
      setFormErr('Provinsi wajib dipilih.');
      return;
    }
    if (!form.regencyCode) {
      setFormErr('Kabupaten/Kota wajib dipilih.');
      return;
    }
    if (!form.districtCode) {
      setFormErr('Kecamatan wajib dipilih.');
      return;
    }
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) {
      setFormErr('Format email tidak valid.');
      return;
    }
    if (!form.infoSource) {
      setFormErr('Sumber Informasi wajib dipilih.');
      return;
    }

    const provinceName =
      provincesQuery.data?.find((p) => p.code === form.provinceCode)?.name || '';
    const cityName =
      regenciesQuery.data?.find((r) => r.code === form.regencyCode)?.name || '';
    const subdistrictName =
      districtsQuery.data?.find((d) => d.code === form.districtCode)?.name || '';

    if (!provinceName || !cityName || !subdistrictName) {
      setFormErr('Data wilayah tidak ditemukan. Silakan pilih ulang wilayah Anda.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await customerIntakeService.submit(token, {
        ...(form.queueNumber.trim() ? { queueNumber: form.queueNumber.trim() } : {}),
        hasVisitedBefore: form.hasVisitedBefore === 'true',
        name: form.fullName.trim(),
        nickname: form.nickname.trim(),
        phone: form.phone.trim(),
        ...(form.alternatePhone.trim() ? { alternatePhone: form.alternatePhone.trim() } : {}),
        gender: form.gender as 'L' | 'P',
        ...(form.birthDate ? { dateOfBirth: form.birthDate } : {}),
        ...(form.religion ? { religion: form.religion } : {}),
        deviceBrand: form.phoneBrand,
        deviceModel: form.phoneType.trim(),
        ...(form.phoneIssue.trim() ? { deviceComplaint: form.phoneIssue.trim() } : {}),
        province: provinceName,
        city: cityName,
        subdistrict: subdistrictName,
        ...(form.address.trim() ? { address: form.address.trim() } : {}),
        ...(form.postalCode.trim() ? { postalCode: form.postalCode.trim() } : {}),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(form.occupation.trim() ? { occupation: form.occupation.trim() } : {}),
        ...(form.instagram.trim() ? { instagram: form.instagram.trim() } : {}),
        ...(form.tiktok.trim() ? { tiktok: form.tiktok.trim() } : {}),
        ...(form.facebook.trim() ? { facebook: form.facebook.trim() } : {}),
        ...(form.youtube.trim() ? { youtube: form.youtube.trim() } : {}),
        ...(form.threads.trim() ? { threads: form.threads.trim() } : {}),
        infoSource: form.infoSource,
      });
      setDone(res);
      window.scrollTo(0, 0);
    } catch (e: unknown) {
      setFormErr(getErrorMessage(e) || 'Gagal mengirim data, coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  if (ctx.isLoading) {
    return (
      <div className="min-h-screen bg-gray-100 dark:bg-gray-800 flex items-center justify-center p-6">
        <p className="text-gray-500 dark:text-gray-400">Memuat formulir…</p>
      </div>
    );
  }

  if (ctx.isError || !ctx.data) {
    return (
      <div className="min-h-screen bg-gray-100 dark:bg-gray-800 flex items-center justify-center p-6">
        <Card className="max-w-sm w-full">
          <CardContent className="p-6 text-center space-y-3">
            <AlertCircle className="w-10 h-10 mx-auto text-red-600 dark:text-red-400" />
            <h1 className="font-bold text-lg">Tautan tidak valid</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Link formulir ini tidak dikenal atau sudah tidak berlaku. Minta link terbaru ke outlet IGD Ponsel Anda.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { outlet } = ctx.data;

  if (done) {
    return (
      <div className="min-h-screen bg-gray-100 dark:bg-gray-800">
        <div className="max-w-lg mx-auto pb-10">
          <header className="bg-red-600 text-white px-4 py-4 sticky top-0 z-10">
            <h1 className="font-bold text-[17px]">IGD PONSEL &amp; iSaid</h1>
            <p className="text-[12.5px] opacity-90 mt-0.5">
              Formulir Data Pelanggan{' '}
              <span className="bg-white/20 rounded-full px-2 py-0.5 text-[11.5px] font-semibold">
                {outlet.name} • {outlet.code}
              </span>
            </p>
          </header>
          <div className="px-5 pt-8 text-center">
            <div className="w-[76px] h-[76px] rounded-full bg-green-50 dark:bg-green-950 border-2 border-green-200 dark:border-green-800 text-green-700 dark:text-green-300 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h2 className="font-bold text-xl mt-3">
              {done.status === 'created' ? 'Data pelanggan tersimpan!' : 'Data kunjungan tercatat!'}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-2 leading-relaxed">
              {done.status === 'created'
                ? 'Terima kasih telah melengkapi data pelanggan IGD Group. Silakan lanjutkan ke kasir atau CS kami.'
                : 'Nomor HP Anda sudah terdaftar sebagai pelanggan IGD Group. Silakan lanjutkan ke kasir atau CS kami.'}
            </p>
          </div>
          <div className="px-3 mt-6">
            <Button
              className="w-full min-h-[52px] text-base font-extrabold bg-red-600 hover:bg-red-700"
              onClick={resetForm}
            >
              Isi Formulir Baru
            </Button>
          </div>
          <p className="text-center text-[12.5px] text-gray-500 dark:text-gray-400 px-4 mt-4">
            Terima kasih telah melengkapi data pelanggan IGD Group
          </p>
          <div className="mt-4 flex justify-center">
            <Badge variant="secondary" className="text-[11px] text-gray-400 dark:text-gray-500">
              ORBIT • Data Pelanggan
            </Badge>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-800">
      <div className="max-w-lg mx-auto pb-28">
        <header className="bg-red-600 text-white px-4 py-4 sticky top-0 z-10">
          <h1 className="font-bold text-[17px]">IGD PONSEL &amp; iSaid</h1>
          <p className="text-[12.5px] opacity-90 mt-0.5">
            Formulir Data Pelanggan{' '}
            <span className="bg-white/20 rounded-full px-2 py-0.5 text-[11.5px] font-semibold">
              {outlet.name} • {outlet.code}
            </span>
          </p>
        </header>

        <div className="px-3 pt-3 space-y-3">
          <p className="text-[13px] text-gray-600 dark:text-gray-300 px-1">
            Lengkapi data berikut untuk membantu kami dalam memberikan pelayanan terbaik untuk Anda. Kolom bertanda * wajib diisi.
          </p>

          <Card>
            <CardContent className="p-4 space-y-3">
              <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 font-bold">
                A. Informasi Kunjungan
              </h2>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Nomor Antrian <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.queueNumber}
                  onChange={(e) => set({ queueNumber: e.target.value })}
                  placeholder="Isikan nomor urut antrian yang Anda dapatkan, Contoh: 12"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Apakah sebelumnya pernah berkunjung ke IGD Ponsel? <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.hasVisitedBefore}
                  onChange={(e) => set({ hasVisitedBefore: e.target.value })}
                  placeholder="Pilih jawaban"
                >
                  <option value="true">Sudah Pernah</option>
                  <option value="false">Belum Pernah</option>
                </FormSelect>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-3">
              <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 font-bold">
                B. Data Diri Pelanggan
              </h2>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Nama Lengkap <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <Input
                  className={`${inputCls} mt-1`}
                  value={form.fullName}
                  onChange={(e) => set({ fullName: e.target.value })}
                  placeholder="Isikan Nama Lengkap Anda, untuk meminimalisir kesalahan data"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Nama Panggilan <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <Input
                  className={`${inputCls} mt-1`}
                  value={form.nickname}
                  onChange={(e) => set({ nickname: e.target.value })}
                  placeholder="Isikan Nama Panggilan Anda, untuk memudahkan kami dalam menyapa Anda"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Nomor HP yang Digunakan <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <Input
                  type="tel"
                  inputMode="tel"
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.phone}
                  onChange={(e) => set({ phone: e.target.value })}
                  placeholder="Contoh: 08xxxxxxxxxx"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Nomor HP Alternatif <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  type="tel"
                  inputMode="tel"
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.alternatePhone}
                  onChange={(e) => set({ alternatePhone: e.target.value })}
                  placeholder="Isikan Nomor HP Alternatif Anda, untuk memudahkan kami dalam memberikan informasi kepada Anda"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Jenis Kelamin <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.gender}
                  onChange={(e) => set({ gender: e.target.value })}
                  placeholder="Pilih jawaban"
                >
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </FormSelect>
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Tanggal Lahir <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  type="date"
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.birthDate}
                  onChange={(e) => set({ birthDate: e.target.value })}
                />
                <p className="text-[12px] text-gray-500 dark:text-gray-400 mt-1.5">
                  Tanggal lahir digunakan untuk mendukung program khusus IGD Group yang berkaitan dengan hari ulang tahun pelanggan.
                </p>
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Agama <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.religion}
                  onChange={(e) => set({ religion: e.target.value })}
                  placeholder="Pilih jawaban"
                >
                  {RELIGIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </FormSelect>
                <p className="text-[12px] text-gray-500 dark:text-gray-400 mt-1.5">
                  Digunakan untuk mendukung program spesial keagamaan dari IGD Group untuk Anda.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-3">
              <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 font-bold">
                C. Informasi HP
              </h2>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Merek HP <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.phoneBrand}
                  onChange={(e) => set({ phoneBrand: e.target.value })}
                  placeholder="Pilih merek HP"
                >
                  {PHONE_BRANDS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Tipe HP <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.phoneType}
                  onChange={(e) => set({ phoneType: e.target.value })}
                  placeholder="Contoh: Samsung Galaxy A15"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Keluhan atau Kerusakan HP{' '}
                  <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Textarea
                  className={`${inputCls} mt-1`}
                  value={form.phoneIssue}
                  onChange={(e) => set({ phoneIssue: e.target.value })}
                  placeholder="Ceritakan kendala HP yang dialami"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-3">
              <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 font-bold">
                D. Alamat Customer
              </h2>
              <p className="text-[12.5px] text-gray-500 dark:text-gray-400">
                Pilih wilayah secara berurutan agar pilihan berikutnya menyesuaikan wilayah sebelumnya.
              </p>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Provinsi <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.provinceCode}
                  onChange={(e) => set({ provinceCode: e.target.value, regencyCode: '', districtCode: '' })}
                  placeholder={provincesQuery.isLoading ? 'Memuat provinsi…' : 'Pilih provinsi'}
                  disabled={provincesQuery.isLoading}
                >
                  {(provincesQuery.data || []).map((p) => (
                    <option key={p.code} value={p.code}>{p.name}</option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Kabupaten/Kota <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.regencyCode}
                  onChange={(e) => set({ regencyCode: e.target.value, districtCode: '' })}
                  placeholder={
                    !form.provinceCode
                      ? 'Pilih provinsi terlebih dahulu'
                      : regenciesQuery.isLoading
                        ? 'Memuat kabupaten/kota…'
                        : 'Pilih kabupaten/kota'
                  }
                  disabled={!form.provinceCode || regenciesQuery.isLoading}
                >
                  {(regenciesQuery.data || []).map((r) => (
                    <option key={r.code} value={r.code}>{r.name}</option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Kecamatan <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.districtCode}
                  onChange={(e) => set({ districtCode: e.target.value })}
                  placeholder={
                    !form.regencyCode
                      ? 'Pilih kabupaten/kota terlebih dahulu'
                      : districtsQuery.isLoading
                        ? 'Memuat kecamatan…'
                        : 'Pilih kecamatan'
                  }
                  disabled={!form.regencyCode || districtsQuery.isLoading}
                >
                  {(districtsQuery.data || []).map((d) => (
                    <option key={d.code} value={d.code}>{d.name}</option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Alamat Lengkap <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Textarea
                  className={`${inputCls} mt-1`}
                  value={form.address}
                  onChange={(e) => set({ address: e.target.value })}
                  placeholder="Nama jalan, nomor rumah, RT/RW, dusun, atau patokan"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Kode Pos <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  inputMode="numeric"
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.postalCode}
                  onChange={(e) => set({ postalCode: e.target.value })}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-3">
              <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 font-bold">
                E. Informasi Tambahan
              </h2>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Email <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  type="email"
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.email}
                  onChange={(e) => set({ email: e.target.value })}
                  placeholder="Contoh: nama@email.com"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Profesi <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.occupation}
                  onChange={(e) => set({ occupation: e.target.value })}
                  placeholder="Contoh: Pelajar, mahasiswa, karyawan"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Instagram <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.instagram}
                  onChange={(e) => set({ instagram: e.target.value })}
                  placeholder="@username"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  TikTok <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.tiktok}
                  onChange={(e) => set({ tiktok: e.target.value })}
                  placeholder="@username"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Facebook <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.facebook}
                  onChange={(e) => set({ facebook: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  YouTube <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.youtube}
                  onChange={(e) => set({ youtube: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Threads <span className="font-normal text-gray-400 dark:text-gray-500">(opsional)</span>
                </Label>
                <Input
                  data-caps="off"
                  className={`${inputCls} mt-1`}
                  value={form.threads}
                  onChange={(e) => set({ threads: e.target.value })}
                  placeholder="@username"
                />
              </div>
              <div>
                <Label className="text-[13.5px] font-semibold">
                  Sumber Informasi <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <FormSelect
                  className={`${selectCls} mt-1`}
                  value={form.infoSource}
                  onChange={(e) => set({ infoSource: e.target.value })}
                  placeholder="Pilih jawaban"
                >
                  {INFO_SOURCES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </FormSelect>
              </div>
            </CardContent>
          </Card>

          {formErr && (
            <div className="text-sm rounded-lg px-3 py-2.5 bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 flex gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {formErr}
            </div>
          )}

          <p className="text-center text-[12.5px] text-gray-500 dark:text-gray-400 px-4 pb-2">
            Terima kasih telah melengkapi data pelanggan IGD Group
          </p>
        </div>

        <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-lg bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700 px-3 py-2.5">
          <Button
            className="w-full min-h-[52px] text-base font-extrabold bg-red-600 hover:bg-red-700"
            onClick={submit}
            disabled={submitting}
          >
            {submitting ? 'Mengirim…' : 'Kirim Data Pelanggan'}
          </Button>
        </div>

        <div className="mt-4 flex justify-center">
          <Badge variant="secondary" className="text-[11px] text-gray-400 dark:text-gray-500">
            ORBIT • Data Pelanggan
          </Badge>
        </div>
      </div>
    </div>
  );
}
