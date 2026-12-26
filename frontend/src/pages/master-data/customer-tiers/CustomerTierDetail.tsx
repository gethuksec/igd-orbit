import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Edit, Loader2, Medal, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NumberInput } from '@/components/ui/number-input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Switch } from '@/components/ui/switch';
import { StatusDot } from '@/components/shared';
import { customerTiersService } from '@/services/customer-tiers.service';
import type { CustomerTier, UpdateCustomerTierPayload } from '@/services/customer-tiers.service';
import { formatCurrency } from '@/utils/format';
import { toNullableNumber } from '@/utils/numberInput';

interface TierFormValues {
  code: string;
  name: string;
  description: string;
  level: number | null;
  creditLimit: number | null;
  minPurchaseAmount: number | null;
  isActive: boolean;
}

const emptyForm = (): TierFormValues => ({
  code: '',
  name: '',
  description: '',
  level: null,
  creditLimit: 0,
  minPurchaseAmount: null,
  isActive: true,
});

const formFromTier = (tier: CustomerTier): TierFormValues => ({
  code: tier.code ?? '',
  name: tier.name ?? '',
  description: tier.description ?? '',
  level: toNullableNumber(tier.level),
  creditLimit: toNullableNumber(tier.creditLimit) ?? 0,
  minPurchaseAmount: toNullableNumber(tier.minPurchaseAmount),
  isActive: Boolean(tier.isActive),
});

const validateForm = (form: TierFormValues): string | null => {
  if (!form.code.trim()) return 'Kode tier wajib diisi';
  if (!form.name.trim()) return 'Nama tier wajib diisi';
  if (form.level === null || form.level < 0) {
    return 'Level wajib diisi dan minimal 0';
  }
  if (form.creditLimit === null || form.creditLimit < 0) {
    return 'Limit kredit wajib diisi dan minimal 0';
  }
  if (form.minPurchaseAmount !== null && form.minPurchaseAmount < 0) {
    return 'Min. pembelian minimal 0';
  }
  return null;
};

