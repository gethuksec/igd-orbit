import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Lock, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  financeService,
  type UpdateCoaAccountDto,
} from '../../../services/finance.service';

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;

  if (error && typeof error === 'object') {
    const err = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = err.response?.data?.message ?? err.response?.data?.error ?? err.message;

    if (Array.isArray(raw)) {
      const joined = raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join(', ');
      if (joined) return joined;
    } else if (typeof raw === 'string' && raw.trim()) {
      return raw;
    }
  }

  return fallback;
}

function normalizePrefix(prefix: string | null | undefined): string {
  return (prefix ?? '').trim().replace(/[-.]+$/, '');
}

function splitCode(code: string): { prefix: string; suffix: string } {
  const trimmed = (code ?? '').trim();
  const separatorIndex = Math.max(trimmed.lastIndexOf('-'), trimmed.lastIndexOf('.'));
  if (separatorIndex > 0) {
    return {
      prefix: normalizePrefix(trimmed.slice(0, separatorIndex)),
      suffix: trimmed.slice(separatorIndex + 1),
    };
  }
  return { prefix: trimmed, suffix: '' };
}

function joinCode(prefix: string, suffix: string): string {
  const cleanPrefix = normalizePrefix(prefix);
  const cleanSuffix = suffix.trim();
  if (cleanPrefix && cleanSuffix) return `${cleanPrefix}-${cleanSuffix}`;
  return cleanPrefix || cleanSuffix;
}

