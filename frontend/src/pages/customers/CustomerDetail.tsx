import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ClipboardList,
  Edit,
  Loader2,
  Receipt,
  Save,
  SlidersHorizontal,
  Wallet,
  ShoppingCart,
  Wrench,
} from 'lucide-react';
import { customersService, type CustomerVisitItem } from '../../services/customers.service';
import { salesService } from '../../services/sales.service';
import WilayahCascade from '@/components/WilayahCascade';
import GreetingSelect, { formatSapaan } from '@/components/GreetingSelect';
import {
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  StatusDot,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import { paymentTermsService } from '../../services/payment-terms.service';
import { toast } from 'sonner';

type DetailTab = 'profil' | 'riwayat' | 'kunjungan' | 'deposit';

// Shared-form label pattern (ProductForm & friends).
const labelCls = 'block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5';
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

function Field({ label, value, mono }: { label: string; value?: string | number | null; mono?: boolean }) {
  return (
    <div>
      <dt className={labelCls}>{label}</dt>
      <dd className={`text-sm text-gray-900 dark:text-gray-100 ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value ?? '—'}
      </dd>
    </div>
  );
}

const genderLabel = (g?: string | null) =>
  g === 'L' ? 'Laki-laki' : g === 'P' ? 'Perempuan' : '—';

const getPageNumbers = (current: number, totalPages: number): (number | '...')[] => {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, current - 1, current, current + 1, totalPages]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result: (number | '...')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) result.push('...');
    result.push(p);
    prev = p;
  }
  return result;
};

export default function CustomerDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState<DetailTab>('profil');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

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

  // IGDERP-387: termin master options for the edit form.
  const { data: paymentTermsResp } = useQuery({
    queryKey: ['payment-terms', 'customer-detail'],
    queryFn: () => paymentTermsService.getAll({ limit: 100, status: 'active' }),
  });
  const termOptions: any[] = (paymentTermsResp as any)?.data || [];

  // ── Profil edit state (only used in edit mode; read-only otherwise) ──
  const [formData, setFormData] = useState({
    greeting: '',
    name: '',
    gender: '',
    tier: 'USER',
    phone: '',
    email: '',
    idType: '',
    idNumber: '',
    province: '',
    city: '',
    subdistrict: '',
    postalCode: '',
    address: '',
    creditLimit: null as number | null,
    creditLimitNoteCount: null as number | null,
    paymentTermDays: 0,
    paymentTermId: '',
  });

  useEffect(() => {
    if (!customer) return;
    const c: any = customer;
    setEditing(false);
    setFormData({
      greeting: c.greeting || '',
      name: c.name || '',
      gender: c.gender || '',
      tier:
        typeof c.tier === 'object' && c.tier !== null
          ? c.tier.code
          : c.tier || 'USER',
      phone: c.phone || '',
      email: c.email || '',
      idType: c.idType || '',
      idNumber: c.idNumber || '',
      province: c.province || '',
      city: c.city || '',
      subdistrict: c.subdistrict || '',
      postalCode: c.postalCode || '',
      address: c.address || '',
      creditLimit: toNullableNumber(c.creditLimit),
      creditLimitNoteCount: toNullableNumber(c.creditLimitNoteCount),
      paymentTermDays: c.paymentTermDays || 0,
      paymentTermId: c.paymentTermId || '',
    });
  }, [customer]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!formData.name.trim()) throw new Error('Nama wajib diisi');
      if (!formData.phone.trim()) throw new Error('Telepon wajib diisi');
      if (!formData.subdistrict.trim()) throw new Error('Kecamatan wajib diisi');
      const payload: any = {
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
        creditLimit: formData.creditLimit ?? undefined,
        creditLimitNoteCount: formData.creditLimitNoteCount ?? undefined,
        paymentTermDays: formData.paymentTermDays || 0,
        paymentTermId: formData.paymentTermId || '',
      };
      if (formData.tier) payload.tierCode = formData.tier;
      return customersService.update(id!, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
      toast.success('Perubahan pelanggan berhasil disimpan');
      setEditing(false);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || err?.message || 'Gagal menyimpan perubahan');
    },
  });

  const cancelEdit = () => {
    setEditing(false);
    queryClient.invalidateQueries({ queryKey: ['customer', id] });
  };

  // ── Riwayat Transaksi state ──
  const [rwPage, setRwPage] = useState(1);
  const [rwLimit, setRwLimit] = useState<10 | 20 | 50 | 100>(10);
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
  const [depLimit, setDepLimit] = useState<10 | 20 | 50 | 100>(10);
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

  // ── Kunjungan state ──
  const [vkPage, setVkPage] = useState(1);
  const [vkLimit, setVkLimit] = useState<10 | 20 | 50 | 100>(20);
  const [vkSearch, setVkSearch] = useState('');
  const [vkDateFrom, setVkDateFrom] = useState('');
  const [vkDateTo, setVkDateTo] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setVkPage(1), 400);
    return () => clearTimeout(t);
  }, [vkSearch]);

  const { data: visitHistory, isLoading: visitLoading } = useQuery({
    queryKey: ['customer-visits', id, vkPage, vkLimit, vkSearch, vkDateFrom, vkDateTo],
    queryFn: () =>
      customersService.getVisits(id!, {
        page: vkPage,
        limit: vkLimit,
        search: vkSearch || undefined,
        dateFrom: vkDateFrom || undefined,
        dateTo: vkDateTo || undefined,
      }),
    enabled: !!id && tab === 'kunjungan',
  });
  const visitRows = visitHistory?.data || [];
  const visitMeta = visitHistory?.meta || { page: 1, limit: vkLimit, total: 0, totalPages: 1 };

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

  const pillCls = (active: boolean) =>
    `px-3 py-1 rounded-md text-xs font-medium border transition-colors ${
      active
        ? 'bg-primary/10 border-primary/40 text-primary-700 dark:text-primary-300'
        : 'border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
    }`;

  const txColumns: Column<any>[] = [
    {
      key: 'ref',
      stickyLeft: true,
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
      stickyLeft: true,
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

  const visitColumns: Column<CustomerVisitItem>[] = [
    {
      key: 'date',
      stickyLeft: true,
      header: 'Tanggal',
      cell: (v: CustomerVisitItem) => (
        <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">
          {new Date(v.createdAt).toLocaleString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })} WIB
        </span>
      ),
    },
    {
      key: 'branch',
      header: 'Outlet',
      cell: (v: CustomerVisitItem) => (
        <span className="text-sm text-gray-900 dark:text-gray-100">
          {v.branch ? `${v.branch.name} (${v.branch.code})` : '—'}
        </span>
      ),
    },
    {
      key: 'queueNumber',
      header: 'No. Antrian',
      cell: (v: CustomerVisitItem) => (
        <span className="font-mono text-sm tabular-nums whitespace-nowrap">{v.queueNumber || '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (v: CustomerVisitItem) => (
        <StatusDot tone={v.hasVisitedBefore ? 'ok' : 'info'}>
          {v.hasVisitedBefore ? 'Sudah Pernah' : 'Kunjungan Baru'}
        </StatusDot>
      ),
    },
    {
      key: 'device',
      header: 'Perangkat',
      cell: (v: CustomerVisitItem) => (
        <span className="text-sm">
          <span className="font-bold text-gray-900 dark:text-gray-100">{v.deviceBrand}</span>{' '}
          <span className="text-gray-500 dark:text-gray-400">{v.deviceModel}</span>
        </span>
      ),
    },
    {
      key: 'complaint',
      header: 'Keluhan',
      cell: (v: CustomerVisitItem) => (
        <span className="text-sm text-gray-900 dark:text-gray-100 max-w-xs whitespace-normal break-words">
          {v.deviceComplaint || '—'}
        </span>
      ),
    },
    {
      key: 'infoSource',
      header: 'Sumber Info',
      cell: (v: CustomerVisitItem) => (
        <span className="text-sm text-gray-900 dark:text-gray-100">{v.infoSource || '—'}</span>
      ),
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
    setLimit: (l: 10 | 20 | 50 | 100) => void,
  ) => (
    <div className="px-4 sm:px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <RowsPerPageSelect
        value={limit as 10 | 20 | 50 | 100}
        options={[10, 20, 50, 100]}
        onChange={(v) => {
          setLimit(v as 10 | 20 | 50 | 100);
          setPage(1);
        }}
      />
      <div className="text-center text-sm text-gray-600 dark:text-gray-400 sm:text-left">
        Menampilkan {shown} dari <span className="font-medium tabular-nums">{total}</span> {noun}
        <span className="ml-2 text-gray-500 dark:text-gray-500">(Halaman {page} dari {totalPages})</span>
      </div>
      <div className="flex items-center justify-between gap-1 sm:justify-end">
        <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page <= 1}>
          Sebelumnya
        </Button>
        <span className="hidden items-center gap-1 sm:flex">
          {getPageNumbers(page, totalPages).map((n, i) =>
            n === '...' ? (
              <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                …
              </span>
            ) : (
              <Button
                key={n}
                variant={n === page ? 'default' : 'outline'}
                size="sm"
                className={n === page ? 'bg-primary text-white' : ''}
                onClick={() => setPage(n)}
              >
                {n}
              </Button>
            ),
          )}
        </span>
        <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page >= totalPages}>
          Selanjutnya
        </Button>
      </div>
    </div>
  );

  return (
    <div className="w-full space-y-4">
      {/* Header card */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 px-5 py-4 flex flex-col gap-3">
        <div className="flex items-center gap-4">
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
            {formatSapaan(c.greeting) ? `${formatSapaan(c.greeting)}, ${c.name}` : c.name}
          </h1>
          <div className="flex items-center gap-2 mt-1">
            <span className="font-mono text-xs text-gray-500 dark:text-gray-400 tabular-nums">{c.customerCode}</span>
            <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-xs text-gray-600 dark:text-gray-400">
              {tierName}
            </span>
          </div>
        </div>
        {!editing && (
          <div className="ml-auto shrink-0">
            <Button
              onClick={() => {
                setTab('profil');
                setEditing(true);
              }}
            >
              <Edit className="w-4 h-4" />
              Edit
            </Button>
          </div>
        )}
        </div>
        {c.tierProgress?.hasThresholds && (
          <div className="max-w-md">
            {c.tierProgress.nextTier ? (
              <>
                <div className="text-xs flex items-center justify-between gap-3">
                  <span className="font-mono tabular-nums text-gray-700 dark:text-gray-300">
                    {formatIDR(c.tierProgress.currentSpend)} / {formatIDR(c.tierProgress.nextTier.minPurchaseAmount)}
                  </span>
                  <span className="font-medium text-gray-600 dark:text-gray-400">
                    → {c.tierProgress.nextTier.name}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{
                      width: `${Number.isFinite(Number(c.tierProgress.progressPercent)) ? Math.min(100, Math.max(0, Number(c.tierProgress.progressPercent))) : 0}%`,
                    }}
                  />
                </div>
              </>
            ) : c.tierProgress.isMaxTier ? (
              <>
                <div className="text-xs flex items-center justify-between gap-3">
                  <span className="font-mono tabular-nums text-gray-700 dark:text-gray-300">
                    {formatIDR(c.tierProgress.currentSpend)}
                  </span>
                  <span className="font-medium text-gray-600 dark:text-gray-400">Max Tier</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                  <div className="h-full w-full rounded-full bg-primary transition-all" />
                </div>
              </>
            ) : null}
          </div>
        )}
      </div>

      {/* Tab bar */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-x-auto">
        <div role="tablist" aria-label="Detail Pelanggan" className="flex items-center border-b border-gray-200 dark:border-gray-700">
          {(
            [
              { id: 'profil', label: 'Profil & Pengaturan', Icon: SlidersHorizontal },
              { id: 'riwayat', label: 'Riwayat Transaksi', Icon: Receipt },
              { id: 'kunjungan', label: 'Kunjungan', Icon: ClipboardList },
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
          {editing ? (
            <>
              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Informasi Dasar</h2>
                  <p className={sectionSubCls}>Identitas utama, kontak aktif, dan kategori pelanggan</p>
                </header>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <div>
                    <Label className={labelCls}>Sapaan</Label>
                    <GreetingSelect
                      value={formData.greeting}
                      onChange={(v) => setFormData({ ...formData, greeting: v })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className={labelCls}>Nama <span className="text-red-500">*</span></Label>
                    <Input
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Masukkan nama pelanggan"
                    />
                  </div>
                  <div>
                    <Label className={labelCls}>Jenis Kelamin</Label>
                    <FormSelect value={formData.gender} onChange={(e) => setFormData({ ...formData, gender: e.target.value })}>
                      <option value="">—</option>
                      <option value="L">Laki-laki</option>
                      <option value="P">Perempuan</option>
                    </FormSelect>
                  </div>
                  <div>
                    <Label className={labelCls}>Tier</Label>
                    <FormSelect value={formData.tier} onChange={(e) => setFormData({ ...formData, tier: e.target.value })}>
                      <option value="USER">User</option>
                      <option value="SILVER">Silver</option>
                      <option value="GOLD">Gold</option>
                      <option value="PLATINUM">Platinum</option>
                    </FormSelect>
                  </div>
                  <div>
                    <Label className={labelCls}>Telepon <span className="text-red-500">*</span></Label>
                    <Input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className="font-mono tabular-nums"
                      placeholder="08xx-xxxx-xxxx"
                      data-caps="off"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className={labelCls}>Email</Label>
                    <Input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="email@example.com"
                      data-caps="off"
                    />
                  </div>
                  <div>
                    <Label className={labelCls}>Jenis Identitas</Label>
                    <FormSelect value={formData.idType} onChange={(e) => setFormData({ ...formData, idType: e.target.value })}>
                      <option value="">Pilih Jenis Identitas</option>
                      <option value="KTP">KTP</option>
                      <option value="SIM">SIM</option>
                      <option value="PASSPORT">Passport</option>
                      <option value="KITAS">KITAS</option>
                    </FormSelect>
                  </div>
                  <div className="sm:col-span-2">
                    <Label className={labelCls}>Nomor Identitas</Label>
                    <Input
                      type="text"
                      value={formData.idNumber}
                      onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                      className="font-mono tabular-nums"
                      placeholder="Masukkan nomor identitas"
                      data-caps="off"
                    />
                  </div>
                </div>
              </section>

              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Alamat & Lokasi</h2>
                  <p className={sectionSubCls}>Wilayah administratif dan alamat lengkap pelanggan</p>
                </header>
                <WilayahCascade
                  value={{ province: formData.province, city: formData.city, subdistrict: formData.subdistrict }}
                  onChange={(next) => setFormData({ ...formData, ...next })}
                  required
                  postalCode={formData.postalCode}
                  onPostalCodeChange={(v) => setFormData({ ...formData, postalCode: v })}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="sm:col-span-2">
                    <Label className={labelCls}>Alamat</Label>
                    <Textarea
                      rows={2}
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder="Masukkan alamat lengkap"
                    />
                  </div>
                </div>
              </section>

              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Kredit & Plafon</h2>
                  <p className={sectionSubCls}>Batas nilai kredit, batas jumlah nota, dan termin pembayaran</p>
                </header>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <div>
                    <Label className={labelCls}>Plafon Nilai (Credit Limit)</Label>
                    <CurrencyInput
                      value={formData.creditLimit}
                      onValueChange={(v) => setFormData({ ...formData, creditLimit: v })}
                      placeholder="0"
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <Label className={labelCls}>Plafon Jumlah Nota</Label>
                    <NumberInput
                      value={formData.creditLimitNoteCount}
                      onValueChange={(v) => setFormData({ ...formData, creditLimitNoteCount: v })}
                      integer={true}
                      placeholder="0"
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <Label className={labelCls}>Termin Pembayaran</Label>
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
                </div>
              </section>

              <footer className="flex items-center justify-end gap-4 pt-6 border-t border-gray-200 dark:border-gray-700">
                <Button type="button" variant="outline" onClick={cancelEdit}>
                  Batal
                </Button>
                <Button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Simpan Perubahan
                </Button>
              </footer>
            </>
          ) : (
            <>
              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Informasi Dasar</h2>
                  <p className={sectionSubCls}>Identitas utama, kontak aktif, dan kategori pelanggan</p>
                </header>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <Field label="Sapaan" value={formatSapaan(c.greeting) || '—'} />
                  <div className="sm:col-span-2">
                    <Field label="Nama" value={c.name} />
                  </div>
                  <Field label="Jenis Kelamin" value={genderLabel(c.gender)} />
                  <Field label="Tier" value={tierName} />
                  <Field label="Telepon" value={c.phone} mono />
                  <div className="sm:col-span-2">
                    <Field label="Email" value={c.email} />
                  </div>
                  <Field label="Nama Panggilan" value={c.nickname} />
                  <Field label="No. HP Alternatif" value={c.alternatePhone} mono />
                  <Field label="Tanggal Lahir" value={c.dateOfBirth ? formatDate(c.dateOfBirth) : '—'} />
                  <Field label="Agama" value={c.religion} />
                  <Field label="Jenis Identitas" value={c.idType} />
                  <div className="sm:col-span-2">
                    <Field label="Nomor Identitas" value={c.idNumber} mono />
                  </div>
                </dl>
              </section>

              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Informasi Tambahan & Media Sosial</h2>
                  <p className={sectionSubCls}>Profesi, sumber informasi, dan akun media sosial pelanggan</p>
                </header>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <Field label="Profesi" value={c.occupation} />
                  <Field label="Sumber Informasi" value={c.infoSource} />
                  <Field label="Instagram" value={c.instagram} />
                  <Field label="TikTok" value={c.tiktok} />
                  <Field label="Facebook" value={c.facebook} />
                  <Field label="YouTube" value={c.youtube} />
                  <Field label="Threads" value={c.threads} />
                </dl>
              </section>

              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Alamat & Lokasi</h2>
                  <p className={sectionSubCls}>Wilayah administratif dan alamat lengkap pelanggan</p>
                </header>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <Field label="Provinsi" value={c.province} />
                  <Field label="Kabupaten/Kota" value={c.city} />
                  <Field label="Kecamatan" value={c.subdistrict} />
                  <Field label="Kode Pos" value={c.postalCode} mono />
                  <div className="sm:col-span-2">
                    <Field label="Alamat" value={c.address} />
                  </div>
                </dl>
              </section>

              <section className="flex flex-col gap-4">
                <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
                  <h2 className={sectionTitleCls}>Kredit & Plafon</h2>
                  <p className={sectionSubCls}>Batas nilai kredit, batas jumlah nota, dan termin pembayaran</p>
                </header>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <Field label="Plafon Nilai (Credit Limit)" value={formatIDR(c.creditLimit)} mono />
                  <Field label="Plafon Jumlah Nota" value={c.creditLimitNoteCount ?? '—'} mono />
                  <Field label="Termin Pembayaran" value={c.paymentTerm?.name ?? (c.paymentTermDays ?? '—')} />
                </dl>
              </section>
            </>
          )}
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
            scrollHeightClass="max-h-[68vh]"
          />
          {pager(txMeta.page, Math.max(1, txMeta.totalPages), txMeta.total, txRows.length, 'transaksi', setRwPage, rwLimit, setRwLimit)}
        </div>
      )}

      {/* Panel: Kunjungan */}
      {tab === 'kunjungan' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="px-4 py-4 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={sectionTitleCls}>Riwayat Kunjungan</h2>
              <p className={sectionSubCls}>Log kunjungan pelanggan dari formulir data pelanggan outlet</p>
            </div>
          </div>
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
            <FilterToolbar
              searchValue={vkSearch}
              onSearchChange={setVkSearch}
              searchPlaceholder="Cari antrian, merek/tipe HP, keluhan, outlet..."
              fields={[{ key: 'date', label: 'Tanggal', type: 'date-range' }]}
              values={{ dateFrom: vkDateFrom, dateTo: vkDateTo }}
              onFieldChange={(key, v) => {
                if (key === 'dateFrom') setVkDateFrom(v);
                if (key === 'dateTo') setVkDateTo(v);
                setVkPage(1);
              }}
              onReset={() => {
                setVkDateFrom('');
                setVkDateTo('');
                setVkPage(1);
              }}
            />
          </div>
          <DataTable
            columns={visitColumns}
            data={visitRows}
            keyExtractor={(v: CustomerVisitItem) => v.id}
            isLoading={visitLoading}
            emptyMessage="Belum ada riwayat kunjungan"
            emptyIcon={<ClipboardList className="w-10 h-10 opacity-30" />}
            scrollHeightClass="max-h-[68vh]"
          />
          {pager(visitMeta.page, Math.max(1, visitMeta.totalPages), visitMeta.total, visitRows.length, 'kunjungan', setVkPage, vkLimit, setVkLimit)}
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
            scrollHeightClass="max-h-[68vh]"
          />
          {pager(depMeta.page, Math.max(1, depMeta.totalPages), depMeta.total, depRows.length, 'entri', setDepPage, depLimit, setDepLimit)}
        </div>
      )}
    </div>
  );
}
