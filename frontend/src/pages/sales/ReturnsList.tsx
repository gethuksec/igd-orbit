import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, FileX2 } from 'lucide-react';
import { salesService } from '../../services/sales.service';
import {
  BreadcrumbHeader,
  StatusDot,
  FilterToolbar,
  DataTable,
  RowsPerPageSelect,
} from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';

const SETTLEMENT_TONE: Record<string, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' }> = {
  cash: { label: 'Tunai', tone: 'ok' },
  exchange: { label: 'Tukar Barang', tone: 'warn' },
  deposit: { label: 'Deposit', tone: 'warn' },
};

/**
 * Retur Penjualan — read-only list.
 * Retur dibuat dari Riwayat Penjualan (aksi Retur pada transaksi Selesai).
 * Tidak ada tombol buat di halaman ini.
 */
export default function ReturnsList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data, isLoading, error } = useQuery({
    queryKey: ['sales-returns', page, limit, searchTerm],
    queryFn: () =>
      salesService.getReturns({
        page,
        limit,
        search: searchTerm || undefined,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm]);

  const returns = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount || 0);

  const badge = (type: string) => {
    const s = SETTLEMENT_TONE[type] || SETTLEMENT_TONE.cash;
    return <StatusDot tone={s.tone}>{s.label}</StatusDot>;
  };

  const getPageNumbers = (current: number, totalPages: number): (number | '...')[] => {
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
  };

  const columns: Column<any>[] = [
    {
      key: 'returnNumber',
      header: 'No. retur',
      stickyLeft: true,
      cell: (r) => (
        <span className="text-sm font-medium text-primary-600 dark:text-primary-400">
          {r.returnNumber}
        </span>
      ),
    },
    {
      key: 'transactionNumber',
      header: 'No. faktur',
      cell: (r) => (
        <span className="whitespace-nowrap text-sm font-medium text-gray-900 dark:text-gray-100">
          {r.transaction?.transactionNumber || '-'}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Tanggal',
      cell: (r) => (
        <span className="whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
          {r.createdAt ? new Date(r.createdAt).toLocaleDateString('id-ID') : '-'}
        </span>
      ),
    },
    {
      key: 'customer',
      header: 'Pelanggan',
      cell: (r) => (
        <span className="whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
          {r.customer?.name || '-'}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Alasan',
      cell: (r) => (
        <span className="block max-w-[200px] truncate text-sm text-gray-900 dark:text-gray-100" title={r.reason}>
          {r.reason}
        </span>
      ),
    },
    {
      key: 'settlementType',
      header: 'Penyelesaian',
      cell: (r) => (
        <>
          {badge(r.settlementType)}
          {r.refundMethod && (
            <div className="mt-0.5 text-[11px] capitalize text-muted-foreground">
              via {String(r.refundMethod).replace('-', ' ')}
            </div>
          )}
        </>
      ),
    },
    {
      key: 'coa',
      header: 'Akun',
      cell: (r) => (
        <span className="whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
          {r.coa ? `${r.coa.code} — ${r.coa.name}` : '-'}
        </span>
      ),
    },
    {
      key: 'refundAmount',
      header: 'Total',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (r) => (
        <span className="whitespace-nowrap text-right text-sm font-medium tabular-nums text-primary-600 dark:text-primary-400">
          {formatCurrency(r.refundAmount)}
        </span>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Retur Penjualan"
        subtitle="Daftar retur penjualan"
      />

      <div className="bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-xl px-4 py-3 text-sm text-red-800 dark:text-red-200 flex gap-2">
        <span>ℹ️</span>
        <span>
          <b>Retur dibuat dari Riwayat Penjualan</b> — pilih aksi "Retur" pada transaksi
          berstatus Selesai. Halaman ini hanya menampilkan daftar retur (tanpa tombol buat).
        </span>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || 'Terjadi kesalahan'}
          </p>
        </div>
      )}

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nomor retur, nomor faktur, atau pelanggan..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {
          setSearchTerm('');
          setPage(1);
        }}
      />

      <DataTable
        actionsPosition="left"
        columns={columns}
        data={returns}
        keyExtractor={(r) => r.id}
        isLoading={isLoading}
        emptyMessage="Belum ada retur"
        emptyIcon={<FileX2 className="w-16 h-16" />}
        scrollHeightClass="max-h-[68vh]"
        actions={(r) => (
          <div className="flex items-center gap-2">
            {r.transactionId && (
              <Link
                to={`/sales/transactions/${r.transactionId}`}
                title="Lihat Detail Transaksi"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="h-4 w-4" />
              </Link>
            )}
          </div>
        )}
      />

      {!isLoading && returns.length > 0 && (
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
            Menampilkan {returns.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> retur
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === pagination.page ? 'default' : 'outline'}
                    size="sm"
                    className={n === pagination.page ? 'bg-primary text-white' : ''}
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
              onClick={() => setPage(page + 1)}
              disabled={page >= pagination.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
