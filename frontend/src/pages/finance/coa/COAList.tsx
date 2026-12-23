import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronsLeft,
  ChevronsRight,
  Eye,
  FileText,
  Plus,
  SlidersHorizontal,
  SquarePen,
} from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  type Column,
} from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/hooks/usePermissions';
import { financeService, type ChartOfAccount } from '../../../services/finance.service';

type CoaRow = ChartOfAccount & {
  klasifikasi: string;
  jenis: 'Kas Bank' | 'Umum';
  statusAkun: 'Akun Permanen' | 'Akun Lain';
  statusAktif: 'Aktif' | 'Nonaktif';
  hasMutation: boolean;
  editedBy: string;
  editedAt: string;
};

function formatDateTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function AccountStatusBadge({ status }: { status: CoaRow['statusAktif'] }) {
  return (
    <Badge
      variant="outline"
      className={
        status === 'Aktif'
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          : 'border-border bg-muted text-muted-foreground'
      }
    >
      {status}
    </Badge>
  );
}

function HeaderBadge() {
  return (
    <Badge variant="outline" className="text-[10px] font-medium text-muted-foreground">
      Header
    </Badge>
  );
}

export default function COAList() {
  const { hasPermission, hasRole } = usePermissions();
  const canCreate = hasPermission('finance.coa.create') || hasRole('OWNER');
  const canEdit = hasPermission('finance.coa.edit') || hasRole('OWNER');

  const [searchTerm, setSearchTerm] = useState('');
  const [filterKlasifikasi, setFilterKlasifikasi] = useState('');
  const [filterJenis, setFilterJenis] = useState('');
  const [filterStatusAkun, setFilterStatusAkun] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data, isLoading, error } = useQuery({
    queryKey: ['chart-of-accounts', 'all'],
    queryFn: () => financeService.getChartOfAccounts({ includeInactive: true }),
  });

  const accounts = useMemo(() => data ?? [], [data]);

  const rows = useMemo<CoaRow[]>(
    () =>
      accounts.map((account) => ({
        ...account,
        klasifikasi: account.accountSubType || account.accountType,
        jenis: account.accountSubType === 'Kas/Bank' ? 'Kas Bank' : 'Umum',
        statusAkun: account.isPermanent ? 'Akun Permanen' : 'Akun Lain',
        statusAktif: account.isActive ? 'Aktif' : 'Nonaktif',
        hasMutation: Boolean(account.hasMutation),
        editedBy: account.editedByName || 'Sistem',
        editedAt: account.editedAt || account.updatedAt,
      })),
    [accounts],
  );

  const klasifikasiOptions = useMemo(
    () =>
      Array.from(new Set(rows.map((row) => row.klasifikasi)))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'id')),
    [rows],
  );

  const filteredAccounts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return rows.filter((account) => {
      const searchable = [
        account.code,
        account.name,
        account.klasifikasi,
        account.description ?? '',
        account.jenis,
        account.statusAkun,
      ];
      const matchesSearch =
        !query || searchable.some((value) => value.toLowerCase().includes(query));
      const matchesKlasifikasi =
        !filterKlasifikasi || account.klasifikasi === filterKlasifikasi;
      const matchesJenis = !filterJenis || account.jenis === filterJenis;
      const matchesStatusAkun =
        !filterStatusAkun || account.statusAkun === filterStatusAkun;
      const matchesStatus = !filterStatus || account.statusAktif === filterStatus;
      return (
        matchesSearch &&
        matchesKlasifikasi &&
        matchesJenis &&
        matchesStatusAkun &&
        matchesStatus
      );
    });
  }, [
    rows,
    searchTerm,
    filterKlasifikasi,
    filterJenis,
    filterStatusAkun,
    filterStatus,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedAccounts = useMemo(
    () => filteredAccounts.slice((currentPage - 1) * limit, currentPage * limit),
    [filteredAccounts, currentPage, limit],
  );

  const goToPage = (nextPage: number) => {
    setPage(Math.min(Math.max(1, nextPage), totalPages));
  };

  const columns: Column<CoaRow>[] = [
    {
      key: 'code',
      header: 'Kode',
      stickyLeft: true,
      frozenWidth: 130,
      cell: (account) => (
        <Link
          to={`/finance/coa/${account.id}`}
          className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-primary hover:underline"
        >
          {account.code}
        </Link>
      ),
    },
    {
      key: 'name',
      header: 'Nama Akun',
      cell: (account) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="whitespace-nowrap font-medium text-foreground">{account.name}</span>
            {account.isHeader && <HeaderBadge />}
          </div>
          {account.description && (
            <p
              className="mt-0.5 max-w-[320px] truncate text-xs text-muted-foreground"
              title={account.description}
            >
              {account.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'klasifikasi',
      header: 'Klasifikasi Akun',
      cell: (account) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {account.klasifikasi}
        </span>
      ),
    },
    {
      key: 'jenis',
      header: 'Jenis Akun',
      cell: (account) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">{account.jenis}</span>
      ),
    },
    {
      key: 'statusAkun',
      header: 'Status Akun',
      cell: (account) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {account.statusAkun}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (account) => (
        <span className="whitespace-nowrap">
          <AccountStatusBadge status={account.statusAktif} />
        </span>
      ),
    },
    {
      key: 'mutation',
      header: 'Mengalami Mutasi',
      cell: (account) => (
        <span
          className={
            account.hasMutation ? 'text-sm text-foreground' : 'text-sm text-muted-foreground'
          }
        >
          {account.hasMutation ? 'Ya' : 'Tidak'}
        </span>
      ),
    },
    {
      key: 'editedBy',
      header: 'Diedit Oleh',
      cell: (account) => (
        <div className="flex flex-col whitespace-nowrap">
          <span className="text-xs text-foreground">{account.editedBy}</span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatDateTime(account.editedAt)}
          </span>
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'Dibuat',
      cell: (account) => (
        <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
          {formatDateTime(account.createdAt)}
        </span>
      ),
    },
  ];

  const renderActions = (account: CoaRow) => (
    <>
      <Link
        to={`/finance/coa/${account.id}`}
        title="Lihat Perkiraan Saldo"
        aria-label={`Lihat Perkiraan Saldo ${account.code}`}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      {canEdit && (
        <Link
          to={`/finance/coa/${account.id}/edit`}
          title="Edit Akun"
          aria-label={`Edit Akun ${account.code}`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <SquarePen className="h-4 w-4" />
        </Link>
      )}
    </>
  );

  const emptyMessage =
    accounts.length === 0
      ? 'Chart of Accounts belum memiliki data.'
      : 'Tidak ada akun ditemukan';
  const showFooter = !isLoading && !error && filteredAccounts.length > 0;

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Chart of Account"
        subtitle="Daftar akun akuntansi"
        className="[&>div:last-child]:flex-col [&>div:last-child]:items-stretch [&>div:last-child>div:last-child]:w-full md:[&>div:last-child]:flex-row md:[&>div:last-child]:items-center md:[&>div:last-child>div:last-child]:w-auto"
      >
        <Button variant="outline" size="sm" asChild className="w-full md:w-auto">
          <Link to="/finance/coa/mappings">
            <SlidersHorizontal className="h-4 w-4" />
            <span>Mapping CoA</span>
          </Link>
        </Button>
        {canCreate && (
          <Button
            variant="outline"
            size="sm"
            asChild
            className="w-full border-primary/40 text-primary hover:bg-primary/10 md:w-auto"
          >
            <Link to="/finance/coa/new">
              <Plus className="h-4 w-4" />
              <span>Tambah Akun</span>
            </Link>
          </Button>
        )}
      </BreadcrumbHeader>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(value) => {
          setSearchTerm(value);
          setPage(1);
        }}
        searchPlaceholder="Cari kode akun, nama akun, klasifikasi, atau keterangan..."
        fields={[
          {
            key: 'klasifikasi',
            label: 'Klasifikasi Akun',
            type: 'select',
            options: klasifikasiOptions.map((option) => ({ value: option, label: option })),
          },
          {
            key: 'jenis',
            label: 'Jenis Akun',
            type: 'select',
            options: [
              { value: 'Kas Bank', label: 'Kas Bank' },
              { value: 'Umum', label: 'Umum' },
            ],
          },
          {
            key: 'statusAkun',
            label: 'Status Akun',
            type: 'select',
            options: [
              { value: 'Akun Permanen', label: 'Akun Permanen' },
              { value: 'Akun Lain', label: 'Akun Lain' },
            ],
          },
          {
            key: 'status',
            label: 'Status Aktif',
            type: 'select',
            options: [
              { value: 'Aktif', label: 'Aktif' },
              { value: 'Nonaktif', label: 'Nonaktif' },
            ],
          },
        ]}
        values={{
          klasifikasi: filterKlasifikasi,
          jenis: filterJenis,
          statusAkun: filterStatusAkun,
          status: filterStatus,
        }}
        onFieldChange={(key, value) => {
          if (key === 'klasifikasi') setFilterKlasifikasi(value);
          else if (key === 'jenis') setFilterJenis(value);
          else if (key === 'statusAkun') setFilterStatusAkun(value);
          else if (key === 'status') setFilterStatus(value);
          setPage(1);
        }}
        onReset={() => {
          setFilterKlasifikasi('');
          setFilterJenis('');
          setFilterStatusAkun('');
          setFilterStatus('');
          setPage(1);
        }}
      />

      {error ? (
        <div className="rounded-md border border-border bg-card px-4 py-16 text-center">
          <div className="flex flex-col items-center gap-4">
            <FileText className="h-16 w-16 text-muted-foreground" />
            <p className="text-lg font-medium text-muted-foreground">
              {(error as Error).message || 'Terjadi kesalahan'}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="hidden md:block">
            <DataTable<CoaRow>
              actionsPosition="left"
              actionsWidth={92}
              scrollHeightClass="max-h-[68vh]"
              columns={columns}
              data={paginatedAccounts}
              keyExtractor={(account) => account.id}
              isLoading={isLoading}
              emptyMessage={emptyMessage}
              emptyIcon={<FileText className="h-16 w-16 text-muted-foreground" />}
              actions={renderActions}
            />
          </div>

          <div className="space-y-3 md:hidden">
            {isLoading ? (
              <div className="space-y-3" aria-label="Memuat daftar akun">
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className="animate-pulse rounded-xl border border-border bg-card p-4"
                  >
                    <div className="mb-2 h-4 w-2/3 rounded bg-muted" />
                    <div className="h-3 w-1/3 rounded bg-muted" />
                    <div className="mt-3 h-4 w-1/4 rounded bg-muted" />
                  </div>
                ))}
              </div>
            ) : paginatedAccounts.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
                <FileText className="h-10 w-10 text-muted-foreground" />
                <p className="text-sm font-medium text-muted-foreground">{emptyMessage}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {paginatedAccounts.map((account) => (
                  <article
                    key={account.id}
                    className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {renderActions(account)}
                        <Link
                          to={`/finance/coa/${account.id}`}
                          className="truncate font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                        >
                          {account.code}
                        </Link>
                      </div>
                      <AccountStatusBadge status={account.statusAktif} />
                    </div>

                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to={`/finance/coa/${account.id}`}
                          className="truncate font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {account.name}
                        </Link>
                        {account.isHeader && <HeaderBadge />}
                      </div>
                      {account.description && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {account.description}
                        </p>
                      )}
                    </div>

                    <p className="text-xs text-muted-foreground">
                      {account.klasifikasi} · {account.jenis} · {account.statusAkun}
                    </p>

                    <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
                      <span>
                        Mutasi:{' '}
                        {account.hasMutation ? (
                          <strong className="font-medium text-foreground">Ya</strong>
                        ) : (
                          'Tidak'
                        )}
                      </span>
                      <span className="whitespace-nowrap font-mono tabular-nums">
                        {formatDateTime(account.editedAt)}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {showFooter && (
        <>
          <div className="hidden items-center justify-between gap-3 px-1 sm:flex">
            <div className="flex flex-wrap items-center gap-3">
              <RowsPerPageSelect
                value={limit}
                options={[10, 20, 50, 100]}
                onChange={(value) => {
                  setLimit(value as 10 | 20 | 50 | 100);
                  setPage(1);
                }}
              />
              <p className="text-xs text-muted-foreground">
                Menampilkan{' '}
                <span className="font-mono tabular-nums text-foreground">
                  {paginatedAccounts.length}
                </span>{' '}
                dari{' '}
                <span className="font-mono tabular-nums text-foreground">
                  {filteredAccounts.length}
                </span>{' '}
                data akun
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="h-8 gap-1 px-3"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
                <span>Sebelumnya</span>
              </Button>
              <span className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 font-mono text-xs font-medium tabular-nums text-primary-foreground">
                Halaman {currentPage} dari {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="h-8 gap-1 px-3"
              >
                <span>Berikutnya</span>
                <ChevronsRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 px-1 sm:hidden">
            <span className="text-xs text-muted-foreground">
              Hal.{' '}
              <span className="font-mono tabular-nums text-foreground">
                {currentPage}/{totalPages}
              </span>{' '}
              ({filteredAccounts.length} akun)
            </span>
            <div className="inline-flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="h-8 px-2.5 text-xs"
              >
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="h-8 px-2.5 text-xs"
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
