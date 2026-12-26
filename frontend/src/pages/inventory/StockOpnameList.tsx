import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Eye,
  Loader2,
  ClipboardCheck,
  CheckCircle,
  Clock,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { BreadcrumbHeader, FilterToolbar, StatCard, StatusDot, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { inventoryService } from '../../services/inventory.service';
import type { StockOpname } from '../../services/inventory.service';
import StockOpnameStartModal from './StockOpnameStartModal';
import { useBranchFilter } from '@/components/branch/BranchFilter';

export default function StockOpnameList() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });
  const queryClient = useQueryClient();

  const cancelMutation = useMutation({
    mutationFn: (id: string) => inventoryService.cancelOpname(id),
    onSuccess: () => {
      toast.success('Opname dibatalkan — outlet bebas untuk opname baru');
      queryClient.invalidateQueries({ queryKey: ['inventory-opnames'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal membatalkan opname');
      queryClient.invalidateQueries({ queryKey: ['inventory-opnames'] });
    },
  });

  const { data: opnames, isLoading, error, refetch } = useQuery({
    queryKey: ['inventory-opnames', searchTerm, selectedStatus, branchId, dateFrom, dateTo],
    queryFn: () =>
      inventoryService.getOpnames({
        branchId: branchId || undefined,
        status: selectedStatus !== 'ALL' ? selectedStatus : undefined,
        startDate: dateFrom || undefined,
        endDate: dateTo || undefined,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, selectedStatus, dateFrom, dateTo, refetch]);

  const filteredOpnames = (opnames || []).filter((opname: StockOpname) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      opname.opnameNumber.toLowerCase().includes(search) ||
      opname.branch?.name.toLowerCase().includes(search)
    );
  });

  const getStatusTone = (status: string): 'ok' | 'warn' | 'off' | 'bad' => {
    switch (status) {
      case 'draft':
        return 'off';
      case 'counting':
        return 'warn';
      case 'completed':
      case 'approved':
        return 'ok';
      case 'cancelled':
        return 'bad';
      default:
        return 'off';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'draft':
        return 'Draft';
      case 'counting':
        return 'Sedang Dihitung';
      case 'completed':
        return 'Selesai';
      case 'approved':
        return 'Disetujui';
      case 'cancelled':
        return 'Dibatalkan';
      default:
        return status;
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const statusCounts = {
    draft: filteredOpnames.filter((o: StockOpname) => o.status === 'draft').length,
    counting: filteredOpnames.filter((o: StockOpname) => o.status === 'counting').length,
    completed: filteredOpnames.filter((o: StockOpname) => o.status === 'completed').length,
    approved: filteredOpnames.filter((o: StockOpname) => o.status === 'approved').length,
  };

  const totalPages = Math.max(1, Math.ceil(filteredOpnames.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedOpnames = filteredOpnames.slice((currentPage - 1) * limit, currentPage * limit);

  const getPageNumbers = (current: number, total: number): (number | '...')[] => {
    if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = new Set<number>([1, current - 1, current, current + 1, total]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
    const result: (number | '...')[] = [];
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) result.push('...');
      result.push(p);
      prev = p;
    }
    return result;
  };

  const columns: Column<StockOpname>[] = [
    {
      key: 'opnameNumber',
      header: 'Nomor opname',
      stickyLeft: true,
      cell: (opname) => (
        <>
          <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">{opname.opnameNumber}</div>
          {opname.code && (
            <div className="text-[11px] font-mono text-gray-500 dark:text-gray-400">Kode: {opname.code}</div>
          )}
        </>
      ),
    },
    {
      key: 'branch',
      header: 'Cabang',
      cell: (opname) => <div className="text-sm text-gray-900 dark:text-gray-100 whitespace-nowrap">{opname.branch?.name || '-'}</div>,
    },
    {
      key: 'opnameDate',
      header: 'Tanggal',
      cell: (opname) => (
        <div className="text-sm text-gray-900 dark:text-gray-100 whitespace-nowrap">
          {new Date(opname.opnameDate).toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (opname) => (
        <StatusDot tone={getStatusTone(opname.status)}>{getStatusLabel(opname.status)}</StatusDot>
      ),
    },
    {
      key: 'items',
      header: 'Total item',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (opname) => {
        const countedItems = opname.items.filter((item) => item.physicalQuantity !== null).length;
        const totalItems = opname.items.length;
        return (
          <div className="whitespace-nowrap">
            <div className="text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100">
              {countedItems} / {totalItems}
            </div>
            {opname.status === 'counting' && (
              <>
                <div className="w-20 h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden ml-auto mt-1">
                  <div
                    className="h-full bg-blue-500 rounded-full"
                    style={{
                      width: `${totalItems > 0 ? Math.round((countedItems / totalItems) * 100) : 0}%`,
                    }}
                  />
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  {Math.round((countedItems / totalItems) * 100)}% selesai
                </div>
              </>
            )}
          </div>
        );
      },
    },
    {
      key: 'discrepancy',
      header: 'Nilai discrepancy',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (opname) => {
        const totalDiscrepancyValue = opname.totalDiscrepancyValue
          ? typeof opname.totalDiscrepancyValue === 'string'
            ? parseFloat(opname.totalDiscrepancyValue)
            : Number(opname.totalDiscrepancyValue)
          : null;
        return totalDiscrepancyValue === null ? (
          <span className="text-sm font-medium text-gray-300 dark:text-gray-600">—</span>
        ) : (
          <div
            className={`text-sm font-medium tabular-nums whitespace-nowrap ${
              totalDiscrepancyValue > 0
                ? 'text-green-600 dark:text-green-400'
                : totalDiscrepancyValue < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-gray-900 dark:text-gray-100'
            }`}
          >
            {formatCurrency(Math.abs(totalDiscrepancyValue))}
          </div>
        );
      },
    },
  ];

  const renderOpnameActions = (opname: StockOpname) => (
    <>
      {opname.status === 'counting' ? (
        <Link
          to={`/inventory/opname/${opname.id}/count`}
          title="Lanjutkan"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ClipboardCheck className="h-4 w-4" />
        </Link>
      ) : (
        <Link
          to={`/inventory/opname/${opname.id}`}
          title="Detail"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Eye className="h-4 w-4" />
        </Link>
      )}
      {(opname.status === 'draft' ||
        opname.status === 'counting' ||
        opname.status === 'completed') && (
        <button
          type="button"
          title="Batalkan opname"
          onClick={(e) => {
            e.stopPropagation();
            if (
              confirm(
                `Yakin ingin membatalkan opname ${opname.opnameNumber}? Hasil perhitungan yang sudah masuk tetap tersimpan sebagai riwayat, tapi sesi ini berakhir dan stok tidak berubah.`,
              )
            ) {
              cancelMutation.mutate(opname.id);
            }
          }}
          disabled={cancelMutation.isPending}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50"
        >
          <XCircle className="h-4 w-4" />
        </button>
      )}
    </>
  );

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Stock Opname" subtitle="Kelola stock opname dan audit stok">
        <Button onClick={() => setStartOpen(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Mulai Opname
        </Button>
      </BreadcrumbHeader>
      <StockOpnameStartModal open={startOpen} onClose={() => setStartOpen(false)} />

      {/* IGDERP-234 (OP2): join a counting session via its short code */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const code = joinCode.trim();
          if (!code) return;
          setJoining(true);
          setJoinError(null);
          try {
            const session = await inventoryService.getOpnameByCode(code);
            navigate(`/inventory/opname/${session.id}/count`);
          } catch {
            setJoinError(`Kode "${code}" tidak ditemukan. Periksa kembali kode sesi dari koordinator.`);
          } finally {
            setJoining(false);
          }
        }}
        className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-3 flex flex-wrap items-center gap-2"
      >
        <span className="text-sm font-bold text-gray-900 dark:text-gray-100 px-1">Gabung sesi hitung</span>
        <input
          data-caps="off"
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
          placeholder="Kode sesi, mis. OPN-7K2QD"
          className="rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm font-mono uppercase outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
        />
        <Button type="submit" disabled={joining || !joinCode.trim()}>
          {joining ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ClipboardCheck className="w-4 h-4 mr-2" />}
          Gabung
        </Button>
        {joinError && <span className="text-xs font-medium text-red-600 dark:text-red-400">{joinError}</span>}
      </form>

      {/* Error Message */}
      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || 'Terjadi kesalahan'}</p>
        </div>
      )}

      {/* Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard icon={<Clock className="h-5 w-5" />} label="Draft" value={statusCounts.draft} />
        <StatCard icon={<ClipboardCheck className="h-5 w-5" />} label="Sedang Dihitung" value={statusCounts.counting} />
        <StatCard icon={<AlertTriangle className="h-5 w-5" />} label="Selesai" value={statusCounts.completed} />
        <StatCard icon={<CheckCircle className="h-5 w-5" />} label="Disetujui" value={statusCounts.approved} />
      </div>

      {/* Toolbar: search inline + branch inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(v) => { setSearchTerm(v); setPage(1); }}
        searchPlaceholder="Cari nomor opname, cabang..."
        branchFilter={{ value: branchId, onChange: (v) => { setBranchId(v); setPage(1); }, allowAll: true }}
        branchScope="sales"
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'counting', label: 'Sedang Dihitung' },
              { value: 'completed', label: 'Selesai' },
              { value: 'approved', label: 'Disetujui' },
              { value: 'cancelled', label: 'Dibatalkan' },
            ],
          },
          {
            key: 'opnameDate',
            label: 'Tanggal Opname',
            type: 'date-range',
          },
        ]}
        values={{
          status: selectedStatus === 'ALL' ? '' : selectedStatus,
          opnameDateFrom: dateFrom,
          opnameDateTo: dateTo,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setSelectedStatus(v || 'ALL');
          } else if (key === 'opnameDateFrom') {
            setDateFrom(v || '');
          } else if (key === 'opnameDateTo') {
            setDateTo(v || '');
          }
          setPage(1);
        }}
        onReset={() => {
          setSelectedStatus('ALL');
          setDateFrom('');
          setDateTo('');
          setPage(1);
        }}
      />

      {/* Opnames Table */}
      {!isLoading && filteredOpnames.length === 0 ? (
        <div className="hidden lg:block bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <div className="flex flex-col items-center gap-4">
            <div className="p-4 bg-gray-100 dark:bg-gray-800 rounded-full">
              <ClipboardCheck className="w-16 h-16 text-gray-400 dark:text-gray-500" />
            </div>
            <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">Tidak ada opname ditemukan</p>
            <button
              onClick={() => setStartOpen(true)}
              className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
            >
              Mulai Opname Baru
            </button>
          </div>
        </div>
      ) : (
        <div className="hidden lg:block">
          <DataTable
            actionsPosition="left"
            columns={columns}
            data={paginatedOpnames}
            keyExtractor={(opname) => opname.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada opname ditemukan"
            emptyIcon={<ClipboardCheck className="w-16 h-16" />}
            scrollHeightClass="max-h-[68vh]"
            onRowClick={(opname) => navigate(`/inventory/opname/${opname.id}`)}
            actions={renderOpnameActions}
          />
        </div>
      )}

      <MobileRecordCards
        data={paginatedOpnames}
        keyExtractor={(opname) => opname.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada opname ditemukan"
        emptyIcon={<ClipboardCheck className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(opname) => {
          const countedItems = opname.items.filter((item) => item.physicalQuantity !== null).length;
          const totalItems = opname.items.length;
          const totalDiscrepancyValue = opname.totalDiscrepancyValue
            ? typeof opname.totalDiscrepancyValue === 'string'
              ? parseFloat(opname.totalDiscrepancyValue)
              : Number(opname.totalDiscrepancyValue)
            : null;
          return (
            <MobileRecordCard
              icon={<ClipboardCheck className="h-5 w-5" />}
              title={
                <Link to={`/inventory/opname/${opname.id}`} className="hover:underline">
                  {opname.opnameNumber}
                </Link>
              }
              subtitle={opname.code ? `Kode: ${opname.code}` : opname.branch?.name || undefined}
              status={<StatusDot tone={getStatusTone(opname.status)}>{getStatusLabel(opname.status)}</StatusDot>}
              meta={[
                { label: 'Cabang', value: opname.branch?.name || '-' },
                {
                  label: 'Tanggal',
                  value: new Date(opname.opnameDate).toLocaleDateString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  }),
                },
                { label: 'Total item', value: `${countedItems} / ${totalItems}` },
                {
                  label: 'Nilai discrepancy',
                  value: totalDiscrepancyValue === null ? '—' : formatCurrency(Math.abs(totalDiscrepancyValue)),
                },
              ]}
              actions={renderOpnameActions(opname)}
              footer={formatDateTimeId(opname.updatedAt)}
            />
          );
        }}
      />

      {!isLoading && filteredOpnames.length > 0 && (
        <div className="bg-white dark:bg-gray-900 px-4 sm:px-6 py-4 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <RowsPerPageSelect
            value={limit}
            options={[10, 20, 50, 100]}
            onChange={(v) => {
              setLimit(v as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-center text-sm text-gray-700 dark:text-gray-300 sm:text-left">
            Menampilkan {paginatedOpnames.length} dari{' '}
            <span className="font-medium tabular-nums">{filteredOpnames.length}</span> opname
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {currentPage} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(currentPage, totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === currentPage ? 'default' : 'outline'}
                    size="sm"
                    className={n === currentPage ? 'bg-primary text-white' : ''}
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </Button>
                ),
              )}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

