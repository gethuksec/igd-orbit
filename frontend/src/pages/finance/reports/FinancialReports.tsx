import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, BarChart3, Download, Loader2, ReceiptText } from 'lucide-react';
import {
  financeService,
  type GeneralLedgerEntry,
  type ProfitLossResponse,
  type ReportSection,
  type TrialBalanceAccount,
} from '../../../services/finance.service';
import { BranchFilterSelect, useBranchFilter } from '@/components/branch/BranchFilter';
import { BreadcrumbHeader, CoaSelect, saveBlob } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

type ReportType = 'trial-balance' | 'profit-loss' | 'balance-sheet' | 'cash-flow' | 'general-ledger';
type CsvCell = string | number | null | undefined;

type ProfitLossWithOtherRevenue = ProfitLossResponse & {
  otherRevenue?: ReportSection<TrialBalanceAccount>;
};

type GeneralLedgerEntryWithExtras = GeneralLedgerEntry & {
  journalEntryId?: string | null;
  branch?: { name?: string | null; code?: string | null } | string | null;
  branchName?: string | null;
};

const REPORT_TITLES: Record<ReportType, string> = {
  'trial-balance': 'Neraca Saldo',
  'profit-loss': 'Laba Rugi',
  'balance-sheet': 'Neraca',
  'cash-flow': 'Arus Kas',
  'general-ledger': 'Buku Besar',
};

function formatCurrency(amount: number | null | undefined) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount ?? 0);
}

