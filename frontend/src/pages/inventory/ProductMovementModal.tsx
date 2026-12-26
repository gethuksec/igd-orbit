import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUp, ArrowDown, ArrowRightLeft, Package } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { inventoryService } from '../../services/inventory.service';
import { FormSelect } from '@/components/ui/form-select';
import { DataTable, MobileRecordCard, MobileRecordCards, RowsPerPageSelect } from '@/components/shared';
import type { Column } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';

interface Props {
  product: { id: string; name?: string; sku?: string } | null;
  open: boolean;
  onClose: () => void;
}

function typeBadge(type: string) {
  switch (type) {
    case 'IN':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-300">
          <ArrowUp className="w-3 h-3" /> Masuk
        </span>
      );
    case 'OUT':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-300">
          <ArrowDown className="w-3 h-3" /> Keluar
        </span>
      );
    case 'TRANSFER':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-300">
          <ArrowRightLeft className="w-3 h-3" /> Transfer
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-yellow-700 dark:text-yellow-300">
          <Package className="w-3 h-3" /> {type}
        </span>
      );
  }
}

// IGDERP-90: per-product movement history modal — opened from the stock list
// product cell. Replaces the dedicated movements page for day-to-day use.
export default function ProductMovementModal({ product, open, onClose }: Props) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 20 | 50 | 100>(10);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [movementType, setMovementType] = useState('');

  useEffect(() => {
    setPage(1);
  }, [product?.id]);

  const { data, isLoading } = useQuery({
    queryKey: ['product-movements', product?.id, page, pageSize, startDate, endDate, movementType],
    enabled: open && !!product?.id,
    queryFn: () =>
      inventoryService.getStockMovementHistory({
        productId: product!.id,
        page,
        limit: pageSize,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        movementType: movementType || undefined,
      }),
  });

  const movements = data?.data || [];
  const totalPages = data?.meta?.totalPages || 1;
  const total = data?.meta?.total || 0;

  const getPageNumbers = (current: number, totalPageCount: number): (number | '...')[] => {
    if (totalPageCount <= 5) return Array.from({ length: totalPageCount }, (_, i) => i + 1);
    const pages = new Set<number>([1, current - 1, current, current + 1, totalPageCount]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= totalPageCount).sort((a, b) => a - b);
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
      stickyLeft: true,
      frozenWidth: 130,
      cell: (m) => (
        <>
          <div className="text-sm text-gray-900 dark:text-gray-100">
            {new Date(m.createdAt).toLocaleDateString('id-ID', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            })}
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {new Date(m.createdAt).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
        </>
      ),
    },
    {
      key: 'movementType',
      header: 'Tipe',
      className: 'whitespace-nowrap',
      cell: (m) => typeBadge(m.movementType),
    },
    {
      key: 'warehouse',
      header: 'Gudang',
      cell: (m) => (
        <div className="text-sm text-muted-foreground whitespace-nowrap">
          {m.warehouse?.name || m.branch?.name || '-'}
        </div>
      ),
    },
    {
      key: 'quantityBefore',
      header: 'Stok Awal',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (m) => (
        <div className="text-sm tabular-nums text-foreground">{m.quantityBefore ?? '-'}</div>
      ),
    },
    {
      key: 'quantityChange',
      header: 'Perubahan',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (m) => (
        <div
          className={`text-sm font-semibold tabular-nums ${
            Number(m.quantityChange) < 0
              ? 'text-red-600 dark:text-red-400'
              : 'text-green-600 dark:text-green-400'
          }`}
        >
          {Number(m.quantityChange) > 0 ? '+' : ''}
          {m.quantityChange}
        </div>
      ),
    },
    {
      key: 'quantityAfter',
      header: 'Stok Akhir',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (m) => (
        <div className="text-sm tabular-nums text-foreground">{m.quantityAfter ?? '-'}</div>
      ),
    },
    {
      key: 'notes',
      header: 'Keterangan',
      className: 'whitespace-normal break-words min-w-[180px]',
      cell: (m) => (
        <div className="text-xs text-muted-foreground break-words">
          {m.notes || m.referenceType || '-'}
        </div>
      ),
    },
  ];

  const close = () => {
    setPage(1);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="w-[95vw] sm:w-[90vw] lg:w-[75vw] max-w-5xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-sm">
            Riwayat pergerakan — {product?.name || '-'}
            <span className="ml-2 font-normal text-muted-foreground">{product?.sku || ''}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label className="text-xs">Tipe</Label>
            <FormSelect
              value={movementType}
              onChange={(e) => {
                setMovementType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Semua</option>
              <option value="IN">Masuk</option>
              <option value="OUT">Keluar</option>
              <option value="TRANSFER">Transfer</option>
              <option value="ADJUSTMENT">Penyesuaian</option>
            </FormSelect>
          </div>
          <div>
            <Label className="text-xs">Dari</Label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="h-9"
            />
          </div>
          <div>
            <Label className="text-xs">Sampai</Label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="h-9"
            />
          </div>
          <span className="ml-auto text-xs text-muted-foreground">{total} pergerakan</span>
        </div>

        <div className="hidden lg:block">
          <DataTable
            columns={columns}
            data={movements}
            keyExtractor={(m: any) => m.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada pergerakan untuk filter ini."
            emptyIcon={<Package className="w-12 h-12" />}
            scrollHeightClass="max-h-[45vh]"
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto lg:hidden">
          <MobileRecordCards
            data={movements}
            keyExtractor={(m: any) => m.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada pergerakan untuk filter ini."
            emptyIcon={<Package className="w-12 h-12" />}
            renderCard={(m: any) => (
              <MobileRecordCard
                title={m.warehouse?.name || m.branch?.name || '-'}
                subtitle={formatDateTimeId(m.createdAt)}
                status={typeBadge(m.movementType)}
                meta={[
                  {
                    label: 'Perubahan',
                    value: (
                      <span
                        className={
                          Number(m.quantityChange) < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-green-600 dark:text-green-400'
                        }
                      >
                        {Number(m.quantityChange) > 0 ? '+' : ''}
                        {m.quantityChange}
                      </span>
                    ),
                  },
                  {
                    label: 'Stok',
                    value: `${m.quantityBefore ?? '-'} → ${m.quantityAfter ?? '-'}`,
                  },
                  {
                    label: 'Keterangan',
                    value: m.notes || m.referenceType || '-',
                  },
                ]}
              />
            )}
          />
        </div>

        <div className="mt-auto flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          <RowsPerPageSelect
            value={pageSize}
            options={[10, 20, 50, 100]}
            onChange={(v) => {
              setPageSize(v as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-center text-sm text-gray-700 dark:text-gray-300 sm:text-left">
            Menampilkan {movements.length} dari{' '}
            <span className="font-medium tabular-nums">{total}</span> pergerakan
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {page} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(page, totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === page ? 'default' : 'outline'}
                    size="sm"
                    className={n === page ? 'bg-primary text-white' : ''}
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
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
