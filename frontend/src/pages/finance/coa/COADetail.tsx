import { useParams, Link } from 'react-router-dom';
import { BreadcrumbHeader, DataTable, type Column } from '@/components/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  FileText,
  DollarSign,
  Wallet,
  TrendingUp,
  TrendingDown,
  Target,
  Building2,
  Eye,
} from 'lucide-react';
import { financeService, type ChartOfAccount } from '../../../services/finance.service';
import { Badge } from '@/components/ui/badge';

export default function COADetail() {
  const { id } = useParams<{ id: string }>();

  const { data: account, isLoading, error } = useQuery({
    queryKey: ['chart-of-account', id],
    queryFn: () => financeService.getChartOfAccountById(id!),
    enabled: !!id,
  });

  const getAccountTypeIcon = (type: string) => {
    switch (type) {
      case 'ASSET':
        return <Wallet className="w-5 h-5 text-green-600 dark:text-green-400" />;
      case 'LIABILITY':
        return <TrendingDown className="w-5 h-5 text-red-600 dark:text-red-400" />;
      case 'EQUITY':
        return <Target className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
      case 'REVENUE':
        return <TrendingUp className="w-5 h-5 text-green-500 dark:text-green-400" />;
      case 'EXPENSE':
        return <TrendingDown className="w-5 h-5 text-orange-600 dark:text-orange-400" />;
      default:
        return <DollarSign className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
    }
  };

  const getAccountTypeColor = (type: string) => {
    switch (type) {
      case 'ASSET':
        return 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800';
      case 'LIABILITY':
        return 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800';
      case 'EQUITY':
        return 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800';
      case 'REVENUE':
        return 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 border-green-300 dark:border-green-700';
      case 'EXPENSE':
        return 'bg-orange-100 dark:bg-orange-950 text-orange-800 dark:text-orange-200 border-orange-200 dark:border-orange-800';
      default:
        return 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700';
    }
  };

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <div className="rounded-xl border border-border bg-card p-16 text-center">
          <Loader2 className="w-16 h-16 text-primary animate-spin mx-auto mb-4" />
          <p className="text-muted-foreground font-semibold text-lg">Memuat detail akun...</p>
        </div>
      </div>
    );
  }

  if (error || !account) {
    return (
      <div className="w-full space-y-3">
        <div className="rounded-xl border border-border bg-card p-16 text-center">
          <FileText className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
          <p className="text-muted-foreground font-semibold text-lg">
            {(error as Error)?.message || 'Akun tidak ditemukan'}
          </p>
          <Link
            to="/finance/coa"
            className="mt-4 inline-flex items-center gap-2 text-primary hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Chart of Accounts
          </Link>
        </div>
      </div>
    );
  }

  const columns: Column<ChartOfAccount>[] = [
    {
      key: 'code',
      header: 'Kode',
      stickyLeft: true,
      frozenWidth: 150,
      cell: (child) => (
        <Link
          to={`/finance/coa/${child.id}`}
          className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
        >
          {child.code}
        </Link>
      ),
    },
    {
      key: 'name',
      header: 'Nama',
      cell: (child) => (
        <Link
          to={`/finance/coa/${child.id}`}
          className="font-medium text-foreground hover:text-primary hover:underline"
        >
          {child.name}
        </Link>
      ),
    },
    {
      key: 'accountType',
      header: 'Tipe',
      cell: (child) => (
        <Badge
          variant="outline"
          className={`font-medium ${getAccountTypeColor(child.accountType)}`}
        >
          {child.accountType}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (child) => (
        <Badge
          variant="outline"
          className={
            child.isHeader
              ? 'border-border bg-muted text-muted-foreground'
              : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
          }
        >
          {child.isHeader ? 'Header' : 'Transaction'}
        </Badge>
      ),
    },
  ];

  const renderChildActions = (child: ChartOfAccount) => (
    <Link
      to={`/finance/coa/${child.id}`}
      title="Lihat Detail"
      aria-label={`Lihat ${child.name}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Eye className="h-4 w-4" />
    </Link>
  );

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Detail Akun" subtitle="Informasi lengkap akun akuntansi" />

      {/* Account Information */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            {getAccountTypeIcon(account.accountType)}
            <div>
              <h2 className="text-xl font-semibold text-foreground">{account.name}</h2>
              <p className="text-sm text-muted-foreground font-mono mt-0.5">{account.code}</p>
            </div>
          </div>
          <Badge
            variant="outline"
            className={`font-semibold ${getAccountTypeColor(account.accountType)}`}
          >
            {account.accountType}
          </Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Kode Akun</label>
            <div className="font-mono text-sm text-foreground">{account.code}</div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Nama Akun</label>
            <div className="text-sm text-foreground">{account.name}</div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Tipe Akun</label>
            <div className="text-sm text-foreground">{account.accountType}</div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Status</label>
            <div className="text-sm text-foreground">
              {account.isHeader ? (
                <span className="inline-flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  Header Account
                </span>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <FileText className="w-4 h-4" />
                  Transaction Account
                </span>
              )}
            </div>
          </div>

          {account.parent && (
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Parent Account</label>
              <Link
                to={`/finance/coa/${account.parent.id}`}
                className="text-sm text-primary hover:underline block"
              >
                {account.parent.code} - {account.parent.name}
              </Link>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Status Aktif</label>
            <div className="text-sm">
              {account.isActive ? (
                <span className="text-green-600 dark:text-green-400 font-semibold">Aktif</span>
              ) : (
                <span className="text-red-600 dark:text-red-400 font-semibold">Tidak Aktif</span>
              )}
            </div>
          </div>

          {account.description && (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Deskripsi</label>
              <div className="text-sm text-foreground">{account.description}</div>
            </div>
          )}
        </div>
      </div>

      {/* Children Accounts */}
      {account.children && account.children.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            Sub Accounts ({account.children.length})
          </h3>

          {/* Desktop table (>=md). Mobile uses compact cards below. */}
          <div className="hidden md:block">
            <DataTable<ChartOfAccount>
              actionsPosition="left"
              actionsWidth={64}
              scrollHeightClass="max-h-[68vh]"
              columns={columns}
              data={account.children}
              keyExtractor={(child) => child.id}
              actions={renderChildActions}
            />
          </div>

          {/* Mobile cards (<md) */}
          <div className="md:hidden space-y-3">
            {account.children.map((child) => (
              <article
                key={child.id}
                className="rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to={`/finance/coa/${child.id}`}
                    className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                  >
                    {child.code}
                  </Link>
                  {renderChildActions(child)}
                </div>
                <Link
                  to={`/finance/coa/${child.id}`}
                  className="mt-2 block truncate font-medium text-foreground hover:text-primary hover:underline"
                >
                  {child.name}
                </Link>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className={`font-medium ${getAccountTypeColor(child.accountType)}`}
                  >
                    {child.accountType}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={
                      child.isHeader
                        ? 'border-border bg-muted text-muted-foreground'
                        : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                    }
                  >
                    {child.isHeader ? 'Header' : 'Transaction'}
                  </Badge>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Metadata */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h3 className="text-base font-semibold text-foreground mb-3">Metadata</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
          <div>
            <span className="text-muted-foreground">Dibuat:</span>
            <span className="ml-2 text-foreground">
              {new Date(account.createdAt).toLocaleString('id-ID')}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Diperbarui:</span>
            <span className="ml-2 text-foreground">
              {new Date(account.updatedAt).toLocaleString('id-ID')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