function formatDate(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function accountAmount(account: TrialBalanceAccount) {
  return account.balanceNumber ?? account.balance ?? 0;
}

function csvEscape(cell: CsvCell) {
  const value = cell == null ? '' : String(cell);
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function downloadCsv(filename: string, rows: CsvCell[][]) {
  const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  saveBlob(blob, filename);
}

function EmptyRow({ colSpan, text = 'Tidak ada data' }: { colSpan: number; text?: string }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="h-20 text-center text-sm text-muted-foreground">
        {text}
      </TableCell>
    </TableRow>
  );
}

function EmptyState({ text = 'Tidak ada data' }: { text?: string }) {
  return <div className="py-8 text-center text-sm text-muted-foreground">{text}</div>;
}

export default function FinancialReports() {
  const [reportType, setReportType] = useState<ReportType>('trial-balance');
  const [startDate, setStartDate] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0],
  );
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [asOfDate, setAsOfDate] = useState(new Date().toISOString().split('T')[0]);
  const [glAccountId, setGlAccountId] = useState('');
  const { branchId, setBranchId } = useBranchFilter();
  const branchParam = branchId || undefined;

  const { data: trialBalance, isLoading: loadingTrialBalance } = useQuery({
    queryKey: ['trial-balance', startDate, endDate, branchId],
    queryFn: () => financeService.getTrialBalance(startDate, endDate, branchParam),
    enabled: reportType === 'trial-balance',
  });

  const { data: profitLoss, isLoading: loadingProfitLoss } = useQuery({
    queryKey: ['profit-loss', startDate, endDate, branchId],
    queryFn: () => financeService.getProfitLoss(startDate, endDate, branchParam),
    enabled: reportType === 'profit-loss',
  });

  const { data: balanceSheet, isLoading: loadingBalanceSheet } = useQuery({
    queryKey: ['balance-sheet', asOfDate, branchId],
    queryFn: () => financeService.getBalanceSheet(asOfDate, branchParam),
    enabled: reportType === 'balance-sheet',
  });

  const { data: cashFlow, isLoading: loadingCashFlow } = useQuery({
    queryKey: ['cash-flow', startDate, endDate, branchId],
    queryFn: () => financeService.getCashFlow(startDate, endDate, branchParam),
    enabled: reportType === 'cash-flow',
  });

  const { data: generalLedger, isLoading: loadingGeneralLedger } = useQuery({
    queryKey: ['general-ledger', glAccountId, startDate, endDate, branchId],
    queryFn: () =>
      financeService.getGeneralLedger({
        account_id: glAccountId,
        start_date: startDate,
        end_date: endDate,
        branch_id: branchParam,
      }),
    enabled: reportType === 'general-ledger' && Boolean(glAccountId) && Boolean(startDate) && Boolean(endDate),
  });

  const isLoading =
    reportType === 'trial-balance'
      ? loadingTrialBalance
      : reportType === 'profit-loss'
        ? loadingProfitLoss
        : reportType === 'balance-sheet'
          ? loadingBalanceSheet
          : reportType === 'cash-flow'
            ? loadingCashFlow
            : loadingGeneralLedger;

  const trialBalanceBalanced =
    !!trialBalance &&
    Math.abs(trialBalance.totals.totalDebit - trialBalance.totals.totalCredit) < 0.01 &&
    Math.abs(trialBalance.totals.difference) < 0.01;

  const balanceSheetBalanced =
    !!balanceSheet &&
    balanceSheet.totals.totalAssets === balanceSheet.totals.totalLiabilitiesAndEquity;

  const canExport =
    !isLoading &&
    (reportType === 'trial-balance'
      ? !!trialBalance
      : reportType === 'profit-loss'
        ? !!profitLoss
        : reportType === 'balance-sheet'
          ? !!balanceSheet
          : reportType === 'cash-flow'
            ? !!cashFlow
            : Boolean(glAccountId && generalLedger));

  const handleExport = () => {
    if (!canExport) return;
    const rows: CsvCell[][] = [];

    if (reportType === 'trial-balance' && trialBalance) {
      rows.push(['Kode Akun', 'Nama Akun', 'Total Debit', 'Total Kredit', 'Saldo']);
      trialBalance.accounts.forEach((account) => {
        rows.push([
          account.accountCode,
          account.accountName,
          account.totalDebit ?? 0,
          account.totalCredit ?? 0,
          account.balanceNumber ?? account.balance ?? 0,
        ]);
      });
      rows.push([
        'TOTAL',
        '',
        trialBalance.totals.totalDebit,
        trialBalance.totals.totalCredit,
        trialBalance.totals.difference,
      ]);
      downloadCsv(`neraca-saldo-${startDate}-${endDate}.csv`, rows);
      return;
    }

    if (reportType === 'profit-loss' && profitLoss) {
      const pl = profitLoss as ProfitLossWithOtherRevenue;
      rows.push(['Bagian', 'Kode Akun', 'Nama Akun', 'Jumlah']);
      const addSection = (label: string, section?: ReportSection<TrialBalanceAccount>) => {
        section?.items.forEach((account) => {
          rows.push([label, account.accountCode, account.accountName, accountAmount(account)]);
        });
        if (section) rows.push([label, '', `Total ${label}`, section.total]);
      };
      addSection('Pendapatan', profitLoss.revenue);
      addSection('HPP', profitLoss.costOfGoodsSold);
      rows.push(['Ringkasan', '', 'Laba Kotor', profitLoss.grossProfit]);
      addSection('Beban Operasional', profitLoss.operatingExpenses);
      rows.push(['Ringkasan', '', 'Laba Operasional', profitLoss.operatingProfit]);
      if (pl.otherRevenue) addSection('Pendapatan Lain', pl.otherRevenue);
      addSection('Beban Lain', profitLoss.otherExpenses);
      rows.push(['Ringkasan', '', 'Laba Bersih', profitLoss.netProfit]);
      downloadCsv(`laba-rugi-${startDate}-${endDate}.csv`, rows);
      return;
    }

    if (reportType === 'balance-sheet' && balanceSheet) {
      rows.push(['Bagian', 'Kode Akun', 'Nama Akun', 'Saldo']);
      const addSection = (label: string, section: typeof balanceSheet.assets) => {
        section.items.forEach((account) => {
          rows.push([label, account.accountCode, account.accountName, account.balance]);
        });
        rows.push([label, '', `Total ${label}`, section.total]);
      };
      addSection('Aset', balanceSheet.assets);
      addSection('Liabilitas', balanceSheet.liabilities);
      addSection('Ekuitas', balanceSheet.equity);
      rows.push(['TOTAL', '', 'Total Aset', balanceSheet.totals.totalAssets]);
      rows.push([
        'TOTAL',
        '',
        'Total Liabilitas & Ekuitas',
        balanceSheet.totals.totalLiabilitiesAndEquity,
      ]);
      downloadCsv(`neraca-${asOfDate}.csv`, rows);
      return;
    }

    if (reportType === 'cash-flow' && cashFlow) {
      const netCashFlow =
        (cashFlow as typeof cashFlow & { netCashFlow?: number }).netCashFlow ?? cashFlow.netChange ?? 0;
      rows.push(['Bagian', 'Tanggal', 'No. Jurnal', 'Keterangan', 'Jumlah']);
      rows.push(['Saldo Awal', '', '', '', cashFlow.openingBalance]);
      const addSection = (
        label: string,
        section: typeof cashFlow.operatingActivities,
      ) => {
        section.items.forEach((item) => {
          rows.push([
            label,
            item.date ?? '',
            item.entryNumber ?? '',
            item.description ?? item.category ?? '',
            item.amount,
          ]);
        });
        rows.push([label, '', '', `Total ${label}`, section.total]);
      };
      addSection('Aktivitas Operasional', cashFlow.operatingActivities);
      addSection('Aktivitas Investasi', cashFlow.investingActivities);
      addSection('Aktivitas Pendanaan', cashFlow.financingActivities);
      rows.push(['Ringkasan', '', '', 'Arus Kas Bersih', netCashFlow]);
      rows.push(['Ringkasan', '', '', 'Saldo Akhir', cashFlow.closingBalance]);
      downloadCsv(`arus-kas-${startDate}-${endDate}.csv`, rows);
      return;
    }

    if (reportType === 'general-ledger' && generalLedger) {
      const account = generalLedger.account;
      rows.push(['Tanggal', 'No. Jurnal', 'Keterangan', 'Cabang', 'Debit', 'Kredit', 'Saldo Berjalan']);
      rows.push(['', '', 'Saldo Awal', '', '', '', generalLedger.openingBalance ?? 0]);
      generalLedger.entries.forEach((rawEntry) => {
        const entry = rawEntry as GeneralLedgerEntryWithExtras;
        const branch =
          entry.branchName ??
          (typeof entry.branch === 'string' ? entry.branch : entry.branch?.name) ??
          '';
        rows.push([
          formatDate(entry.entryDate ?? entry.date),
          entry.entryNumber ?? entry.referenceNumber ?? '',
          entry.lineDescription || entry.description || '',
          branch,
          entry.debitAmount ?? entry.debit_amount ?? 0,
          entry.creditAmount ?? entry.credit_amount ?? 0,
          entry.runningBalance ?? entry.balance ?? '',
        ]);
      });
      rows.push([
        '',
        '',
        'Saldo Akhir',
        '',
        generalLedger.totalDebit ?? '',
        generalLedger.totalCredit ?? '',
        generalLedger.closingBalance ?? 0,
      ]);
      const suffix = account?.code ?? glAccountId;
      downloadCsv(`buku-besar-${suffix}-${startDate}-${endDate}.csv`, rows);
    }
  };

  const renderTrialBalance = () => {
    if (!trialBalance) return <EmptyState />;
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="h-9 px-3 text-xs">Akun</TableHead>
            <TableHead className="h-9 px-3 text-right text-xs">Debit</TableHead>
            <TableHead className="h-9 px-3 text-right text-xs">Kredit</TableHead>
            <TableHead className="h-9 px-3 text-right text-xs">Saldo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {trialBalance.accounts.length === 0 ? (
            <EmptyRow colSpan={4} />
          ) : (
            trialBalance.accounts.map((account) => (
              <TableRow key={account.accountId}>
                <TableCell className="px-3 py-2">
                  <div className="font-mono text-xs text-muted-foreground">{account.accountCode}</div>
                  <div className="text-sm font-medium">{account.accountName}</div>
                </TableCell>
                <TableCell className="px-3 py-2 text-right tabular-nums">
                  {formatCurrency(account.totalDebit ?? 0)}
                </TableCell>
                <TableCell className="px-3 py-2 text-right tabular-nums">
                  {formatCurrency(account.totalCredit ?? 0)}
                </TableCell>
                <TableCell className="px-3 py-2 text-right font-semibold tabular-nums">
                  {formatCurrency(account.balanceNumber ?? account.balance ?? 0)}
                </TableCell>
              </TableRow>
            ))
          )}
          <TableRow className="bg-muted/50 font-semibold">
            <TableCell className="px-3 py-2">Total</TableCell>
            <TableCell className="px-3 py-2 text-right tabular-nums">
              {formatCurrency(trialBalance.totals.totalDebit)}
            </TableCell>
            <TableCell className="px-3 py-2 text-right tabular-nums">
              {formatCurrency(trialBalance.totals.totalCredit)}
            </TableCell>
            <TableCell
              className={`px-3 py-2 text-right tabular-nums ${
                trialBalanceBalanced ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCurrency(trialBalance.totals.difference)}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    );
  };

  const renderProfitLoss = () => {
    if (!profitLoss) return <EmptyState />;
    const pl = profitLoss as ProfitLossWithOtherRevenue;

    const renderAccountSection = (
      label: string,
      section: ReportSection<TrialBalanceAccount>,
      tone: 'green' | 'red' | 'blue',
    ) => (
      <>
        <TableRow className="bg-muted/40">
          <TableCell colSpan={3} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </TableCell>
        </TableRow>
        {section.items.map((account) => (
          <TableRow key={`${label}-${account.accountId}`}>
            <TableCell className="px-3 py-2 font-mono text-xs text-muted-foreground">
              {account.accountCode}
            </TableCell>
            <TableCell className="px-3 py-2 text-sm">{account.accountName}</TableCell>
            <TableCell
              className={`px-3 py-2 text-right text-sm font-medium tabular-nums ${
                tone === 'green'
                  ? 'text-green-600 dark:text-green-400'
                  : tone === 'red'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-foreground'
              }`}
            >
              {formatCurrency(accountAmount(account))}
            </TableCell>
          </TableRow>
        ))}
        <TableRow className="font-semibold">
          <TableCell colSpan={2} className="px-3 py-2 text-sm">
            Total {label}
          </TableCell>
          <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
            {formatCurrency(section.total)}
          </TableCell>
        </TableRow>
      </>
    );

    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="h-9 w-28 px-3 text-xs">Kode</TableHead>
            <TableHead className="h-9 px-3 text-xs">Akun</TableHead>
            <TableHead className="h-9 px-3 text-right text-xs">Nilai</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {renderAccountSection('Pendapatan', profitLoss.revenue, 'green')}
          {renderAccountSection('Harga Pokok Penjualan', profitLoss.costOfGoodsSold, 'red')}
          <TableRow className="bg-muted/50 font-semibold">
            <TableCell colSpan={2} className="px-3 py-2 text-sm">Laba Kotor</TableCell>
            <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
              {formatCurrency(profitLoss.grossProfit)}
            </TableCell>
          </TableRow>
          {renderAccountSection('Beban Operasional', profitLoss.operatingExpenses, 'red')}
          <TableRow className="bg-muted/50 font-semibold">
            <TableCell colSpan={2} className="px-3 py-2 text-sm">Laba Operasional</TableCell>
            <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
              {formatCurrency(profitLoss.operatingProfit)}
            </TableCell>
          </TableRow>
          {pl.otherRevenue && renderAccountSection('Pendapatan Lain-lain', pl.otherRevenue, 'green')}
          {renderAccountSection('Beban Lain-lain', profitLoss.otherExpenses, 'red')}
          <TableRow className="border-t-2 bg-primary/5 font-bold">
            <TableCell colSpan={2} className="px-3 py-2.5 text-sm">Laba Bersih</TableCell>
            <TableCell
              className={`px-3 py-2.5 text-right text-sm tabular-nums ${
                profitLoss.netProfit >= 0
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCurrency(profitLoss.netProfit)}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    );
  };

  const renderBalanceSheet = () => {
    if (!balanceSheet) return <EmptyState />;
    const renderAccountRows = (items: typeof balanceSheet.assets.items) =>
      items.length === 0 ? (
        <EmptyRow colSpan={2} />
      ) : (
        items.map((account) => (
          <TableRow key={account.accountId}>
            <TableCell className="px-3 py-2">
              <div className="font-mono text-xs text-muted-foreground">{account.accountCode}</div>
              <div className="text-sm font-medium">{account.accountName}</div>
            </TableCell>
            <TableCell className="px-3 py-2 text-right font-semibold tabular-nums">
              {formatCurrency(account.balance)}
            </TableCell>
          </TableRow>
        ))
      );

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border">
            <div className="rounded-t-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-800 dark:bg-green-950 dark:text-green-200">
              Aset
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-9 px-3 text-xs">Akun</TableHead>
                  <TableHead className="h-9 px-3 text-right text-xs">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {renderAccountRows(balanceSheet.assets.items)}
                <TableRow className="bg-green-50/60 font-semibold dark:bg-green-950/40">
                  <TableCell className="px-3 py-2 text-sm">Total Aset</TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                    {formatCurrency(balanceSheet.assets.total)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>

          <div className="rounded-lg border">
            <div className="rounded-t-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
              Liabilitas & Ekuitas
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-9 px-3 text-xs">Akun</TableHead>
                  <TableHead className="h-9 px-3 text-right text-xs">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-muted/40">
                  <TableCell colSpan={2} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Liabilitas
                  </TableCell>
                </TableRow>
                {renderAccountRows(balanceSheet.liabilities.items)}
                <TableRow className="font-semibold">
                  <TableCell className="px-3 py-2 text-sm">Total Liabilitas</TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                    {formatCurrency(balanceSheet.liabilities.total)}
                  </TableCell>
                </TableRow>
                <TableRow className="bg-muted/40">
                  <TableCell colSpan={2} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Ekuitas
                  </TableCell>
                </TableRow>
                {renderAccountRows(balanceSheet.equity.items)}
                <TableRow className="font-semibold">
                  <TableCell className="px-3 py-2 text-sm">Total Ekuitas</TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                    {formatCurrency(balanceSheet.equity.total)}
                  </TableCell>
                </TableRow>
                <TableRow className="border-t-2 bg-primary/5 font-bold">
                  <TableCell className="px-3 py-2 text-sm">Total Liabilitas & Ekuitas</TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                    {formatCurrency(balanceSheet.totals.totalLiabilitiesAndEquity)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>

        {balanceSheetBalanced ? (
          <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300">
            <ReceiptText className="h-4 w-4" />
            Neraca seimbang — Aset = Liabilitas + Ekuitas
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
            <AlertCircle className="h-4 w-4" />
            Neraca tidak seimbang — Selisih{' '}
            {formatCurrency(
              balanceSheet.totals.totalAssets - balanceSheet.totals.totalLiabilitiesAndEquity,
            )}
          </div>
        )}
      </div>
    );
  };

  const renderCashFlow = () => {
    if (!cashFlow) return <EmptyState />;
    const netCashFlow =
      (cashFlow as typeof cashFlow & { netCashFlow?: number }).netCashFlow ?? cashFlow.netChange ?? 0;
    const renderActivitySection = (
      label: string,
      section: typeof cashFlow.operatingActivities,
    ) => (
      <>
        <TableRow className="bg-muted/40">
          <TableCell colSpan={4} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </TableCell>
        </TableRow>
        {section.items.length === 0 ? (
          <TableRow>
            <TableCell colSpan={4} className="px-3 py-2 text-xs text-muted-foreground">
              Tidak ada transaksi
            </TableCell>
          </TableRow>
        ) : (
          section.items.map((item, index) => (
            <TableRow key={`${label}-${item.entryNumber ?? index}-${index}`}>
              <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                {formatDate(item.date)}
              </TableCell>
              <TableCell className="px-3 py-2 text-sm font-medium">
                {item.entryNumber || '-'}
              </TableCell>
              <TableCell className="px-3 py-2 text-sm">
                {item.description || item.category || '-'}
              </TableCell>
              <TableCell
                className={`px-3 py-2 text-right text-sm font-medium tabular-nums ${
                  item.amount >= 0
                    ? 'text-green-600 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(item.amount)}
              </TableCell>
            </TableRow>
          ))
        )}
        <TableRow className="font-semibold">
          <TableCell colSpan={3} className="px-3 py-2 text-sm">
            Total {label}
          </TableCell>
          <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
            {formatCurrency(section.total)}
          </TableCell>
        </TableRow>
      </>
    );

    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="h-9 px-3 text-xs">Tanggal</TableHead>
            <TableHead className="h-9 px-3 text-xs">No. Jurnal</TableHead>
            <TableHead className="h-9 px-3 text-xs">Keterangan</TableHead>
            <TableHead className="h-9 px-3 text-right text-xs">Jumlah</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="font-medium">
            <TableCell colSpan={3} className="px-3 py-2 text-sm">Saldo Awal</TableCell>
            <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
              {formatCurrency(cashFlow.openingBalance)}
            </TableCell>
          </TableRow>
          {renderActivitySection('Aktivitas Operasional', cashFlow.operatingActivities)}
          {renderActivitySection('Aktivitas Investasi', cashFlow.investingActivities)}
          {renderActivitySection('Aktivitas Pendanaan', cashFlow.financingActivities)}
          <TableRow className="bg-muted/50 font-semibold">
            <TableCell colSpan={3} className="px-3 py-2 text-sm">Arus Kas Bersih</TableCell>
            <TableCell
              className={`px-3 py-2 text-right text-sm tabular-nums ${
                netCashFlow >= 0
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCurrency(netCashFlow)}
            </TableCell>
          </TableRow>
          <TableRow className="border-t-2 bg-primary/5 font-bold">
            <TableCell colSpan={3} className="px-3 py-2 text-sm">Saldo Akhir</TableCell>
            <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
              {formatCurrency(cashFlow.closingBalance)}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    );
  };

  const renderGeneralLedger = () => {
    if (!glAccountId) {
      return (
        <div className="py-12 text-center text-sm text-muted-foreground">
          Pilih akun terlebih dahulu untuk menampilkan Buku Besar.
        </div>
      );
    }
    if (!generalLedger) return <EmptyState />;

    const account = generalLedger.account;
    const openingBalance = generalLedger.openingBalance ?? 0;
    const normalCredit = ['LIABILITY', 'EQUITY', 'REVENUE'].includes(account?.accountType ?? '');
    let running = openingBalance;

    const rows = generalLedger.entries.map((rawEntry) => {
      const entry = rawEntry as GeneralLedgerEntryWithExtras;
      const debit = entry.debitAmount ?? entry.debit_amount ?? 0;
      const credit = entry.creditAmount ?? entry.credit_amount ?? 0;
      running += normalCredit ? credit - debit : debit - credit;
      const branch =
        entry.branchName ??
        (typeof entry.branch === 'string' ? entry.branch : entry.branch?.name) ??
        '-';
      const journalId = entry.journalEntryId ?? entry.entryId ?? entry.id;
      return {
        key: entry.id ?? `${entry.entryNumber ?? 'entry'}-${debit}-${credit}`,
        date: entry.entryDate ?? entry.date,
        journalId,
        entryNumber: entry.entryNumber ?? entry.referenceNumber,
        description: entry.lineDescription || entry.description || '-',
        branch,
        debit,
        credit,
        balance: entry.runningBalance ?? entry.balance ?? running,
      };
    });

    const totalDebit =
      generalLedger.totalDebit ?? rows.reduce((sum, row) => sum + row.debit, 0);
    const totalCredit =
      generalLedger.totalCredit ?? rows.reduce((sum, row) => sum + row.credit, 0);
    const closingBalance = generalLedger.closingBalance ?? running;
    const accountLabel =
      account
        ? `${account.code} — ${account.name}`
        : generalLedger.accountCode || generalLedger.accountName
          ? `${generalLedger.accountCode ?? ''} — ${generalLedger.accountName ?? ''}`
          : '';

    return (
      <div className="space-y-3">
        {accountLabel && (
          <div className="text-sm font-medium text-muted-foreground">{accountLabel}</div>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Saldo Awal</div>
            <div className="mt-1 text-sm font-semibold tabular-nums">
              {formatCurrency(openingBalance)}
            </div>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Total Debit</div>
            <div className="mt-1 text-sm font-semibold tabular-nums">{formatCurrency(totalDebit)}</div>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Total Kredit</div>
            <div className="mt-1 text-sm font-semibold tabular-nums">
              {formatCurrency(totalCredit)}
            </div>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">Saldo Akhir</div>
            <div className="mt-1 text-sm font-semibold tabular-nums">
              {formatCurrency(closingBalance)}
            </div>
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-9 px-3 text-xs">Tanggal</TableHead>
              <TableHead className="h-9 px-3 text-xs">No. Jurnal</TableHead>
              <TableHead className="h-9 px-3 text-xs">Keterangan</TableHead>
              <TableHead className="h-9 px-3 text-xs">Cabang</TableHead>
              <TableHead className="h-9 px-3 text-right text-xs">Debit</TableHead>
              <TableHead className="h-9 px-3 text-right text-xs">Kredit</TableHead>
              <TableHead className="h-9 px-3 text-right text-xs">Saldo Berjalan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <EmptyRow colSpan={7} />
            ) : (
              rows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="whitespace-nowrap px-3 py-2 text-xs">
                    {formatDate(row.date)}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-sm font-medium">
                    {row.journalId ? (
                      <Link
                        to={`/finance/journal/${row.journalId}`}
                        className="text-primary hover:underline"
                      >
                        {row.entryNumber || row.journalId}
                      </Link>
                    ) : (
                      row.entryNumber || '-'
                    )}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-sm">{row.description}</TableCell>
                  <TableCell className="px-3 py-2 text-sm">{row.branch}</TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                    {formatCurrency(row.debit)}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                    {formatCurrency(row.credit)}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-right text-sm font-semibold tabular-nums">
                    {formatCurrency(row.balance)}
                  </TableCell>
                </TableRow>
              ))
            )}
            <TableRow className="border-t-2 bg-muted/50 font-bold">
              <TableCell colSpan={4} className="px-3 py-2 text-sm">
                Saldo Akhir
              </TableCell>
              <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                {formatCurrency(totalDebit)}
              </TableCell>
              <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                {formatCurrency(totalCredit)}
              </TableCell>
              <TableCell className="px-3 py-2 text-right text-sm tabular-nums">
                {formatCurrency(closingBalance)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    );
  };

  const renderReport = () => {
    if (isLoading) {
      return (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Memuat laporan...</p>
        </div>
      );
    }

    switch (reportType) {
      case 'trial-balance':
        return renderTrialBalance();
      case 'profit-loss':
        return renderProfitLoss();
      case 'balance-sheet':
        return renderBalanceSheet();
      case 'cash-flow':
        return renderCashFlow();
      case 'general-ledger':
        return renderGeneralLedger();
      default:
        return <EmptyState text="Pilih jenis laporan" />;
    }
  };

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Laporan Keuangan" subtitle="Laporan keuangan dan analisis" />

      <Card>
        <CardContent className="p-4 pt-4">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="report-type">Jenis Laporan</Label>
              <FormSelect
                id="report-type"
                value={reportType}
                onChange={(e) => setReportType(e.target.value as ReportType)}
              >
                <option value="trial-balance">Neraca Saldo (Trial Balance)</option>
                <option value="profit-loss">Laba Rugi (Profit & Loss)</option>
                <option value="balance-sheet">Neraca (Balance Sheet)</option>
                <option value="cash-flow">Arus Kas (Cash Flow)</option>
                <option value="general-ledger">Buku Besar (General Ledger)</option>
              </FormSelect>
            </div>

            {reportType === 'general-ledger' && (
              <div className="space-y-1.5">
                <Label htmlFor="gl-account">Akun</Label>
                <CoaSelect
                  id="gl-account"
                  value={glAccountId}
                  onChange={setGlAccountId}
                  placeholder="Pilih akun…"
                />
              </div>
            )}

            {reportType === 'balance-sheet' ? (
              <div className="space-y-1.5">
                <Label htmlFor="as-of-date">Per Tanggal</Label>
                <Input
                  id="as-of-date"
                  type="date"
                  value={asOfDate}
                  onChange={(e) => setAsOfDate(e.target.value)}
                />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="start-date">Tanggal Mulai</Label>
                  <Input
                    id="start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="end-date">Tanggal Akhir</Label>
                  <Input
                    id="end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <Label>Cabang</Label>
              <BranchFilterSelect
                value={branchId}
                onChange={setBranchId}
                allowAll
                label=""
                className="w-full"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <BarChart3 className="h-4 w-4 text-primary" />
                {REPORT_TITLES[reportType]}
              </h2>
              {reportType === 'trial-balance' && trialBalance && (
                <Badge
                  variant={trialBalanceBalanced ? 'default' : 'destructive'}
                  className={trialBalanceBalanced ? 'bg-green-600 hover:bg-green-600' : undefined}
                >
                  {trialBalanceBalanced ? 'Seimbang' : 'Tidak Seimbang'}
                </Badge>
              )}
              {reportType === 'balance-sheet' && balanceSheet && (
                <Badge
                  variant={balanceSheetBalanced ? 'default' : 'destructive'}
                  className={balanceSheetBalanced ? 'bg-green-600 hover:bg-green-600' : undefined}
                >
                  {balanceSheetBalanced ? 'Seimbang' : 'Tidak Seimbang'}
                </Badge>
              )}
            </div>
            <Button type="button" size="sm" onClick={handleExport} disabled={!canExport}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>
          {renderReport()}
        </CardContent>
      </Card>
    </div>
  );
}
