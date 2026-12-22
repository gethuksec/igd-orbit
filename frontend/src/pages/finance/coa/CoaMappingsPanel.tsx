import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';
import CoaSelect from '@/components/shared/CoaSelect';
import { BreadcrumbHeader } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  financeService,
  type BranchCoaMappingGroup,
  type CoaMappingRow,
  type UpdateCoaMappingsPayload,
} from '@/services/finance.service';

type BranchFieldKey = 'CASH_SPP' | 'CASH_SRV' | 'BANK_SPP' | 'BANK_SRV' | 'PETTY_CASH';

type BranchValues = Record<BranchFieldKey, string>;

const BRANCH_COLUMNS: Array<{ key: BranchFieldKey; label: string }> = [
  { key: 'CASH_SPP', label: 'Kas SPP' },
  { key: 'CASH_SRV', label: 'Kas SRV' },
  { key: 'BANK_SPP', label: 'Bank SPP' },
  { key: 'BANK_SRV', label: 'Bank SRV' },
  { key: 'PETTY_CASH', label: 'Petty Cash' },
];

const LEGACY_BRANCH_FIELDS: Record<BranchFieldKey, string> = {
  CASH_SPP: 'kasSppAccountId',
  CASH_SRV: 'kasSrvAccountId',
  BANK_SPP: 'bankSppAccountId',
  BANK_SRV: 'bankSrvAccountId',
  PETTY_CASH: 'pettyCashAccountId',
};

const EMPTY_BRANCH_VALUES: BranchValues = {
  CASH_SPP: '',
  CASH_SRV: '',
  BANK_SPP: '',
  BANK_SRV: '',
  PETTY_CASH: '',
};

const MODULE_ORDER = [
  'Penjualan & POS',
  'Service',
  'Piutang & Deposit',
  'Pembelian & AP',
  'Persediaan',
  'HR & Payroll',
];

const MODULE_ALIASES: Record<string, string> = {
  sales: 'Penjualan & POS',
  sales_pos: 'Penjualan & POS',
  salespos: 'Penjualan & POS',
  penjualan: 'Penjualan & POS',
  penjualan_pos: 'Penjualan & POS',
  pos: 'Penjualan & POS',
  service: 'Service',
  servis: 'Service',
  piutang: 'Piutang & Deposit',
  piutang_deposit: 'Piutang & Deposit',
  piutang_dan_deposit: 'Piutang & Deposit',
  ar: 'Piutang & Deposit',
  ar_deposit: 'Piutang & Deposit',
  receivable: 'Piutang & Deposit',
  pembelian: 'Pembelian & AP',
  pembelian_ap: 'Pembelian & AP',
  purchasing: 'Pembelian & AP',
  purchasing_ap: 'Pembelian & AP',
  ap: 'Pembelian & AP',
  persediaan: 'Persediaan',
  inventory: 'Persediaan',
  hr: 'HR & Payroll',
  payroll: 'HR & Payroll',
  hr_payroll: 'HR & Payroll',
};

const EDIT_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO'];

function getCurrentUserRoles(): string[] {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return [];
    const user = JSON.parse(raw);
    if (Array.isArray(user?.roles) && user.roles.length > 0) {
      return user.roles
        .map((role: unknown) => {
          if (typeof role === 'string') return role;
          const r = role as { code?: string; role?: { code?: string } };
          return r?.role?.code || r?.code || '';
        })
        .filter(Boolean);
    }
    if (user?.role?.code) return [user.role.code];
  } catch {
    // Ignore malformed local storage
  }
  return [];
}

function extractAccountId(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const v = value as {
      coaId?: string;
      coa?: { id?: string };
      accountId?: string;
      account_id?: string;
      id?: string;
    };
    return v.coaId || v.coa?.id || v.accountId || v.account_id || v.id || '';
  }
  return '';
}

