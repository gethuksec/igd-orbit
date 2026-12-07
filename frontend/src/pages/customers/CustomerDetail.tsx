import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  Receipt,
  Save,
  SlidersHorizontal,
  Wallet,
  ShoppingCart,
  Wrench,
} from 'lucide-react';
import { customersService } from '../../services/customers.service';
import { salesService } from '../../services/sales.service';
import KecamatanSearch from '@/components/KecamatanSearch';
import {
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  StatusDot,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

type DetailTab = 'profil' | 'riwayat' | 'deposit';

const inputCls =
  'block w-full px-4 py-3 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base bg-white dark:bg-gray-900 transition-all';
const labelCls = 'block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2';
const sectionTitleCls = 'text-lg font-bold text-gray-900 dark:text-gray-100';
const sectionSubCls = 'text-sm text-gray-500 dark:text-gray-400 mt-0.5';

const STATUS_META: Record<string, { label: string; tone: 'ok' | 'warn' }> = {
  lunas: { label: 'Lunas', tone: 'ok' },
  selesai: { label: 'Selesai', tone: 'ok' },
  proses: { label: 'Proses', tone: 'warn' },
};

function formatIDR(n: number) {
  return `Rp ${Number(n || 0).toLocaleString('id-ID')}`;
}

function formatDate(d: string) {
  if (!d) return '-';
  return new Date(d).toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default function CustomerDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<DetailTab>('profil');

  const {
    data: customer,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['customer', id],
    queryFn: () => customersService.getById(id!),
    enabled: !!id,
    retry: 1,
  });

  // ── Profil form state (visible subset only; hidden columns are never sent,
  // so tax/personal/notes data already in DB is preserved on save) ──
  const [formData, setFormData] = useState({
    greeting: '',
    name: '',
    gender: '',
    customerType: 'retail',
    tier: 'REGULAR',
    phone: '',
    email: '',
    idType: '',
    idNumber: '',
    province: '',
    city: '',
    subdistrict: '',
    postalCode: '',
    address: '',
    creditLimit: 0,
    creditLimitNoteCount: 0,
    paymentTermDays: 0,
  });

  useEffect(() => {
    if (!customer) return;
    const c: any = customer;
    setFormData({
      greeting: c.greeting || '',
      name: c.name || '',
      gender: c.gender || '',
      customerType: c.customerType || 'retail',
      tier:
        typeof c.tier === 'object' && c.tier !== null
          ? c.tier.code
          : c.tier || 'REGULAR',
      phone: c.phone || '',
      email: c.email || '',
      idType: c.idType || '',
      idNumber: c.idNumber || '',
      province: c.province || '',
      city: c.city || '',
      subdistrict: c.subdistrict || '',
      postalCode: c.postalCode || '',
      address: c.address || '',
      creditLimit: c.creditLimit || 0,
      creditLimitNoteCount: c.creditLimitNoteCount || 0,
      paymentTermDays: c.paymentTermDays || 0,
    });
  }, [customer]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!formData.name.trim()) throw new Error('Nama wajib diisi');
      if (!formData.phone.trim()) throw new Error('Telepon wajib diisi');
      if (!formData.subdistrict.trim()) throw new Error('Kecamatan wajib diisi');
      const payload: any = {
        customerType: formData.customerType,
        greeting: formData.greeting || undefined,
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        email: formData.email || undefined,
        gender: formData.gender || undefined,
        address: formData.address || undefined,
        subdistrict: formData.subdistrict,
        city: formData.city || 'Jember',
        province: formData.province || 'Jawa Timur',
        postalCode: formData.postalCode || undefined,
        idType: formData.idType || undefined,
        idNumber: formData.idNumber || undefined,
        creditLimit: formData.creditLimit || 0,
        creditLimitNoteCount: formData.creditLimitNoteCount || 0,
        paymentTermDays: formData.paymentTermDays || 0,
      };
      if (formData.tier) payload.tierCode = formData.tier;
      return customersService.update(id!, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
      toast.success('Perubahan pelanggan berhasil disimpan');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || err?.message || 'Gagal menyimpan perubahan');
    },
  });

  const resetForm = () => {
    queryClient.invalidateQueries({ queryKey: ['customer', id] });
  };

  // ── Riwayat Transaksi state ──
  const [rwPage, setRwPage] = useState(1);
  const [rwLimit, setRwLimit] = useState<10 | 20 | 50>(10);
  const [rwType, setRwType] = useState('');
  const [rwStatus, setRwStatus] = useState('');
  const [rwSearch, setRwSearch] = useState('');
  const [rwDateFrom, setRwDateFrom] = useState('');
  const [rwDateTo, setRwDateTo] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setRwPage(1), 400);
    return () => clearTimeout(t);
  }, [rwSearch]);

  const { data: txHistory, isLoading: txLoading } = useQuery({
    queryKey: ['customer-transactions', id, rwPage, rwLimit, rwType, rwStatus, rwSearch, rwDateFrom, rwDateTo],
    queryFn: () =>
      customersService.getTransactions(id!, {
        page: rwPage,
        limit: rwLimit,
        type: rwType || undefined,
        status: rwStatus || undefined,
        search: rwSearch || undefined,
        dateFrom: rwDateFrom || undefined,
        dateTo: rwDateTo || undefined,
      }),
    enabled: !!id && tab === 'riwayat',
  });
  const txRows = txHistory?.data || [];
  const txMeta = txHistory?.meta || { page: 1, limit: rwLimit, total: 0, totalPages: 1 };

  // ── Saldo Deposit state ──
  const [depPage, setDepPage] = useState(1);
  const [depLimit, setDepLimit] = useState<10 | 20 | 50>(10);
  const [depDir, setDepDir] = useState('');
  const [depSearch, setDepSearch] = useState('');
  const [depDateFrom, setDepDateFrom] = useState('');
  const [depDateTo, setDepDateTo] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDepPage(1), 400);
    return () => clearTimeout(t);
  }, [depSearch]);

  const { data: depositHistory, isLoading: depLoading } = useQuery({
    queryKey: ['customer-deposits', id, depPage, depLimit, depDir, depSearch, depDateFrom, depDateTo],
    queryFn: () =>
      salesService.getDepositHistory(id!, {
        page: depPage,
        limit: depLimit,
        direction: depDir || undefined,
        search: depSearch || undefined,
        dateFrom: depDateFrom || undefined,
        dateTo: depDateTo || undefined,
      }),
    enabled: !!id && tab === 'deposit',
  });
  const depRows = depositHistory?.data || [];
  const depMeta = depositHistory?.meta || { page: 1, limit: depLimit, total: 0, totalPages: 1 };
  // IGDERP-375 follow-up: GET /customers/:id omits depositBalance —
  // headline number comes from the dedicated balance endpoint instead.
  const { data: depositBalanceData } = useQuery({
    queryKey: ['customer-deposit-balance', id],
    queryFn: () => salesService.getDepositBalance(id!),
    enabled: !!id && tab === 'deposit',
  });
  const depositBalance = Number(depositBalanceData ?? 0);

  const tierName =
    typeof (customer as any)?.tier === 'object' && (customer as any)?.tier !== null
      ? (customer as any).tier.name
      : (customer as any)?.tier || 'No Tier';

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="w-full text-center py-12">
        <p className="text-gray-600 dark:text-gray-400 text-lg">
          {(error as Error)?.message || 'Pelanggan tidak ditemukan'}
        </p>
        <button
          onClick={() => navigate('/customers')}
          className="mt-4 text-primary-600 dark:text-primary-400 hover:underline font-medium"
        >
          Kembali ke daftar pelanggan
        </button>
      </div>
    );
  }

  const c: any = customer;
  const typeLabel =
    c.customerType === 'retail' ? 'Retail' : c.customerType === 'wholesale' ? 'Wholesale' : 'Corporate';

  const pillCls = (active: boolean) =>
    `px-3 py-1 rounded-md text-xs font-medium border transition-colors ${
      active
        ? 'bg-primary/10 border-primary/40 text-primary-700 dark:text-primary-300'
        : 'border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
    }`;

  const txColumns: Column<any>[] = [
    {
      key: 'ref',
      header: 'No. Transaksi',
      cell: (t: any) =>
        t.type === 'sales' ? (
          <Link
            to={`/sales/transactions/${t.id}`}
            className="font-mono text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline whitespace-nowrap"
          >
            {t.referenceNumber}
          </Link>
        ) : (
          <Link
            to={`/service-orders/${t.id}`}
            className="font-mono text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline whitespace-nowrap"
          >
            {t.referenceNumber}
          </Link>
        ),
    },
    {
      key: 'date',
      header: 'Tanggal',
      cell: (t: any) => <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(t.createdAt)}</span>,
    },
    {
      key: 'amount',
      header: 'Nominal',
      cell: (t: any) => <span className="font-mono text-sm font-medium tabular-nums whitespace-nowrap">{formatIDR(t.totalAmount)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (t: any) => {
        const meta = STATUS_META[t.state] || STATUS_META.proses;
        return <StatusDot tone={meta.tone}>{meta.label}</StatusDot>;
      },
    },
  ];

  const depTypeLabel = (type: string) =>
    type === 'return_credit' ? 'Kredit retur' : type === 'payment_used' ? 'Dipakai' : type === 'refund' ? 'Refund' : type;

  const depColumns: Column<any>[] = [
    {
      key: 'ref',
      header: 'No. Transaksi',
      cell: (d: any) => (
        <span className="font-mono text-sm font-medium tabular-nums whitespace-nowrap" title={d.referenceId || d.id}>
          {d.referenceId ? String(d.referenceId).slice(0, 12) : '—'}
        </span>
      ),
    },
    {
      key: 'notes',
      header: 'Keterangan',
      cell: (d: any) => <span className="text-sm">{d.notes || depTypeLabel(d.type)}</span>,
    },
    {
      key: 'date',
      header: 'Tanggal',
      cell: (d: any) => <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatDate(d.createdAt)}</span>,
    },
    {
      key: 'amount',
      header: 'Nominal',
      cell: (d: any) => (
        <span className={`font-mono text-sm tabular-nums whitespace-nowrap ${d.amount > 0 ? 'text-green-700 dark:text-green-300' : 'text-red-600 dark:text-red-400'}`}>
          {d.amount > 0 ? '+' : '−'}{formatIDR(Math.abs(d.amount))}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'Saldo',
      cell: (d: any) => <span className="font-mono text-sm font-medium tabular-nums whitespace-nowrap">{formatIDR(d.runningBalance)}</span>,
    },
  ];

  const pager = (
    page: number,
    totalPages: number,
    total: number,
    shown: number,
    noun: string,
    setPage: (p: number) => void,
    limit: number,
    setLimit: (l: 10 | 20 | 50) => void,
  ) => (
    <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
      <RowsPerPageSelect
        value={limit as 10 | 20 | 50 | 100}
        options={[10, 20, 50]}
        onChange={(v) => {
          setLimit(v as 10 | 20 | 50);
          setPage(1);
        }}
      />
      <div className="text-sm text-gray-600 dark:text-gray-400">
        Menampilkan {shown} dari <span className="font-medium tabular-nums">{total}</span> {noun}
        <span className="ml-2 text-gray-500 dark:text-gray-500">(Halaman {page} dari {totalPages})</span>
      </div>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page <= 1}>
          Sebelumnya
        </Button>
        <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page >= totalPages}>
          Selanjutnya
        </Button>
      </div>
    </div>
  );

  return (
    <div className="w-full space-y-4">
      {/* Header card */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 px-5 py-4 flex items-center gap-4">
        <button
          onClick={() => navigate('/customers')}
          aria-label="Kembali ke daftar pelanggan"
          className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="w-10 h-10 rounded-lg bg-primary text-white flex items-center justify-center font-bold text-lg shrink-0">
          {c.name.charAt(0).toUpperCase()}
        </div>
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
            {c.greeting ? `${c.greeting}, ${c.name}` : c.name}
          </h1>
          <div className="flex items-center gap-2 mt-1">
            <span className="font-mono text-xs text-gray-500 dark:text-gray-400 tabular-nums">{c.customerCode}</span>
            <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-xs text-gray-600 dark:text-gray-400">
              {typeLabel}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-xs text-gray-600 dark:text-gray-400">
              {tierName}
            </span>
          </div>
        </div>
      </div>

      {/* Tab bar */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-x-auto">
        <div role="tablist" aria-label="Detail Pelanggan" className="flex items-center border-b border-gray-200 dark:border-gray-700">
          {(
            [
              { id: 'profil', label: 'Profil & Pengaturan', Icon: SlidersHorizontal },
              { id: 'riwayat', label: 'Riwayat Transaksi', Icon: Receipt },
              { id: 'deposit', label: 'Saldo Deposit', Icon: Wallet },
            ] as const
          ).map(({ id: tabId, label, Icon }) => (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={tab === tabId}
              onClick={() => setTab(tabId)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors border-b-2 -mb-px ${
                tab === tabId
                  ? 'border-primary text-primary-700 dark:text-primary-300'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Panel: Profil & Pengaturan */}
      {tab === 'profil' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 flex flex-col gap-8">
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className={sectionTitleCls}>Informasi Dasar</h2>
              <p className={sectionSubCls}>Identitas utama, kontak aktif, dan kategori pelanggan</p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Sapaan</span>
                <select value={formData.greeting} onChange={(e) => setFormData({ ...formData, greeting: e.target.value })} className={inputCls}>
                  <option value="">—</option>
                  <option value="mas">mas</option>
                  <option value="mbak">mbak</option>
                  <option value="bapak">bapak</option>
                  <option value="ibu">ibu</option>
                  <option value="toko">toko</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className={labelCls}>Nama <span className="text-red-500">*</span></span>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className={inputCls}
                  placeholder="Masukkan nama pelanggan"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Jenis Kelamin</span>
                <select value={formData.gender} onChange={(e) => setFormData({ ...formData, gender: e.target.value })} className={inputCls}>
                  <option value="">—</option>
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Jenis Pelanggan <span className="text-red-500">*</span></span>
                <select value={formData.customerType} onChange={(e) => setFormData({ ...formData, customerType: e.target.value })} className={inputCls}>
                  <option value="retail">Retail</option>
                  <option value="wholesale">Wholesale</option>
                  <option value="corporate">Corporate</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Tier</span>
                <select value={formData.tier} onChange={(e) => setFormData({ ...formData, tier: e.target.value })} className={inputCls}>
                  <option value="REGULAR">Regular</option>
                  <option value="SILVER">Silver</option>
                  <option value="GOLD">Gold</option>
                  <option value="PLATINUM">Platinum</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Telepon <span className="text-red-500">*</span></span>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                  placeholder="08xx-xxxx-xxxx"
                />
              </label>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className={labelCls}>Email</span>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className={inputCls}
                  placeholder="email@example.com"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Jenis Identitas</span>
                <select value={formData.idType} onChange={(e) => setFormData({ ...formData, idType: e.target.value })} className={inputCls}>
                  <option value="">Pilih Jenis Identitas</option>
                  <option value="KTP">KTP</option>
                  <option value="SIM">SIM</option>
                  <option value="PASSPORT">Passport</option>
                  <option value="KITAS">KITAS</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className={labelCls}>Nomor Identitas</span>
                <input
                  type="text"
                  value={formData.idNumber}
                  onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                  placeholder="Masukkan nomor identitas"
                />
              </label>
            </div>
          </section>

          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className={sectionTitleCls}>Alamat & Lokasi</h2>
              <p className={sectionSubCls}>Wilayah administratif dan alamat lengkap pelanggan</p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Provinsi</span>
                <input
                  type="text"
                  value={formData.province}
                  onChange={(e) => setFormData({ ...formData, province: e.target.value })}
                  className={inputCls}
                  placeholder="Provinsi"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Kabupaten/Kota</span>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  className={inputCls}
                  placeholder="Kabupaten / Kota"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Kecamatan <span className="text-red-500">*</span></span>
                <KecamatanSearch
                  value={formData.subdistrict}
                  onChange={(v) => setFormData({ ...formData, subdistrict: v })}
                  scope="jatim"
                  placeholder="Ketik kecamatan..."
                  required
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Kode Pos</span>
                <input
                  type="text"
                  value={formData.postalCode}
                  onChange={(e) => setFormData({ ...formData, postalCode: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                  placeholder="Masukkan kode pos"
                />
              </label>
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className={labelCls}>Alamat</span>
                <textarea
                  rows={2}
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className={inputCls}
                  placeholder="Masukkan alamat lengkap"
                />
              </label>
            </div>
          </section>

          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className={sectionTitleCls}>Kredit & Plafon</h2>
              <p className={sectionSubCls}>Batas nilai kredit, batas jumlah nota, dan termin pembayaran</p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Plafon Nilai (Credit Limit)</span>
                <input
                  type="number"
                  min={0}
                  value={formData.creditLimit}
                  onChange={(e) => setFormData({ ...formData, creditLimit: parseFloat(e.target.value) || 0 })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Plafon Jumlah Nota</span>
                <input
                  type="number"
                  min={0}
                  value={formData.creditLimitNoteCount}
                  onChange={(e) => setFormData({ ...formData, creditLimitNoteCount: parseInt(e.target.value) || 0 })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Payment Term (Hari)</span>
                <input
                  type="number"
                  min={0}
                  value={formData.paymentTermDays}
                  onChange={(e) => setFormData({ ...formData, paymentTermDays: parseInt(e.target.value) || 0 })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </label>
            </div>
          </section>

          <footer className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={resetForm}
              className="h-10 px-4 rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-800 text-sm font-medium transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="h-10 px-4 rounded-lg bg-primary text-white hover:bg-primary/90 text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              {saveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Simpan Perubahan
            </button>
          </footer>
        </div>
      )}

      {/* Panel: Riwayat Transaksi */}
      {tab === 'riwayat' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="px-4 py-4 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={sectionTitleCls}>Riwayat Transaksi</h2>
              <p className={sectionSubCls}>Daftar nota penjualan POS dan order servis pelanggan</p>
            </div>
            <div className="inline-flex items-center gap-1" role="tablist" aria-label="Filter jenis transaksi">
              {(
                [
                  { v: '', label: 'Semua' },
                  { v: 'sales', label: 'Penjualan' },
                  { v: 'service', label: 'Service' },
                ] as const
              ).map((o) => (
                <button
                  key={o.label}
                  type="button"
                  onClick={() => {
                    setRwType(o.v);
                    setRwPage(1);
                  }}
                  className={pillCls(rwType === o.v)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
            <FilterToolbar
              searchValue={rwSearch}
              onSearchChange={setRwSearch}
              searchPlaceholder="Cari no. transaksi..."
              fields={[
                {
                  key: 'status',
                  label: 'Status',
                  type: 'select',
                  options: [
                    { value: 'lunas', label: 'Lunas' },
                    { value: 'selesai', label: 'Selesai' },
                    { value: 'proses', label: 'Proses' },
                  ],
                },
                { key: 'date', label: 'Tanggal', type: 'date-range' },
              ]}
              values={{ status: rwStatus, dateFrom: rwDateFrom, dateTo: rwDateTo }}
              onFieldChange={(key, v) => {
                if (key === 'status') setRwStatus(v);
                if (key === 'dateFrom') setRwDateFrom(v);
                if (key === 'dateTo') setRwDateTo(v);
                setRwPage(1);
              }}
              onReset={() => {
                setRwStatus('');
                setRwDateFrom('');
                setRwDateTo('');
                setRwPage(1);
              }}
            />
          </div>
          <DataTable
            columns={txColumns}
            data={txRows}
            keyExtractor={(t: any) => `${t.type}-${t.id}`}
            isLoading={txLoading}
            emptyMessage="Belum ada transaksi"
            emptyIcon={<ShoppingCart className="w-10 h-10 opacity-30" />}
          />
          {pager(txMeta.page, Math.max(1, txMeta.totalPages), txMeta.total, txRows.length, 'transaksi', setRwPage, rwLimit, setRwLimit)}
        </div>
      )}

      {/* Panel: Saldo Deposit */}
      {tab === 'deposit' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="px-4 py-4 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={sectionTitleCls}>Saldo Deposit</h2>
              <p className={sectionSubCls}>
                Saldo tersedia: <span className="font-mono font-semibold text-gray-900 dark:text-gray-100 tabular-nums">{formatIDR(depositBalance)}</span>
              </p>
            </div>
            <div className="inline-flex items-center gap-1" role="tablist" aria-label="Filter riwayat deposit">
              {(
                [
                  { v: '', label: 'Semua' },
                  { v: 'in', label: 'Masuk' },
                  { v: 'out', label: 'Keluar' },
                ] as const
              ).map((o) => (
                <button
                  key={o.label}
                  type="button"
                  onClick={() => {
                    setDepDir(o.v);
                    setDepPage(1);
                  }}
                  className={pillCls(depDir === o.v)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
            <FilterToolbar
              searchValue={depSearch}
              onSearchChange={setDepSearch}
              searchPlaceholder="Cari no. transaksi, keterangan..."
              fields={[{ key: 'date', label: 'Tanggal', type: 'date-range' }]}
              values={{ dateFrom: depDateFrom, dateTo: depDateTo }}
              onFieldChange={(key, v) => {
                if (key === 'dateFrom') setDepDateFrom(v);
                if (key === 'dateTo') setDepDateTo(v);
                setDepPage(1);
              }}
              onReset={() => {
                setDepDateFrom('');
                setDepDateTo('');
                setDepPage(1);
              }}
            />
          </div>
          <DataTable
            columns={depColumns}
            data={depRows}
            keyExtractor={(d: any) => d.id}
            isLoading={depLoading}
            emptyMessage="Belum ada riwayat deposit"
            emptyIcon={<Wrench className="w-10 h-10 opacity-30" />}
          />
          {pager(depMeta.page, Math.max(1, depMeta.totalPages), depMeta.total, depRows.length, 'entri', setDepPage, depLimit, setDepLimit)}
        </div>
      )}
    </div>
  );
}
