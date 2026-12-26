import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Plus } from 'lucide-react';
import { BreadcrumbHeader, FilterToolbar, StatusDot, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { api } from '../../services/api';
import { inventoryService } from '../../services/inventory.service';
import type { StockTransfer } from '../../services/inventory.service';

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'off' | 'bad'> = {
  completed: 'ok',
  received: 'ok',
  sent: 'warn',
  pending: 'off',
  cancelled: 'bad',
};

const STATUS_LABEL: Record<string, string> = {
  completed: 'Selesai',
  received: 'Diterima',
  sent: 'Dikirim',
  pending: 'Menunggu',
  cancelled: 'Dibatalkan',
};

const statusBadge = (status: string) => (
  <StatusDot tone={STATUS_TONE[status] || 'off'}>{STATUS_LABEL[status] || status}</StatusDot>
);

export default function MutasiList() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [search, setSearch] = useState('');

  const { data: branches = [] } = useQuery({
    queryKey: ['branches'],
    queryFn: async () => {
      const res = await api.get('/branches');
      return res.data.data || res.data;
    },
  });

  const { data: result = { data: [], meta: { total: 0, page: 1, totalPages: 0 } }, isLoading } =
    useQuery({
      queryKey: ['mutasi-docs', page, limit],
      queryFn: () => inventoryService.getMutasi({ page, limit }),
    });

  const docs = result.data.filter((d) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      d.transferNumber.toLowerCase().includes(q) ||
      (d.fromWarehouse?.name || '').toLowerCase().includes(q) ||
      (d.toWarehouse?.name || '').toLowerCase().includes(q) ||
      (d.fromBranch?.name || '').toLowerCase().includes(q) ||
      (d.toBranch?.name || '').toLowerCase().includes(q)
    );
  });

  const branchName = (id: string | null | undefined) =>
    id ? (branches as any[]).find((b: any) => b.id === id)?.name || '-' : null;

  const meta = result.meta || { total: 0, page: 1, totalPages: 1 };
  const totalPages = Math.max(1, meta.totalPages || 1);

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

  const columns: Column<StockTransfer>[] = [
    {
      key: 'transferNumber',
      header: 'No. mutasi',
      stickyLeft: true,
      cell: (doc) => (
        <span className="text-sm font-medium text-primary-600 dark:text-primary-400 whitespace-nowrap">
          {doc.transferNumber}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Tanggal',
      cell: (doc) => (
        <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">
          {new Date(doc.createdAt).toLocaleDateString('id-ID')}
        </span>
      ),
    },
    {
      key: 'from',
      header: 'Dari',
      cell: (doc) => (
        <>
          <div className="font-medium text-sm text-gray-800 dark:text-gray-200 whitespace-nowrap">
            {doc.fromWarehouse?.name || '-'}
          </div>
          <div className="text-xs text-gray-400 dark:text-gray-500">
            {branchName(doc.fromBranchId) || 'Gudang pusat'}
          </div>
        </>
      ),
    },
    {
      key: 'to',
      header: 'Ke',
      cell: (doc) => (
        <>
          <div className="font-medium text-sm text-gray-800 dark:text-gray-200 whitespace-nowrap">
            {doc.toWarehouse?.name || '-'}
          </div>
          <div className="text-xs text-gray-400 dark:text-gray-500">
            {branchName(doc.toBranchId) || 'Gudang pusat'}
          </div>
        </>
      ),
    },
    {
      key: 'items',
      header: 'Produk',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (doc) => (
        <div className="inline-flex items-center gap-1 text-sm text-gray-700 dark:text-gray-300 whitespace-nowrap">
          <ArrowRightLeft className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
          {doc.items.length}
        </div>
      ),
    },
    {
      key: 'picName',
      header: 'Petugas',
      cell: (doc) => <span className="text-sm text-gray-600 dark:text-gray-400">{doc.picName || '-'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (doc) => statusBadge(doc.status),
    },
  ];

  const emptyMessage = search.trim() ? 'Tidak ada dokumen yang cocok dengan pencarian.' : 'Belum ada dokumen mutasi.';

  return (
    <div className="w-full space-y-4">
      <BreadcrumbHeader
        title="Mutasi Stok"
        subtitle="Riwayat pemindahan barang antara gudang pusat dan outlet"
      >
        <Button onClick={() => navigate('/inventory/mutasi/new')}>
          <Plus className="w-4 h-4 mr-2" />
          Buat Mutasi
        </Button>
      </BreadcrumbHeader>

      {/* ── Toolbar: search inline + filter popup (IGDERP-110) ── */}
      <FilterToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Cari no. mutasi, outlet, atau gudang..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {}}
      />

      {/* ── Documents table ── */}
      <div className="hidden lg:block">
        <DataTable
          columns={columns}
          data={docs}
          keyExtractor={(doc: StockTransfer) => doc.id}
          emptyMessage={emptyMessage}
          scrollHeightClass="max-h-[68vh]"
          onRowClick={(doc: StockTransfer) => navigate(`/inventory/mutasi/${doc.id}`)}
        />
      </div>

      <MobileRecordCards
        data={docs}
        keyExtractor={(doc: StockTransfer) => doc.id}
        isLoading={isLoading}
        emptyMessage={emptyMessage}
        emptyIcon={<ArrowRightLeft className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(doc) => (
          <MobileRecordCard
            icon={<ArrowRightLeft className="h-5 w-5" />}
            title={doc.transferNumber}
            subtitle={new Date(doc.createdAt).toLocaleDateString('id-ID')}
            status={statusBadge(doc.status)}
            meta={[
              { label: 'Dari', value: `${doc.fromWarehouse?.name || '-'} (${branchName(doc.fromBranchId) || 'Gudang pusat'})` },
              { label: 'Ke', value: `${doc.toWarehouse?.name || '-'} (${branchName(doc.toBranchId) || 'Gudang pusat'})` },
              { label: 'Produk', value: doc.items.length },
              { label: 'Petugas', value: doc.picName || '-' },
            ]}
            actions={
              <Link
                to={`/inventory/mutasi/${doc.id}`}
                className="inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                Lihat Detail
              </Link>
            }
            footer={formatDateTimeId(doc.createdAt)}
          />
        )}
      />

      {/* ── Pagination ── */}
      {docs.length > 0 && (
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
            Total <span className="font-medium tabular-nums">{meta.total}</span> dokumen
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {meta.page} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(meta.page, totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === meta.page ? 'default' : 'outline'}
                    size="sm"
                    className={n === meta.page ? 'bg-primary text-white' : ''}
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
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