function snakeCase(key: string): string {
  return key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

function readBranchValue(row: BranchCoaMappingGroup, key: BranchFieldKey): string {
  const anyRow = row as unknown as Record<string, unknown>;

  if (row.mappings) {
    const direct = row.mappings[key];
    if (direct !== undefined) return extractAccountId(direct);
    const caseInsensitiveKey = Object.keys(row.mappings).find(
      (k) => k.toUpperCase() === key,
    );
    if (caseInsensitiveKey) return extractAccountId(row.mappings[caseInsensitiveKey]);
  }

  const legacy = LEGACY_BRANCH_FIELDS[key];
  if (anyRow[legacy] !== undefined) return extractAccountId(anyRow[legacy]);
  const snake = snakeCase(legacy);
  if (anyRow[snake] !== undefined) return extractAccountId(anyRow[snake]);

  return '';
}

function normalizeModuleLabel(raw?: string | null): string {
  const value = (raw || '').trim();
  if (!value) return 'Lainnya';
  const normalized = value.toLowerCase().replace(/[\s-]+/g, '_');
  return MODULE_ALIASES[normalized] ?? value;
}

export default function CoaMappingsPanel() {
  const queryClient = useQueryClient();
  const [resetOpen, setResetOpen] = useState(false);
  const [branchDraft, setBranchDraft] = useState<Record<string, BranchValues>>({});
  const [moduleDraft, setModuleDraft] = useState<Record<string, string>>({});

  const canEdit = useMemo(
    () => getCurrentUserRoles().some((role) => EDIT_ROLES.includes(role.toUpperCase())),
    [],
  );

  const { data: accounts = [] } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => financeService.getChartOfAccounts(),
  });

  const accountById = useMemo(() => new Map(accounts.map((acc) => [acc.id, acc])), [accounts]);

  const {
    data: mappingsData,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['coa-mappings'],
    queryFn: () => financeService.getCoaMappings(),
  });

  const rawBranches = useMemo<BranchCoaMappingGroup[]>(
    () => mappingsData?.branches ?? mappingsData?.branchMappings ?? [],
    [mappingsData],
  );

  const rawModules = useMemo<CoaMappingRow[]>(
    () =>
      mappingsData?.global ??
      mappingsData?.mappings ??
      mappingsData?.modules ??
      mappingsData?.moduleMappings ??
      [],
    [mappingsData],
  );

  const normalizedBranches = useMemo(
    () =>
      rawBranches.map((row, index) => ({
        id: row.branchId || row.branch?.id || `branch-${index}`,
        code: row.branchCode || row.branch?.code || '',
        name: row.branchName || row.branch?.name || row.branchCode || row.branch?.code || 'Cabang',
        values: {
          CASH_SPP: readBranchValue(row, 'CASH_SPP'),
          CASH_SRV: readBranchValue(row, 'CASH_SRV'),
          BANK_SPP: readBranchValue(row, 'BANK_SPP'),
          BANK_SRV: readBranchValue(row, 'BANK_SRV'),
          PETTY_CASH: readBranchValue(row, 'PETTY_CASH'),
        } as BranchValues,
      })),
    [rawBranches],
  );

  const normalizedModules = useMemo(
    () =>
      rawModules.map((row, index) => ({
        ...row,
        key: row.mappingKey || row.key || row.id || `mapping-${index}`,
        accountId: row.coaId ?? row.accountId ?? row.coa?.id ?? row.account?.id ?? null,
        resolvedCode: row.accountCode ?? row.coa?.code ?? row.account?.code ?? '',
        moduleLabel: normalizeModuleLabel(row.module),
      })),
    [rawModules],
  );

  // Keep drafts in sync with fetched baseline.
  useEffect(() => {
    const nextBranches: Record<string, BranchValues> = {};
    for (const branch of normalizedBranches) {
      nextBranches[branch.id] = { ...branch.values };
    }
    const nextModules: Record<string, string> = {};
    for (const row of normalizedModules) {
      nextModules[row.key] = row.accountId || '';
    }
    setBranchDraft(nextBranches);
    setModuleDraft(nextModules);
  }, [normalizedBranches, normalizedModules]);

  const branchChanges = useMemo(() => {
    const changes: Array<{ branchId: string; mappingKey: BranchFieldKey; coaId: string }> = [];
    for (const branch of normalizedBranches) {
      for (const col of BRANCH_COLUMNS) {
        const nextValue = branchDraft[branch.id]?.[col.key] ?? '';
        if (nextValue && nextValue !== branch.values[col.key]) {
          changes.push({ branchId: branch.id, mappingKey: col.key, coaId: nextValue });
        }
      }
    }
    return changes;
  }, [normalizedBranches, branchDraft]);

  const moduleChanges = useMemo(
    () =>
      normalizedModules
        .filter((row) => {
          const nextValue = moduleDraft[row.key] ?? '';
          return nextValue && nextValue !== (row.accountId ?? '');
        })
        .map((row) => ({ mappingKey: row.key, coaId: moduleDraft[row.key] })),
    [normalizedModules, moduleDraft],
  );

  const dirty = branchChanges.length > 0 || moduleChanges.length > 0;

  const groupedModules = useMemo(() => {
    const groups = new Map<string, typeof normalizedModules>();
    for (const row of normalizedModules) {
      const existing = groups.get(row.moduleLabel) ?? [];
      existing.push(row);
      groups.set(row.moduleLabel, existing);
    }
    return [...groups.entries()].sort(([a], [b]) => {
      const ai = MODULE_ORDER.indexOf(a);
      const bi = MODULE_ORDER.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
  }, [normalizedModules]);

  const saveMutation = useMutation({
    mutationFn: (payload: UpdateCoaMappingsPayload) => financeService.updateCoaMappings(payload),
    onSuccess: () => {
      toast.success('Mapping CoA berhasil disimpan');
      queryClient.invalidateQueries({ queryKey: ['coa-mappings'] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || 'Gagal menyimpan mapping CoA');
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => financeService.resetCoaMappings(),
    onSuccess: () => {
      setResetOpen(false);
      toast.success('Mapping CoA berhasil direset ke default');
      queryClient.invalidateQueries({ queryKey: ['coa-mappings'] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || 'Gagal mereset mapping CoA');
    },
  });

  const handleSave = () => {
    if (!canEdit || !dirty) return;
    const payload: UpdateCoaMappingsPayload = {
      items: [
        ...branchChanges.map((item) => ({
          mappingKey: item.mappingKey,
          branchId: item.branchId,
          coaId: item.coaId,
        })),
        ...moduleChanges.map((item) => ({
          mappingKey: item.mappingKey,
          branchId: null,
          coaId: item.coaId,
        })),
      ],
    };
    saveMutation.mutate(payload);
  };

  const setBranchField = (branchId: string, field: BranchFieldKey, value: string) => {
    setBranchDraft((prev) => ({
      ...prev,
      [branchId]: {
        ...(prev[branchId] ?? EMPTY_BRANCH_VALUES),
        [field]: value,
      },
    }));
  };

  const subtitle = canEdit
    ? 'Atur akun kas/bank cabang dan akun default tiap modul.'
    : 'Mode baca — hanya SUPERADMIN, OWNER, dan SPV-FO yang dapat mengubah mapping.';

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <BreadcrumbHeader title="Mapping CoA" subtitle={subtitle} />
        <Card>
          <CardContent className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuat mapping CoA…
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full space-y-3">
        <BreadcrumbHeader title="Mapping CoA" subtitle={subtitle} />
        <Card>
          <CardContent className="flex items-center justify-center gap-2 p-8 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" />
            {(error as Error).message || 'Gagal memuat mapping CoA'}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Mapping CoA" subtitle={subtitle}>
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-3 text-xs"
          onClick={() => setResetOpen(true)}
          disabled={!canEdit || resetMutation.isPending}
        >
          <RotateCcw />
          Reset Default
        </Button>
        <Button
          size="sm"
          className="h-8 px-3 text-xs"
          onClick={handleSave}
          disabled={!canEdit || !dirty || saveMutation.isPending}
        >
          {saveMutation.isPending ? <Loader2 className="animate-spin" /> : <Save />}
          Save Changes
        </Button>
      </BreadcrumbHeader>

      <Card>
        <CardHeader className="px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold">Kas &amp; Bank Cabang</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Akun kas dan bank default per cabang.
              </p>
            </div>
            <Badge variant="outline" className="text-[11px] font-normal">
              {normalizedBranches.length} cabang
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {normalizedBranches.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Belum ada data cabang.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 px-3 text-xs">Cabang</TableHead>
                  {BRANCH_COLUMNS.map((col) => (
                    <TableHead key={col.key} className="h-9 min-w-[220px] px-3 text-xs">
                      {col.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {normalizedBranches.map((branch) => (
                  <TableRow key={branch.id}>
                    <TableCell className="px-3 py-2 align-middle">
                      <div className="text-sm font-medium">{branch.name}</div>
                      {branch.code && (
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {branch.code}
                        </div>
                      )}
                    </TableCell>
                    {BRANCH_COLUMNS.map((col) => (
                      <TableCell key={col.key} className="px-3 py-2 align-middle">
                        <CoaSelect
                          accounts={accounts}
                          value={branchDraft[branch.id]?.[col.key] ?? ''}
                          onChange={(value) => setBranchField(branch.id, col.key, value)}
                          allowedAccountTypes={['ASSET']}
                          accountSubType="Kas/Bank"
                          placeholder="Pilih akun…"
                          disabled={!canEdit}
                          selectSize="sm"
                        />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="px-4 py-3">
          <div>
            <CardTitle className="text-sm font-semibold">Mapping Akun per Modul</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Akun default yang dipakai masing-masing modul.
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {groupedModules.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Belum ada mapping modul.</p>
          ) : (
            groupedModules.map(([moduleLabel, rows]) => (
              <div key={moduleLabel} className="border-b last:border-b-0">
                <div className="bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {moduleLabel}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="h-8 px-3 text-xs">Case / Label</TableHead>
                      <TableHead className="h-8 min-w-[260px] px-3 text-xs">Akun</TableHead>
                      <TableHead className="h-8 w-[110px] px-3 text-xs">Kode</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => {
                      const selectedId = moduleDraft[row.key] ?? '';
                      const selectedAccount = selectedId ? accountById.get(selectedId) : undefined;
                      const currentCode =
                        selectedAccount?.code ||
                        (selectedId === row.accountId ? row.resolvedCode : '');
                      return (
                        <TableRow key={row.key}>
                          <TableCell className="px-3 py-2 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-medium">{row.label || row.key}</span>
                              {row.label && row.label !== row.key && (
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  {row.key}
                                </span>
                              )}
                            </div>
                            {row.description && (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {row.description}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="px-3 py-2 align-middle">
                            <CoaSelect
                              accounts={accounts}
                              value={selectedId}
                              onChange={(value) =>
                                setModuleDraft((prev) => ({ ...prev, [row.key]: value }))
                              }
                              allowedAccountTypes={row.allowedAccountTypes ?? undefined}
                              accountSubType={row.accountSubType ?? undefined}
                              placeholder="Pilih akun…"
                              disabled={!canEdit}
                              selectSize="sm"
                            />
                          </TableCell>
                          <TableCell className="px-3 py-2 align-middle">
                            {currentCode ? (
                              <Badge
                                variant="outline"
                                className="font-mono text-[11px] font-normal"
                              >
                                {currentCode}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Mapping CoA?</DialogTitle>
            <DialogDescription>
              Semua mapping akun per cabang dan per modul akan dikembalikan ke pengaturan default
              sistem.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setResetOpen(false)}
              disabled={resetMutation.isPending}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => resetMutation.mutate()}
              disabled={resetMutation.isPending}
            >
              {resetMutation.isPending && <Loader2 className="animate-spin" />}
              Reset Default
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