export default function COAForm() {
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [topHeaderId, setTopHeaderId] = useState('');
  const [subHeaderId, setSubHeaderId] = useState('');
  const [codePrefix, setCodePrefix] = useState('');
  const [codeSuffix, setCodeSuffix] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [loadingCode, setLoadingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [groupCode, setGroupCode] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupLoadingCode, setGroupLoadingCode] = useState(false);
  const [groupSubmitting, setGroupSubmitting] = useState(false);

  const codeRequestRef = useRef(0);
  const groupCodeRequestRef = useRef(0);
  const editInitializedForRef = useRef<string | null>(null);
  const createInitializedRef = useRef(false);

  const {
    data: accounts = [],
    isLoading: loadingAccounts,
  } = useQuery({
    queryKey: ['chart-of-accounts', 'all'],
    queryFn: () => financeService.getChartOfAccounts({ includeInactive: true }),
  });

  const {
    data: account,
    isLoading: loadingAccount,
    error: accountError,
  } = useQuery({
    queryKey: ['chart-of-account', id],
    queryFn: () => financeService.getChartOfAccountById(id!),
    enabled: isEdit && !!id,
  });

  const topHeaders = useMemo(
    () => accounts.filter((acc) => acc.isHeader && !acc.parentId),
    [accounts],
  );

  const subHeaders = useMemo(
    () => accounts.filter((acc) => acc.isHeader && acc.parentId === topHeaderId),
    [accounts, topHeaderId],
  );

  const effectiveParentId = subHeaderId || topHeaderId;

  const effectiveParent = useMemo(
    () => accounts.find((acc) => acc.id === effectiveParentId),
    [accounts, effectiveParentId],
  );

  const classificationType = effectiveParent?.accountType ?? account?.accountType;
  const normalBalance =
    classificationType === 'ASSET' || classificationType === 'EXPENSE'
      ? 'DEBIT'
      : classificationType
        ? 'CREDIT'
        : '';

  const fullCode = useMemo(() => joinCode(codePrefix, codeSuffix), [codePrefix, codeSuffix]);

  const structureLocked = Boolean(
    isEdit && account && (account.isPermanent || account.hasMutation || account.isHeader),
  );

  const deactivateBlocked = Boolean(
    isEdit &&
      account &&
      (account.isMapped ||
        (account.isHeader && account.isActive && (account.children?.length ?? 0) > 0)),
  );

  const loadNextCode = useCallback(
    async (parentId: string) => {
      const requestId = ++codeRequestRef.current;
      setLoadingCode(true);
      setFormError(null);

      try {
        const result = await financeService.getNextCoaCode(parentId);
        if (codeRequestRef.current !== requestId) return;
        setCodePrefix(normalizePrefix(result.prefix));
        setCodeSuffix(result.suffix ?? '');
      } catch {
        if (codeRequestRef.current !== requestId) return;
        const parent = accounts.find((acc) => acc.id === parentId);
        setCodePrefix(normalizePrefix(parent?.code ?? ''));
        setCodeSuffix('');
        setFormError('Gagal memuat kode akun otomatis. Silakan isi kode secara manual.');
      } finally {
        if (codeRequestRef.current === requestId) {
          setLoadingCode(false);
        }
      }
    },
    [accounts],
  );

  // Reset local state when switching between create and edit routes.
  useEffect(() => {
    codeRequestRef.current += 1;
    groupCodeRequestRef.current += 1;
    editInitializedForRef.current = null;
    createInitializedRef.current = false;
    setTopHeaderId('');
    setSubHeaderId('');
    setCodePrefix('');
    setCodeSuffix('');
    setName('');
    setDescription('');
    setIsActive(true);
    setFormError(null);
    setLoadingCode(false);
    setSubmitting(false);
    setGroupDialogOpen(false);
    setGroupCode('');
    setGroupName('');
    setGroupError(null);
    setGroupLoadingCode(false);
    setGroupSubmitting(false);
  }, [id]);

  // Initialize edit mode from the loaded account.
  useEffect(() => {
    if (!isEdit || !id || !account || loadingAccounts) return;
    if (editInitializedForRef.current === id) return;
    editInitializedForRef.current = id;

    const parent =
      account.parent ?? (account.parentId ? accounts.find((acc) => acc.id === account.parentId) : null);

    if (account.isHeader) {
      if (account.parentId) {
        setTopHeaderId(parent?.parentId ?? parent?.id ?? account.parentId);
        setSubHeaderId(account.id);
      } else {
        setTopHeaderId(account.id);
        setSubHeaderId('');
      }
    } else if (parent?.parentId) {
      setTopHeaderId(parent.parentId);
      setSubHeaderId(parent.id);
    } else if (parent) {
      setTopHeaderId(parent.id);
      setSubHeaderId('');
    } else {
      setTopHeaderId('');
      setSubHeaderId('');
    }

    const parsed = splitCode(account.code);
    setCodePrefix(parsed.prefix);
    setCodeSuffix(parsed.suffix);
    setName(account.name ?? '');
    setDescription(account.description ?? '');
    setIsActive(account.isActive ?? true);
  }, [isEdit, id, account, loadingAccounts, accounts]);

  // Initialize create mode with the first top-level header and suggested code.
  useEffect(() => {
    if (isEdit || createInitializedRef.current || topHeaders.length === 0) return;
    createInitializedRef.current = true;
    const firstHeader = topHeaders[0];
    setTopHeaderId(firstHeader.id);
    void loadNextCode(firstHeader.id);
  }, [isEdit, topHeaders, loadNextCode]);

  const handleTopHeaderChange = (value: string) => {
    setTopHeaderId(value);
    setSubHeaderId('');
    setFormError(null);

    if (value) {
      void loadNextCode(value);
    } else {
      codeRequestRef.current += 1;
      setCodePrefix('');
      setCodeSuffix('');
      setLoadingCode(false);
    }
  };

  const handleSubHeaderChange = (value: string) => {
    setSubHeaderId(value);
    setFormError(null);

    const nextParent = value || topHeaderId;
    if (nextParent) {
      void loadNextCode(nextParent);
    } else {
      codeRequestRef.current += 1;
      setCodePrefix('');
      setCodeSuffix('');
      setLoadingCode(false);
    }
  };

  const openGroupDialog = async () => {
    if (!topHeaderId || structureLocked || submitting) return;
    const requestId = ++groupCodeRequestRef.current;
    setGroupDialogOpen(true);
    setGroupCode('');
    setGroupName('');
    setGroupError(null);
    setGroupLoadingCode(true);

    try {
      const result = await financeService.getNextCoaCode(topHeaderId);
      if (groupCodeRequestRef.current !== requestId) return;
      setGroupCode(result.fullCode || `${result.prefix ?? ''}${result.suffix ?? ''}`);
    } catch {
      if (groupCodeRequestRef.current !== requestId) return;
      setGroupError('Gagal memuat saran kode grup. Silakan isi kode secara manual.');
    } finally {
      if (groupCodeRequestRef.current === requestId) {
        setGroupLoadingCode(false);
      }
    }
  };

  const handleCreateGroup = async () => {
    if (groupSubmitting) return;
    if (!topHeaderId) {
      setGroupError('Jenis Akun wajib dipilih.');
      return;
    }

    const code = groupCode.trim();
    const trimmedName = groupName.trim();
    if (!code) {
      setGroupError('Kode Grup wajib diisi.');
      return;
    }
    if (!trimmedName) {
      setGroupError('Nama Grup wajib diisi.');
      return;
    }

    setGroupSubmitting(true);
    setGroupError(null);

    try {
      const created = await financeService.createChartOfAccount({
        parent_id: topHeaderId,
        code,
        name: trimmedName,
        is_header: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] });
      toast.success('Grup akun berhasil ditambahkan');
      setSubHeaderId(created.id);
      setGroupDialogOpen(false);
      setGroupCode('');
      setGroupName('');
      groupCodeRequestRef.current += 1;
      void loadNextCode(created.id);
    } catch (error) {
      const message = getErrorMessage(error, 'Gagal menambah grup akun.');
      setGroupError(message);
      toast.error(message);
    } finally {
      setGroupSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!topHeaderId) {
      setFormError('Jenis Akun wajib dipilih.');
      return;
    }
    if (!structureLocked && (!codePrefix.trim() || !codeSuffix.trim())) {
      setFormError('Kode Akun wajib diisi.');
      return;
    }
    if (!name.trim()) {
      setFormError('Nama Akun wajib diisi.');
      return;
    }

    setSubmitting(true);

    try {
      if (isEdit && id) {
        const payload: UpdateCoaAccountDto = {
          name: name.trim(),
          description: description.trim() || null,
          is_active: isActive,
        };
        if (!structureLocked) {
          payload.code = fullCode;
          payload.parent_id = effectiveParentId;
        }

        await financeService.updateChartOfAccount(id, payload);
        toast.success('Akun berhasil diperbarui');
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] }),
          queryClient.invalidateQueries({ queryKey: ['chart-of-account', id] }),
        ]);
      } else {
        await financeService.createChartOfAccount({
          parent_id: effectiveParentId,
          code: fullCode,
          name: name.trim(),
          description: description.trim() || undefined,
          is_active: isActive,
        });
        toast.success('Akun berhasil ditambahkan');
        await queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] });
      }
      navigate('/finance/coa');
    } catch (error) {
      const message = getErrorMessage(error, 'Gagal menyimpan akun.');
      setFormError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const title = isEdit
    ? account
      ? `Edit Akun — ${account.name}`
      : 'Edit Akun'
    : 'Tambah Akun Lain';
  const subtitle = isEdit
    ? 'Perbarui informasi akun akuntansi'
    : 'Buat akun transaksi baru di Chart of Accounts';

  const header = (
    <BreadcrumbHeader title={title} subtitle={subtitle}>
      <Button variant="outline" size="sm" asChild>
        <Link to="/finance/coa">
          <ArrowLeft className="h-4 w-4" />
          Kembali
        </Link>
      </Button>
      <span className="inline-flex items-center rounded-md border border-border bg-card px-3 py-1.5 font-mono text-sm font-semibold tabular-nums text-primary">
        {fullCode || '—'}
      </span>
    </BreadcrumbHeader>
  );

  const pageLoading =
    (isEdit && (loadingAccount || loadingAccounts)) || (!isEdit && loadingAccounts);

  if (pageLoading) {
    return (
      <div className="w-full space-y-3">
        {header}
        <Card className="flex min-h-[240px] items-center justify-center p-6">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </Card>
      </div>
    );
  }

  if (isEdit && accountError && !account) {
    return (
      <div className="w-full space-y-3">
        {header}
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-muted-foreground">
            {getErrorMessage(accountError, 'Akun tidak ditemukan')}
          </p>
          <Button variant="outline" asChild>
            <Link to="/finance/coa">Kembali ke Chart of Accounts</Link>
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {header}

      <Card className="p-4 shadow-sm sm:p-6">
        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-5">
          {structureLocked && (
            <div className="flex items-start gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <p>
                Kode dan jenis akun dikunci karena akun ini bersifat permanen / header / sudah
                memiliki mutasi.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <Label htmlFor="coa-top-header" className="md:pt-2.5">
              <span className="text-destructive">*</span> Jenis Akun
            </Label>
            <FormSelect
              id="coa-top-header"
              value={topHeaderId}
              onValueChange={handleTopHeaderChange}
              placeholder="Pilih jenis akun"
              disabled={structureLocked || submitting}
              required
            >
              {topHeaders.map((headerAccount) => (
                <option key={headerAccount.id} value={headerAccount.id}>
                  {headerAccount.code} — {headerAccount.name}
                </option>
              ))}
            </FormSelect>
          </div>

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <Label htmlFor="coa-sub-header" className="md:pt-2.5">
              Grup
            </Label>
            <div className="flex items-start gap-2">
              <FormSelect
                id="coa-sub-header"
                value={subHeaderId}
                onValueChange={handleSubHeaderChange}
                placeholder="Tanpa sub-grup (langsung di bawah jenis akun)"
                disabled={structureLocked || submitting || !topHeaderId}
                wrapperClassName="flex-1 min-w-0"
              >
                {subHeaders.map((subHeader) => (
                  <option key={subHeader.id} value={subHeader.id}>
                    {subHeader.code} — {subHeader.name}
                  </option>
                ))}
              </FormSelect>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void openGroupDialog()}
                disabled={!topHeaderId || structureLocked || submitting}
                aria-label="Tambah grup akun"
                title="Tambah grup akun"
                className="h-10 w-10 shrink-0"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <Label htmlFor="coa-code-suffix" className="md:pt-2.5">
              <span className="text-destructive">*</span> Kode
            </Label>
            <div className="flex items-center gap-2">
              <div
                aria-label="Prefix kode akun"
                className={cn(
                  'flex h-10 w-24 shrink-0 items-center justify-center rounded-md border border-input bg-muted px-3 font-mono text-sm tabular-nums text-muted-foreground',
                  structureLocked && 'opacity-50',
                )}
              >
                {codePrefix || '—'}
              </div>
              <span className="select-none font-mono text-sm text-muted-foreground">-</span>
              <div className="relative min-w-0 flex-1">
                <Input
                  id="coa-code-suffix"
                  value={codeSuffix}
                  onChange={(event) => setCodeSuffix(event.target.value)}
                  aria-label="Kode akun"
                  placeholder="001"
                  disabled={structureLocked || submitting || loadingCode}
                  className="font-mono tabular-nums"
                  autoComplete="off"
                  data-caps="off"
                />
                {loadingCode && (
                  <Loader2
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <Label htmlFor="coa-name" className="md:pt-2.5">
              <span className="text-destructive">*</span> Nama Akun
            </Label>
            <Input
              id="coa-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={submitting}
              required
              autoComplete="off"
            />
          </div>

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <Label htmlFor="coa-normal-balance" className="md:pt-2.5">
              <span className="text-destructive">*</span> Posisi Akun
            </Label>
            <div className="flex flex-col gap-1.5">
              <FormSelect id="coa-normal-balance" value={normalBalance} disabled>
                {!normalBalance && (
                  <option value="">Otomatis mengikuti tipe klasifikasi akun</option>
                )}
                <option value="DEBIT">Bertambah di debet, berkurang di kredit</option>
                <option value="CREDIT">Bertambah di kredit, berkurang di debet</option>
              </FormSelect>
              <p className="text-xs text-muted-foreground">
                Otomatis mengikuti tipe klasifikasi akun.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <Label htmlFor="coa-description" className="md:pt-2.5">
              Keterangan
            </Label>
            <Textarea
              id="coa-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              disabled={submitting}
            />
          </div>

          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-[180px_1fr] md:items-start md:gap-x-6">
            <span className="text-sm font-medium leading-none md:pt-2.5">Opsi</span>
            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="coa-is-active"
                className={cn(
                  'flex items-center gap-2 text-sm font-normal',
                  deactivateBlocked && isActive ? 'cursor-not-allowed' : 'cursor-pointer',
                )}
              >
                <Checkbox
                  id="coa-is-active"
                  checked={isActive}
                  onCheckedChange={(checked) => setIsActive(checked)}
                  disabled={submitting || (deactivateBlocked && isActive)}
                />
                Aktifkan
              </Label>
              {deactivateBlocked && (
                <p className="text-xs text-muted-foreground">
                  Akun sedang digunakan pada Mapping CoA sehingga tidak dapat dinonaktifkan.
                </p>
              )}
            </div>
          </div>

          {formError && (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          )}

          <footer className="grid grid-cols-2 gap-2 border-t border-border pt-4 sm:flex sm:items-center sm:justify-end sm:gap-3">
            <Button variant="outline" asChild className="w-full sm:w-auto">
              <Link to="/finance/coa">Batal</Link>
            </Button>
            <Button type="submit" disabled={submitting} className="w-full gap-2 sm:w-auto">
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Simpan Akun
            </Button>
          </footer>
        </form>
      </Card>

      <Dialog
        open={groupDialogOpen}
        onOpenChange={(open) => {
          if (groupSubmitting) return;
          setGroupDialogOpen(open);
          if (!open) {
            groupCodeRequestRef.current += 1;
            setGroupError(null);
            setGroupLoadingCode(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreateGroup();
            }}
          >
            <DialogHeader>
              <DialogTitle>Tambah Grup Akun</DialogTitle>
              <DialogDescription>
                Tambahkan sub-grup di bawah jenis akun yang dipilih.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="coa-group-code">
                  Kode Grup <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="coa-group-code"
                    value={groupCode}
                    onChange={(event) => setGroupCode(event.target.value)}
                    disabled={groupSubmitting || groupLoadingCode}
                    placeholder="Contoh: 6100"
                    className="font-mono tabular-nums"
                    autoComplete="off"
                    data-caps="off"
                  />
                  {groupLoadingCode && (
                    <Loader2
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
                    />
                  )}
                </div>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="coa-group-name">
                  Nama Grup <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="coa-group-name"
                  value={groupName}
                  onChange={(event) => setGroupName(event.target.value)}
                  disabled={groupSubmitting}
                  placeholder="Contoh: Beban Operasional"
                  autoComplete="off"
                />
              </div>

              {groupError && (
                <p role="alert" className="text-sm text-destructive">
                  {groupError}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:space-x-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  groupCodeRequestRef.current += 1;
                  setGroupDialogOpen(false);
                }}
                disabled={groupSubmitting}
              >
                Batal
              </Button>
              <Button type="submit" disabled={groupSubmitting || groupLoadingCode}>
                {groupSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
