import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Package,
  ArrowUp,
  ArrowDown,
  ArrowRightLeft,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { BreadcrumbHeader, FilterToolbar, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { inventoryService } from '../../services/inventory.service';
import { useBranchFilter } from '@/components/branch/BranchFilter';

export default function StockMovementHistory() {
  const [searchTerm, setSearchTerm] = useState('');
  // IGDERP-90: global mode (product optional) vs detail mode (barcode/name required)
  const [mode, setMode] = useState<'global' | 'detail'>('global');
  const [selectedMovementType, setSelectedMovementType] = useState<string>('ALL');
  const [selectedReferenceType, setSelectedReferenceType] = useState<string>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [
      'inventory-movements',
      page,
      limit,
      searchTerm,
      mode,
      selectedMovementType,
      selectedReferenceType,
      startDate,
      endDate,
      branchId,
    ],
    // Detail mode requires a product query; global mode lists everything
    enabled: mode === 'global' || searchTerm.trim().length > 0,
    queryFn: () =>
      inventoryService.getStockMovementHistory({
        page,
        limit,
        branchId: branchId || undefined,
        movementType: selectedMovementType !== 'ALL' ? selectedMovementType : undefined,
        referenceType: selectedReferenceType !== 'ALL' ? selectedReferenceType : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        search: searchTerm.trim() || undefined,
      }),
  });


  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, selectedMovementType, selectedReferenceType, startDate, endDate, refetch]);

  const movements = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const getMovementIcon = (type: string) => {
    switch (type) {
      case 'IN':
        return <ArrowUp className="w-4 h-4 text-green-600 dark:text-green-400" />;
      case 'OUT':
        return <ArrowDown className="w-4 h-4 text-red-600 dark:text-red-400" />;
      case 'TRANSFER':
        return <ArrowRightLeft className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'ADJUSTMENT':
        return <Package className="w-4 h-4 text-yellow-600 dark:text-yellow-400" />;
      default:
        return <Package className="w-4 h-4 text-gray-600 dark:text-gray-400" />;
    }
  };

  const getReferenceLink = (referenceType: string, referenceId: string | null, notes: string | null) => {
    // For SERVICE, parse service order ID from notes
    if (referenceType === 'SERVICE' && !referenceId && notes) {
      // Notes format: "Parts used for service SRV-20241120-000001 (ID: uuid) - Internal"
      const match = notes.match(/\(ID:\s*([a-f0-9-]+)\)/i);
      if (match && match[1]) {
        return `/service-orders/${match[1]}`;
      }
    }

    if (!referenceId) return null;

    switch (referenceType) {
      case 'SALE':
      case 'SALES_TRANSACTION':
      case 'VOID':
        return `/sales/transactions/${referenceId}`;
      case 'SERVICE_ORDER':
      case 'SERVICE':
        return `/service-orders/${referenceId}`;
      case 'TRANSFER':
        return `/inventory/transfer/${referenceId}`;
      case 'OPNAME':
        return `/inventory/opname/${referenceId}`;
      default:
        return null;
    }
  };

  const getDisplayNotes = (referenceType: string, notes: string | null, referenceId: string | null) => {
    // For SALE, if notes is empty, show default message in English
    if (referenceType === 'SALE' && !notes && referenceId) {
      return `Sale transaction #${referenceId.substring(0, 8)}...`;
    }
    return notes || '-';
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
      key: 'createdAt',
      header: 'Tanggal',
      cell: (movement) => (
        <>
          <div className="text-sm text-gray-900 dark:text-gray-100">
            {new Date(movement.createdAt).toLocaleDateString('id-ID', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            })}
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {new Date(movement.createdAt).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
        </>
      ),
    },
    {
      key: 'product',
      header: 'Produk',
      stickyLeft: true,
      cell: (movement) => (
        <>
          <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {movement.product?.name || '-'}
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400">SKU: {movement.product?.sku || '-'}</div>
        </>
      ),
    },
    {
      key: 'branch',
      header: 'Cabang',
      cell: (movement) => <div className="text-sm text-gray-900 dark:text-gray-100 whitespace-nowrap">{movement.branch?.name || '-'}</div>,
    },
    {
      key: 'warehouse',
      header: 'Gudang',
      cell: (movement) => <div className="text-sm text-gray-900 dark:text-gray-100 whitespace-nowrap">{movement.warehouse?.name || '-'}</div>,
    },
    {
      key: 'movementType',
      header: 'Tipe',
      cell: (movement) => (
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground whitespace-nowrap">
          {getMovementIcon(movement.movementType)}
          {movement.movementType}
        </span>
      ),
    },
    {
      key: 'quantityBefore',
      header: 'Sebelum',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (movement) => (
        <div className="text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 whitespace-nowrap">
          {movement.quantityBefore || 0}
        </div>
      ),
    },
    {
      key: 'quantityChange',
      header: 'Perubahan',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (movement) => (
        <div
          className={`text-sm font-medium tabular-nums flex items-center justify-end gap-1 whitespace-nowrap ${
            movement.quantityChange > 0
              ? 'text-green-600 dark:text-green-400'
              : movement.quantityChange < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-gray-900 dark:text-gray-100'
          }`}
        >
          {movement.quantityChange > 0 ? (
            <TrendingUp className="w-4 h-4" />
          ) : movement.quantityChange < 0 ? (
            <TrendingDown className="w-4 h-4" />
          ) : null}
          {movement.quantityChange > 0 ? '+' : ''}
          {movement.quantityChange}
        </div>
      ),
    },
    {
      key: 'quantityAfter',
      header: 'Sesudah',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (movement) => (
        <div className="text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 whitespace-nowrap">
          {movement.quantityAfter || 0}
        </div>
      ),
    },
    {
      key: 'reference',
      header: 'Referensi',
      cell: (movement) => {
        const referenceLink = getReferenceLink(movement.referenceType, movement.referenceId, movement.notes);
        return referenceLink ? (
          <Link
            to={referenceLink}
            className="text-sm text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 hover:underline"
          >
            {movement.referenceType}
          </Link>
        ) : (
          <span className="text-sm text-gray-500 dark:text-gray-400">{movement.referenceType || '-'}</span>
        );
      },
    },
    {
      key: 'notes',
      header: 'Catatan',
      cell: (movement) => {
        const displayNotes = getDisplayNotes(movement.referenceType, movement.notes, movement.referenceId);
        return (
          <div className="text-sm text-gray-900 dark:text-gray-100 max-w-xs truncate" title={displayNotes}>
            {displayNotes}
          </div>
        );
      },
    },
  ];

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Riwayat Perpindahan Stok" subtitle="Lihat semua perpindahan stok produk" />

      {/* Error Message */}
      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || 'Terjadi kesalahan'}</p>
        </div>
      )}

      {/* IGDERP-90 mode toggle: global (no product required) vs detail (barcode + name required) */}
      <div className="flex flex-wrap items-center gap-2 px-1">
        <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-0.5 text-sm">
          {(['global', 'detail'] as const).map((m) => (
            <button
              key={m}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                mode === m ? 'bg-primary-500 text-white shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-foreground'
              }`}
              onClick={() => {
                setMode(m);
                setPage(1);
              }}
            >
              {m === 'global' ? 'Global' : 'Detail'}
            </button>
          ))}
        </div>
        {mode === 'detail' && !searchTerm.trim() && (
          <span className="text-xs text-muted-foreground">
            Wajib isi barcode / nama produk untuk mode detail.
          </span>
        )}
      </div>

      {/* Toolbar: search inline + branch inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={
          mode === 'detail' ? 'Wajib: barcode / nama produk...' : 'Cari produk / SKU / barcode... (opsional)'
        }
        branchFilter={{ value: branchId, onChange: setBranchId, allowAll: true }}
        branchScope="sales"
        fields={[
          {
            key: 'movementType',
            label: 'Tipe',
            type: 'select',
            options: [
              { value: 'IN', label: 'Masuk (IN)' },
              { value: 'OUT', label: 'Keluar (OUT)' },
              { value: 'TRANSFER', label: 'Transfer' },
              { value: 'ADJUSTMENT', label: 'Penyesuaian' },
            ],
          },
          {
            key: 'referenceType',
            label: 'Referensi',
            type: 'select',
            options: [
              { value: 'SALE', label: 'Penjualan' },
              { value: 'SERVICE', label: 'Service' },
              { value: 'TRANSFER', label: 'Transfer' },
              { value: 'OPNAME', label: 'Opname' },
              { value: 'ADJUSTMENT', label: 'Penyesuaian' },
            ],
          },
          {
            key: 'date',
            label: 'Tanggal',
            type: 'date-range',
          },
        ]}
        values={{
          movementType: selectedMovementType === 'ALL' ? '' : selectedMovementType,
          referenceType: selectedReferenceType === 'ALL' ? '' : selectedReferenceType,
          dateFrom: startDate,
          dateTo: endDate,
        }}
        onFieldChange={(key, v) => {
          if (key === 'movementType') {
            setSelectedMovementType(v || 'ALL');
            setPage(1);
          } else if (key === 'referenceType') {
            setSelectedReferenceType(v || 'ALL');
            setPage(1);
          } else if (key === 'dateFrom') {
            setStartDate(v);
            setPage(1);
          } else if (key === 'dateTo') {
            setEndDate(v);
            setPage(1);
          }
        }}
        onReset={() => {
          setSelectedMovementType('ALL');
          setSelectedReferenceType('ALL');
          setStartDate('');
          setEndDate('');
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
        <DataTable
          columns={columns}
          data={movements}
          keyExtractor={(movement: any) => movement.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada perpindahan ditemukan"
          emptyIcon={<Package className="w-16 h-16" />}
          scrollHeightClass="max-h-[68vh]"
        />
      </div>

      <MobileRecordCards
        data={movements}
        keyExtractor={(movement: any) => movement.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada perpindahan ditemukan"
        emptyIcon={<Package className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(movement: any) => {
          const referenceLink = getReferenceLink(
            movement.referenceType,
            movement.referenceId,
            movement.notes,
          );
          const displayNotes = getDisplayNotes(
            movement.referenceType,
            movement.notes,
            movement.referenceId,
          );
          return (
            <MobileRecordCard
              icon={getMovementIcon(movement.movementType)}
              title={movement.product?.name || '-'}
              subtitle={`SKU: ${movement.product?.sku || '-'}`}
              status={
                <span className="text-xs font-medium text-muted-foreground">
                  {movement.movementType}
                </span>
              }
              meta={[
                {
                  label: 'Cabang / Gudang',
                  value: `${movement.branch?.name || '-'} / ${movement.warehouse?.name || '-'}`,
                },
                {
                  label: 'Perubahan',
                  value: (
                    <span
                      className={
                        movement.quantityChange > 0
                          ? 'text-green-600 dark:text-green-400'
                          : movement.quantityChange < 0
                            ? 'text-red-600 dark:text-red-400'
                            : undefined
                      }
                    >
                      {movement.quantityChange > 0 ? '+' : ''}
                      {movement.quantityChange}
                    </span>
                  ),
                },
                {
                  label: 'Stok',
                  value: `${movement.quantityBefore || 0} → ${movement.quantityAfter || 0}`,
                },
                { label: 'Catatan', value: displayNotes },
              ]}
              actions={
                referenceLink ? (
                  <Link
                    to={referenceLink}
                    className="inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium text-primary-600 transition-colors hover:bg-muted dark:text-primary-400"
                  >
                    Lihat {movement.referenceType}
                  </Link>
                ) : undefined
              }
              footer={formatDateTimeId(movement.createdAt)}
            />
          );
        }}
      />

      {/* Pagination */}
      {!isLoading && movements.length > 0 && (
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
            Menampilkan {movements.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> perpindahan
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