function getErrorMessage(error: any, fallback: string): string {
  const raw = error?.response?.data?.message || error?.message;
  if (Array.isArray(raw)) {
    const joined = raw.filter(Boolean).join(', ');
    return joined || fallback;
  }
  if (typeof raw === 'string' && raw.trim()) return raw;
  return fallback;
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">{title}</h2>
        {subtitle && <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

function ViewField({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  const empty = value === null || value === undefined || value === '';
  return (
    <div>
      <dt className={labelCls}>{label}</dt>
      <dd
        className={`text-sm text-gray-900 dark:text-gray-100 ${
          mono ? 'font-mono tabular-nums' : ''
        }`}
      >
        {empty ? '—' : value}
      </dd>
    </div>
  );
}

const labelCls = 'block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5';
const fieldCls = 'flex flex-col';

export default function CustomerTierDetail({ mode = 'view' }: { mode?: 'view' | 'edit' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<TierFormValues>(emptyForm);
  const [wasActive, setWasActive] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [formReady, setFormReady] = useState(false);
  const initializedKeyRef = useRef<string | null>(null);

  const {
    data: detail,
    isLoading,
    isFetching,
    isError,
    error: queryError,
  } = useQuery({
    queryKey: ['customer-tier', id],
    queryFn: () => customerTiersService.getById(id!),
    enabled: !!id,
    staleTime: 0,
    gcTime: 0,
  });

  useEffect(() => {
    if (!id) {
      initializedKeyRef.current = null;
      setForm(emptyForm());
      setWasActive(false);
      setSaveError(null);
      setFormReady(false);
      return;
    }
    const sessionKey = detail ? `${id}:${detail.id}` : null;
    if (formReady && sessionKey && initializedKeyRef.current === sessionKey) return;
    if (!detail || isFetching) return;
    initializedKeyRef.current = sessionKey;
    setForm(formFromTier(detail));
    setWasActive(Boolean(detail.isActive));
    setSaveError(null);
    setFormReady(true);
  }, [id, detail, isFetching, formReady]);

  const setField = (patch: Partial<TierFormValues>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setSaveError(null);
  };

  const mutation = useMutation({
    mutationFn: ({ id: tierId, payload }: { id: string; payload: UpdateCustomerTierPayload }) =>
      customerTiersService.update(tierId, payload),
    onSuccess: (_updated, variables) => {
      const updatedId = variables.id;
      queryClient.invalidateQueries({ queryKey: ['customer-tiers'] });
      queryClient.invalidateQueries({ queryKey: ['customer-tier', updatedId] });
      queryClient.invalidateQueries({ queryKey: ['customer-tiers-active'] });
      queryClient.invalidateQueries({ queryKey: ['sales-report-filter-customer-tiers'] });
      if (wasActive && !variables.payload.isActive) {
        queryClient.invalidateQueries({ queryKey: ['products'] });
        queryClient.invalidateQueries({ queryKey: ['product'] });
      }
      toast.success('Tier berhasil diupdate');
      initializedKeyRef.current = null;
      setForm(emptyForm());
      setWasActive(false);
      setSaveError(null);
      setFormReady(false);
      navigate(`/customer-tiers/${updatedId}`);
    },
    onError: (err: any) => {
      setSaveError(getErrorMessage(err, 'Gagal mengupdate tier'));
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaveError(null);
    if (!id) return;

    const validationError = validateForm(form);
    if (validationError) {
      setSaveError(validationError);
      return;
    }

    const payload: UpdateCustomerTierPayload = {
      code: form.code.trim(),
      name: form.name.trim(),
      description: form.description.trim() || null,
      level: Number(form.level),
      creditLimit: Number(form.creditLimit),
      minPurchaseAmount:
        form.minPurchaseAmount !== null && form.minPurchaseAmount > 0
          ? Number(form.minPurchaseAmount)
          : null,
      isActive: form.isActive,
    };

    mutation.mutate({ id, payload });
  };

  const handleCancel = () => {
    if (mutation.isPending || !id) return;
    setForm(detail ? formFromTier(detail) : emptyForm());
    setWasActive(detail ? Boolean(detail.isActive) : false);
    setSaveError(null);
    navigate(`/customer-tiers/${id}`);
  };

  const isEdit = mode === 'edit';
  const sessionKey = detail && id ? `${id}:${detail.id}` : null;
  const hydrated = formReady && !!sessionKey && initializedKeyRef.current === sessionKey;
  const notFound = !!id && !isLoading && !isFetching && !detail && !isError;
  const showLoading = !!id && !notFound && !isError && (isLoading || !hydrated);
  const errorMessage = isError
    ? getErrorMessage(queryError, 'Gagal memuat detail tier')
    : 'Detail tier tidak ditemukan';

  if (showLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2
          className="w-8 h-8 animate-spin text-primary-600 dark:text-primary-400"
          aria-label="Memuat detail tier"
        />
      </div>
    );
  }

  if (!id || isError || !detail) {
    return (
      <div className="w-full flex flex-col items-center justify-center min-h-[400px] gap-4">
        <p
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-200"
        >
          {errorMessage}
        </p>
        <Button type="button" variant="outline" onClick={() => navigate('/customer-tiers')}>
          <ArrowLeft className="h-4 w-4" />
          Kembali
        </Button>
      </div>
    );
  }

  const minPurchase = toNullableNumber(detail.minPurchaseAmount);
  const creditLimit = toNullableNumber(detail.creditLimit) ?? 0;

  return (
    <div className="w-full flex flex-col gap-3">
      {/* Header card */}
      <section className="rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 sm:px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/customer-tiers')}
            aria-label="Kembali ke daftar tier pelanggan"
            className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-10 h-10 rounded-lg bg-primary-600 text-white flex items-center justify-center shrink-0">
            <Medal className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100 truncate">
              {detail.name}
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="font-mono text-xs text-gray-500 dark:text-gray-400">
                {detail.code}
              </span>
              {isEdit ? (
                <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300">
                  Mode Edit
                </span>
              ) : (
                <StatusDot tone={detail.isActive ? 'ok' : 'off'}>
                  {detail.isActive ? 'Aktif' : 'Tidak Aktif'}
                </StatusDot>
              )}
            </div>
          </div>
        </div>
        {!isEdit && (
          <Link
            to={`/customer-tiers/${id}/edit`}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium shrink-0 self-end sm:self-auto"
          >
            <Edit className="w-4 h-4" />
            Edit
          </Link>
        )}
      </section>

      {isEdit ? (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 flex flex-col gap-8"
          noValidate
        >
          <Section
            title="Informasi Tier"
            subtitle="Identitas, deskripsi, dan status tier pelanggan"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className={fieldCls}>
                <label htmlFor="customer-tier-code" className={labelCls}>
                  Kode
                </label>
                <Input
                  id="customer-tier-code"
                  type="text"
                  data-caps="off"
                  aria-required="true"
                  value={form.code}
                  onChange={(e) => setField({ code: e.target.value })}
                  placeholder="Contoh: SILVER"
                  className="font-mono tabular-nums"
                />
              </div>
              <div className={`${fieldCls} sm:col-span-2`}>
                <label htmlFor="customer-tier-name" className={labelCls}>
                  Nama Tier
                </label>
                <Input
                  id="customer-tier-name"
                  type="text"
                  aria-required="true"
                  value={form.name}
                  onChange={(e) => setField({ name: e.target.value })}
                  placeholder="Contoh: Silver"
                />
              </div>
              <div className={`${fieldCls} sm:col-span-2`}>
                <label htmlFor="customer-tier-description" className={labelCls}>
                  Deskripsi
                </label>
                <Textarea
                  id="customer-tier-description"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setField({ description: e.target.value })}
                  placeholder="Deskripsi tier (opsional)"
                />
              </div>
              <div className={fieldCls}>
                <span className={labelCls}>Status</span>
                <div className="flex h-10 items-center">
                  <Switch
                    checked={form.isActive}
                    onCheckedChange={(checked) => setField({ isActive: checked })}
                    aria-label="Status"
                    role="switch"
                    disabled={mutation.isPending}
                    className={mutation.isPending ? 'opacity-50' : ''}
                  />
                </div>
              </div>
            </div>
            {wasActive && !form.isActive && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>
                  Menonaktifkan tier ini akan menghapus harga tier dari semua produk. Harga tersebut
                  tidak akan dipulihkan atau dikembalikan jika tier diaktifkan kembali.
                </p>
              </div>
            )}
          </Section>

          <Section
            title="Level & Limit"
            subtitle="Level tier serta ketentuan minimum pembelian dan limit kredit"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className={fieldCls}>
                <label htmlFor="customer-tier-level" className={labelCls}>
                  Level
                </label>
                <NumberInput
                  id="customer-tier-level"
                  integer={true}
                  min={0}
                  aria-required="true"
                  value={form.level}
                  onValueChange={(value) => setField({ level: value })}
                  placeholder="0"
                  className="font-mono tabular-nums"
                />
              </div>
              <div className={fieldCls}>
                <label htmlFor="customer-tier-min-purchase" className={labelCls}>
                  Min. Pembelian
                </label>
                <CurrencyInput
                  id="customer-tier-min-purchase"
                  min={0}
                  value={form.minPurchaseAmount}
                  onValueChange={(value) => setField({ minPurchaseAmount: value })}
                  placeholder="Opsional"
                  className="font-mono tabular-nums"
                />
              </div>
              <div className={fieldCls}>
                <label htmlFor="customer-tier-credit-limit" className={labelCls}>
                  Limit Kredit
                </label>
                <CurrencyInput
                  id="customer-tier-credit-limit"
                  min={0}
                  aria-required="true"
                  value={form.creditLimit}
                  onValueChange={(value) => setField({ creditLimit: value })}
                  placeholder="0"
                  className="font-mono tabular-nums"
                />
              </div>
            </div>
          </Section>

          {saveError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {saveError}
            </p>
          )}

          <footer className="flex items-center justify-end gap-2 border-t border-gray-200 dark:border-gray-700 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={mutation.isPending}
            >
              Batal
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Simpan Perubahan
            </Button>
          </footer>
        </form>
      ) : (
        <div className="rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 flex flex-col gap-8">
          <Section title="Informasi Tier" subtitle="Identitas utama dan status tier pelanggan">
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className="sm:col-span-2">
                <ViewField label="Nama Tier" value={detail.name} />
              </div>
              <ViewField label="Kode" value={detail.code} mono />
              <div className="sm:col-span-3">
                <ViewField label="Deskripsi" value={detail.description} />
              </div>
              <ViewField label="Level" value={detail.level} />
              <div>
                <dt className={labelCls}>Status</dt>
                <dd>
                  <StatusDot tone={detail.isActive ? 'ok' : 'off'}>
                    {detail.isActive ? 'Aktif' : 'Tidak Aktif'}
                  </StatusDot>
                </dd>
              </div>
              <ViewField label="Jumlah Pelanggan" value={detail._count?.customers} />
            </dl>
          </Section>

          <Section title="Ketentuan" subtitle="Minimum pembelian dan limit kredit">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <ViewField
                label="Min. Pembelian"
                value={minPurchase !== null && minPurchase > 0 ? formatCurrency(minPurchase) : '—'}
                mono
              />
              <ViewField label="Limit Kredit" value={formatCurrency(creditLimit)} mono />
            </dl>
          </Section>
        </div>
      )}
    </div>
  );
}
