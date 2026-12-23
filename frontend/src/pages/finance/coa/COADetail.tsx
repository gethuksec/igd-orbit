import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileText, Info, Loader2, SquarePen } from 'lucide-react';
import { BreadcrumbHeader } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { usePermissions } from '@/hooks/usePermissions';
import { branchesService } from '@/services/branches.service';
import {
  financeService,
  type CoaMonthlyBalanceRow,
} from '@/services/finance.service';

function formatRupiah(amount: number): string {
  const value = Number(amount) || 0;
  const sign = value < 0 ? '-' : '';
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(value));
  return `${sign}Rp ${formatted}`;
}

const pad2 = (value: number) => String(value).padStart(2, '0');

export default function COADetail() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission, hasRole } = usePermissions();
  const canEdit = hasPermission('finance.coa.edit') || hasRole('OWNER');

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [selectedRow, setSelectedRow] = useState<CoaMonthlyBalanceRow | null>(null);

  const { data: branches = [] } = useQuery({
    queryKey: ['branches-active'],
    queryFn: () => branchesService.getActive(),
  });

  const {
    data: balancesData,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['chart-of-account-balances', id, selectedBranchId, selectedYear],
    queryFn: () =>
      financeService.getChartOfAccountBalances(id!, {
        branchId: selectedBranchId || undefined,
        year: selectedYear || undefined,
      }),
    enabled: Boolean(id),
  });

  const account = balancesData?.account;
  const rows = balancesData?.rows ?? [];

  const years = useMemo(() => {
    const available = balancesData?.availableYears ?? [];
    if (available.length === 0) return [new Date().getFullYear()];
    return [...available].sort((a, b) => b - a);
  }, [balancesData?.availableYears]);

  const selectedBranchName =
    branches.find((branch) => branch.id === selectedBranchId)?.name || 'Semua Outlet';

  const ledgerStartDate = selectedRow
    ? `${selectedRow.year}-${pad2(selectedRow.month)}-01T00:00:00.000Z`
    : '';
  const ledgerEndDate = selectedRow
    ? `${selectedRow.year}-${pad2(selectedRow.month)}-${pad2(
        new Date(Date.UTC(selectedRow.year, selectedRow.month, 0)).getUTCDate(),
      )}T23:59:59.999Z`
    : '';

  const ledgerEnabled = Boolean(
    selectedRow &&
      id &&
      account &&
      !account.isHeader &&
      selectedRow.transactionCount > 0,
  );

  const {
    data: ledgerData,
    isLoading: ledgerLoading,
    error: ledgerError,
  } = useQuery({
    queryKey: [
      'coa-month-ledger',
      id,
      selectedRow?.year,
      selectedRow?.month,
      selectedBranchId,
    ],
    queryFn: () =>
      financeService.getGeneralLedger({
        account_id: id!,
        start_date: ledgerStartDate,
        end_date: ledgerEndDate,
        branch_id: selectedBranchId || undefined,
      }),
    enabled: ledgerEnabled,
  });

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <BreadcrumbHeader
          title="Perkiraan Saldo"
          subtitle="Ringkasan saldo bulanan perkiraan akun"
        />
        <div className="rounded-xl border border-border bg-card p-16 text-center">
          <Loader2 className="mx-auto mb-4 h-16 w-16 animate-spin text-primary" />
          <p className="text-lg font-semibold text-muted-foreground">
            Memuat saldo akun...
          </p>
        </div>
      </div>
    );
  }

  if (error || !balancesData || !account) {
    return (
      <div className="w-full space-y-3">
        <BreadcrumbHeader
          title="Perkiraan Saldo"
          subtitle="Ringkasan saldo bulanan perkiraan akun"
        />
        <div className="rounded-xl border border-border bg-card p-16 text-center">
          <FileText className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
          <p className="text-lg font-semibold text-muted-foreground">
            {(error as Error)?.message || 'Akun tidak ditemukan'}
          </p>
          <Link
            to="/finance/coa"
            className="mt-4 inline-flex items-center gap-2 text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Chart of Accounts
          </Link>
        </div>
      </div>
    );
  }

  const ledgerEntries = ledgerData?.entries ?? [];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Perkiraan Saldo"
        subtitle="Ringkasan saldo bulanan perkiraan akun"
      >
        <Button asChild variant="outline" size="sm">
          <Link to="/finance/coa">
            <ArrowLeft className="h-4 w-4" />
            Kembali
          </Link>
        </Button>
        {canEdit && (
          <Button asChild variant="outline" size="sm">
            <Link to={`/finance/coa/${id}/edit`}>
              <SquarePen className="h-4 w-4" />
              Edit Akun
            </Link>
          </Button>
        )}
      </BreadcrumbHeader>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>Tentukan Outlet terlebih dahulu. Klik baris bulan untuk melihat ringkasan mutasi.</p>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="font-mono text-sm font-semibold tabular-nums text-primary">
              {account.code}
            </div>
            <div className="text-lg font-semibold text-foreground">
              Akun : {account.name}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <Badge variant="secondary">
                {account.accountSubType || account.accountType}
              </Badge>
              {account.isHeader && (
                <Badge variant="outline" className="text-muted-foreground">
                  Header
                </Badge>
              )}
              {!account.isActive && (
                <Badge variant="outline" className="text-muted-foreground">
                  Nonaktif
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Outlet</label>
            <FormSelect
              value={selectedBranchId}
              onChange={(event) => setSelectedBranchId(event.target.value)}
              placeholder="Semua Outlet"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </FormSelect>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Tahun</label>
            <FormSelect
              value={selectedYear}
              onChange={(event) => setSelectedYear(event.target.value)}
              placeholder="Semua Tahun"
            >
              {years.map((year) => (
                <option key={year} value={String(year)}>
                  {year}
                </option>
              ))}
            </FormSelect>
          </div>
        </div>
      </Card>

      <div className="hidden md:block">
        <div className="overflow-hidden rounded-md border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">No</TableHead>
                <TableHead>Nama Perkiraan</TableHead>
                <TableHead>Tahun</TableHead>
                <TableHead>Bulan</TableHead>
                <TableHead className="text-right">Saldo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Belum ada data saldo untuk filter yang dipilih.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row, idx) => {
                  const hasActivity = row.closingBalance !== 0 || row.transactionCount > 0;
                  return (
                    <TableRow
                      key={row.key || `${row.year}-${row.month}`}
                      className="cursor-pointer"
                      onClick={() => setSelectedRow(row)}
                    >
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {account.name}
                      </TableCell>
                      <TableCell className="font-mono text-sm tabular-nums text-muted-foreground">
                        {row.year}
                      </TableCell>
                      <TableCell className="text-foreground">{row.monthLabel}</TableCell>
                      <TableCell
                        className={`text-right font-mono text-sm tabular-nums ${
                          hasActivity
                            ? 'font-medium text-primary hover:underline'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {formatRupiah(row.closingBalance)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="md:hidden">
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              Belum ada data saldo untuk filter yang dipilih.
            </div>
          ) : (
            rows.map((row, idx) => {
              const hasActivity = row.closingBalance !== 0 || row.transactionCount > 0;
              return (
                <button
                  key={row.key || `${row.year}-${row.month}`}
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
                  onClick={() => setSelectedRow(row)}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {idx + 1}.
                      </span>
                      <span className="text-sm font-medium text-foreground">
                        {row.monthLabel} {row.year}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {account.name}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-sm tabular-nums ${
                      hasActivity
                        ? 'font-medium text-primary'
                        : 'text-muted-foreground'
                    }`}
                  >
                    {formatRupiah(row.closingBalance)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <Dialog
        open={selectedRow !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedRow(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {selectedRow && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-6">
                  Mutasi {selectedRow.monthLabel} {selectedRow.year} — {account.name}
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Outlet</span>
                  <span className="font-medium text-foreground">{selectedBranchName}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Saldo Awal</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {formatRupiah(selectedRow.openingBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Total Debet</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {formatRupiah(selectedRow.totalDebit)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Total Kredit</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {formatRupiah(selectedRow.totalCredit)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-border pt-2">
                  <span className="text-muted-foreground">Saldo Akhir</span>
                  <span className="font-mono font-bold tabular-nums text-primary">
                    {formatRupiah(selectedRow.closingBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Jumlah Transaksi</span>
                  <span className="tabular-nums text-foreground">
                    {selectedRow.transactionCount} baris jurnal
                  </span>
                </div>
              </div>

              {ledgerEnabled && (
                <div className="space-y-2 border-t border-border pt-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Rincian Jurnal
                  </div>
                  {ledgerLoading ? (
                    <div className="flex items-center justify-center py-6 text-muted-foreground">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      <span className="text-sm">Memuat rincian jurnal...</span>
                    </div>
                  ) : ledgerError ? (
                    <p className="py-4 text-sm text-muted-foreground">
                      Gagal memuat rincian jurnal.
                    </p>
                  ) : ledgerEntries.length === 0 ? (
                    <p className="py-4 text-sm text-muted-foreground">
                      Tidak ada rincian jurnal untuk bulan ini.
                    </p>
                  ) : (
                    <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                      {ledgerEntries.map((entry, idx) => {
                        const rawDate = entry.entryDate || entry.date;
                        const dateLabel = rawDate
                          ? new Date(rawDate).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '—';
                        const ledgerEntry = entry as typeof entry & {
                          debit?: number;
                          credit?: number;
                        };
                        const debit =
                          ledgerEntry.debit ?? ledgerEntry.debitAmount ?? ledgerEntry.debit_amount ?? 0;
                        const credit =
                          ledgerEntry.credit ?? ledgerEntry.creditAmount ?? ledgerEntry.credit_amount ?? 0;
                        return (
                          <div
                            key={entry.id || entry.entryId || idx}
                            className="rounded-lg border border-border bg-muted/30 p-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono tabular-nums text-muted-foreground">
                                {dateLabel}
                              </span>
                              <span className="font-mono font-medium text-foreground">
                                {entry.entryNumber || '—'}
                              </span>
                            </div>
                            <p className="mt-1 text-foreground">
                              {entry.description || entry.lineDescription || 'Tanpa deskripsi'}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-3 font-mono tabular-nums">
                              <span className="text-muted-foreground">
                                D: {formatRupiah(debit)}
                              </span>
                              <span className="text-muted-foreground">
                                K: {formatRupiah(credit)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setSelectedRow(null)}>
                  Tutup
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
