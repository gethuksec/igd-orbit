import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Eye, Loader2, ReceiptText, Trash2 } from 'lucide-react';
import { financeService, type JournalEntry } from '../../../services/finance.service';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  type Column,
} from '@/components/shared';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const JOURNAL_EDIT_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO', 'AO'];

const STATUS_LABELS: Record<JournalEntry['status'], string> = {
  draft: 'Draft',
  posted: 'Posted',
  locked: 'Terkunci',
  reversed: 'Dibalik',
};

const STATUS_BADGE_CLASSES: Record<JournalEntry['status'], string> = {
  draft: 'border-border bg-muted text-muted-foreground dark:border-gray-700',
  posted:
    'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300',
  locked:
    'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
  reversed:
    'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
};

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

function formatDateDDMMYYYY(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${date.getFullYear()}`;
}

function getPageNumbers(current: number, totalPages: number): (number | '...')[] {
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
}

function JournalStatusBadge({ status }: { status: JournalEntry['status'] }) {
  return (
    <Badge
      variant="outline"
      className={cn('font-medium', STATUS_BADGE_CLASSES[status] ?? 'border-border bg-muted text-muted-foreground')}
    >
      {STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

export default function JournalEntriesList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [deleteTarget, setDeleteTarget] = useState<JournalEntry | null>(null);
  const canManage = getCurrentUserRoles().some((role) =>
    JOURNAL_EDIT_ROLES.includes(role.toUpperCase()),
  );

  const { data, isLoading } = useQuery({
    queryKey: ['journal-entries', page, limit, selectedStatus, selectedType, startDate, endDate],
    queryFn: () =>
      financeService.getJournalEntries({
        page,
        limit,
        status: selectedStatus !== 'all' ? selectedStatus : undefined,
        entryType: selectedType !== 'all' ? selectedType : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (entryId: string) => financeService.deleteJournalEntry(entryId),
    onSuccess: () => {
      toast.success('Jurnal berhasil dihapus');
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      setDeleteTarget(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus jurnal');
    },
  });

  const entries: JournalEntry[] = data?.data ?? [];
  const meta = data?.meta as
    | Partial<{ page: number; limit: number; total: number; totalPages: number }>
    | undefined;
  const pagination = {
    page: Number(meta?.page ?? page),
    limit: Number(meta?.limit ?? limit),
    total: Number(meta?.total ?? 0),
    totalPages: Math.max(1, Number(meta?.totalPages ?? 1)),
  };

  const filteredEntries = entries.filter((entry: JournalEntry) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      entry.entryNumber.toLowerCase().includes(search) ||
      entry.description.toLowerCase().includes(search)
    );
  });

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const calculateTotalDebit = (entry: JournalEntry) => {
    return entry.lines.reduce((sum, line) => sum + (line.debit_amount || 0), 0);
  };

  const calculateTotalCredit = (entry: JournalEntry) => {
    return entry.lines.reduce((sum, line) => sum + (line.credit_amount || 0), 0);
  };

  const columns: Column<JournalEntry>[] = [
    {
      key: 'entryNumber',
      header: 'Nomor',
      stickyLeft: true,
      frozenWidth: 180,
      cell: (entry) => (
        <Link
          to={`/finance/journal/${entry.id}`}
          className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
        >
          {entry.entryNumber}
        </Link>
      ),
    },
    {
      key: 'date',
      header: 'Tanggal',
      cell: (entry) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatDateDDMMYYYY(entry.entryDate)}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Deskripsi',
      cell: (entry) => (
        <span
          className="block max-w-[240px] truncate text-sm text-muted-foreground"
          title={entry.description}
        >
          {entry.description}
        </span>
      ),
    },
    {
      key: 'entryType',
      header: 'Tipe',
      cell: (entry) => (
        <Badge variant="secondary" className="font-medium">
          {entry.entryType === 'manual' ? 'Manual' : 'Auto'}
        </Badge>
      ),
    },
    {
      key: 'debit',
      header: 'Debit',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (entry) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {formatCurrency(calculateTotalDebit(entry))}
        </span>
      ),
    },
    {
      key: 'credit',
      header: 'Credit',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (entry) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {formatCurrency(calculateTotalCredit(entry))}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (entry) => (
        <span className="whitespace-nowrap">
          <JournalStatusBadge status={entry.status} />
        </span>
      ),
    },
  ];

  const renderActions = (entry: JournalEntry) => (
    <>
      <Link
        to={`/finance/journal/${entry.id}`}
        title="Lihat Detail"
        aria-label={`Lihat ${entry.entryNumber}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      {entry.status === 'draft' && canManage && (
        <button
          type="button"
          title="Hapus"
          aria-label={`Hapus ${entry.entryNumber}`}
          onClick={() => setDeleteTarget(entry)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </>
  );

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Jurnal" subtitle="Kelola jurnal akuntansi">
        {canManage && (
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/finance/journal/new')}
            className="gap-2 border-primary/30 text-primary hover:bg-primary/10"
          >
            <Plus className="h-4 w-4" />
            Buat Jurnal
          </Button>
        )}
      </BreadcrumbHeader>

      {/* Filters */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(value) => {
          setSearchTerm(value);
          setPage(1);
        }}
        searchPlaceholder="Cari nomor atau deskripsi..."
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'posted', label: 'Posted' },
              { value: 'reversed', label: 'Dibalik' },
            ],
          },
          {
            key: 'type',
            label: 'Tipe',
            type: 'select',
            options: [
              { value: 'manual', label: 'Manual' },
              { value: 'auto', label: 'Auto' },
            ],
          },
          { key: 'date', label: 'Tanggal', type: 'date-range' },
        ]}
        values={{
          status: selectedStatus === 'all' ? '' : selectedStatus,
          type: selectedType === 'all' ? '' : selectedType,
          dateFrom: startDate,
          dateTo: endDate,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setSelectedStatus((v || 'all') as any);
            setPage(1);
          }
          if (key === 'type') {
            setSelectedType((v || 'all') as any);
            setPage(1);
          }
          if (key === 'dateFrom') {
            setStartDate(v);
            setPage(1);
          }
          if (key === 'dateTo') {
            setEndDate(v);
            setPage(1);
          }
        }}
        onReset={() => {
          setSelectedStatus('all');
          setSelectedType('all');
          setStartDate('');
          setEndDate('');
          setPage(1);
        }}
      />

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={canManage ? 96 : 64}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={filteredEntries}
          keyExtractor={(e) => e.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada jurnal ditemukan"
          emptyIcon={<ReceiptText className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="space-y-3" aria-label="Memuat daftar jurnal">
            {[0, 1, 2].map((i) => (
              <div key={i} className="animate-pulse rounded-xl border border-border bg-card p-4">
                <div className="mb-2 h-4 w-2/3 rounded bg-muted" />
                <div className="h-3 w-1/3 rounded bg-muted" />
                <div className="mt-3 h-4 w-1/4 rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <ReceiptText className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">Tidak ada jurnal ditemukan</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredEntries.map((entry) => (
              <article
                key={entry.id}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Link
                      to={`/finance/journal/${entry.id}`}
                      title="Lihat Detail"
                      aria-label={`Lihat ${entry.entryNumber}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Eye className="h-4 w-4" />
                    </Link>
                    {entry.status === 'draft' && canManage && (
                      <button
                        type="button"
                        title="Hapus"
                        aria-label={`Hapus ${entry.entryNumber}`}
                        onClick={() => setDeleteTarget(entry)}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                    <Link
                      to={`/finance/journal/${entry.id}`}
                      className="truncate font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                    >
                      {entry.entryNumber}
                    </Link>
                  </div>
                  <JournalStatusBadge status={entry.status} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-xs text-muted-foreground">Debit</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {formatCurrency(calculateTotalDebit(entry))}
                    </span>
                  </div>
                  <div className="flex shrink-0 flex-col text-right">
                    <span className="text-xs text-muted-foreground">Credit</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {formatCurrency(calculateTotalCredit(entry))}
                    </span>
                  </div>
                </div>
                <p className="truncate text-sm text-muted-foreground" title={entry.description}>
                  {entry.description}
                </p>
                <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                  {[formatDateDDMMYYYY(entry.entryDate), entry.entryType === 'manual' ? 'Manual' : 'Auto'].join(
                    ' · ',
                  )}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>

      {!isLoading && filteredEntries.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <RowsPerPageSelect
            value={limit}
            options={[10, 20, 50, 100]}
            onChange={(value) => {
              setLimit(value as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan {filteredEntries.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{pagination.total}</span>{' '}
            jurnal
            <span className="ml-2">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page <= 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`ellipsis-${i}`} className="px-1 text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    type="button"
                    variant={n === pagination.page ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </Button>
                ),
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(page + 1)}
              disabled={page >= pagination.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Jurnal?</DialogTitle>
            <DialogDescription>
              Jurnal {deleteTarget?.entryNumber} akan dihapus permanen. Tindakan ini tidak dapat
              dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Hapus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
