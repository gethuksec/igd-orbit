import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Plus, Upload } from 'lucide-react';
import { BreadcrumbHeader, FilterToolbar, ExportButton, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { inventoryService } from '../../services/inventory.service';
import type { StockIn } from '../../services/inventory.service';
import StockInForm from './StockInForm';
import StockImportModal from './StockImportModal';

const NO_SUPPLIER = 'NO_SUPPLIER';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount);

const docTotalQty = (d: StockIn) =>
  (d.items || []).reduce((s, it) => s + Number((it as any).quantity || 0), 0);

const docMatchesProduct = (d: StockIn, q: string) =>
  (d.items || []).some((it) => {
    const p = (it as any).product || {};
    return (
      ((it as any).productName || '').toLowerCase().includes(q) ||
      ((it as any).productSku || '').toLowerCase().includes(q) ||
      (p.name || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.barcode || '').toLowerCase().includes(q)
    );
  });

/**
 * Stok Masuk — history list first (Option B, 07 Nov thread).
 * Default view is the document history with search + outlet/warehouse/date/
 * product/operator/quantity filters; creating a new document happens in a
 * large modal reusing StockInForm.
 * Mirrors the Transfer/Mutasi list pattern (IGDERP-139/140).
 */
export default function StockIn() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [productText, setProductText] = useState('');
  const [operator, setOperator] = useState('');
  const [qty, setQty] = useState('');
  const [qtyOp, setQtyOp] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  // IGDERP-97 (I4): Excel import/export lives on the list (next to Buat),
  // not inside the create modal — same template, round-trip.
  const [importOpen, setImportOpen] = useState(false);
  const queryClient = useQueryClient();

  const { data: warehouses = [] } = useQuery({
    queryKey: ['stock-in-filter-warehouses', branchId],
    queryFn: () => inventoryService.getStockInWarehouses(branchId || undefined),
  });

  const { data: result = { data: [], meta: { total: 0, page: 1, totalPages: 0 } }, isLoading } =
    useQuery({
      queryKey: ['stock-in-docs', page, limit, branchId, warehouseId, operator, startDate, endDate],
      queryFn: () =>
        inventoryService.getStockIns({
          page,
          limit,
          ...(branchId ? { outletId: branchId } : {}),
          ...(warehouseId ? { warehouseId } : {}),
          ...(operator.trim() ? { operator: operator.trim() } : {}),
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
        }),
    });

  const docs = result.data
    .filter((d) => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        d.documentNumber.toLowerCase().includes(q) ||
        (d.outlet?.name || '').toLowerCase().includes(q) ||
        (d.warehouse?.name || '').toLowerCase().includes(q) ||
        (d.supplierName || '').toLowerCase().includes(q) ||
        (d.poNumber || '').toLowerCase().includes(q) ||
        (d.operatorName || '').toLowerCase().includes(q) ||
        d.reason.toLowerCase().includes(q)
      );
    })
    .filter((d) => {
      if (!productText.trim()) return true;
      return docMatchesProduct(d, productText.trim().toLowerCase());
    })
    .filter((d) => {
      if (!qty.trim()) return true;
      const target = parseFloat(qty);
      if (Number.isNaN(target)) return true;
      const total = docTotalQty(d);
      const op = qtyOp || 'eq';
      return op === 'gt' ? total > target : op === 'lt' ? total < target : total === target;
    });

  const resetFilters = () => {
    setWarehouseId('');
    setProductText('');
    setOperator('');
    setQty('');
    setQtyOp('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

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

  const columns: Column<StockIn>[] = [
    {
      key: 'documentNumber',
      header: 'No. dokumen',
      stickyLeft: true,
      cell: (doc) => (
        <span className="text-sm font-medium text-primary-600 dark:text-primary-400 whitespace-nowrap">
          {doc.documentNumber}
        </span>
      ),
    },
    {
      key: 'documentDate',
      header: 'Tanggal',
      cell: (doc) => (
        <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">
          {new Date(doc.documentDate).toLocaleDateString('id-ID')}
        </span>
      ),
    },
    {
      key: 'outlet',
      header: 'Outlet',
      cell: (doc) => <span className="text-sm text-gray-600 dark:text-gray-400">{doc.outlet?.name || '-'}</span>,
    },
    {
      key: 'warehouse',
      header: 'Gudang',
      cell: (doc) => <span className="text-sm text-gray-600 dark:text-gray-400">{doc.warehouse?.name || '-'}</span>,
    },
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (doc) => (
        <span className="text-sm text-gray-600 dark:text-gray-400">
          {doc.supplierId === NO_SUPPLIER ? 'Tanpa Supplier' : doc.supplierName || '-'}
        </span>
      ),
    },
    {
      key: 'operator',
      header: 'Operator',
      cell: (doc) => <span className="text-sm text-gray-600 dark:text-gray-400">{doc.operatorName || '-'}</span>,
    },
    {
      key: 'reason',
      header: 'Alasan',
      cell: (doc) => (
        <span className="text-sm text-gray-600 dark:text-gray-400 block max-w-[220px] truncate" title={doc.reason}>
          {doc.reason}
        </span>
      ),
    },
    {
      key: 'totalValue',
      header: 'Total nilai',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (doc) => (
        <span className="text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 whitespace-nowrap">
          {formatCurrency(doc.totalValue)}
        </span>
      ),
    },
  ];

  const emptyMessage = search.trim() || productText.trim() || operator.trim() || qty.trim() || startDate || endDate || warehouseId ? 'Tidak ada dokumen yang cocok dengan pencarian.' : 'Belum ada dokumen stok masuk.';

  return (
    <div className="w-full space-y-4">
      <BreadcrumbHeader
        title="Stok Masuk"
        subtitle="Riwayat dokumen stok masuk non-pembelian (stok awal, barang hadiah, dll)"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="w-4 h-4" />
            Import Excel
          </Button>
          <ExportButton
            label="Export Excel"
            filename={`stok-masuk-${(warehouseId || '').slice(0, 8)}.xlsx`}
            onExport={() => inventoryService.exportStockSnapshot('in', warehouseId!)}
            disabled={!warehouseId}
            title={!warehouseId ? 'Pilih gudang terlebih dahulu (filter Gudang)' : undefined}
          />
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            Buat Stok Masuk
          </Button>
        </div>
      </BreadcrumbHeader>
      <StockImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        kind="in"
        onImported={() => queryClient.invalidateQueries({ queryKey: ['stock-in-docs'] })}
      />

      {/* ── Toolbar: search + outlet inline, filter popup (IGDERP-110) ── */}
      <FilterToolbar
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Cari no. dokumen, supplier, alasan, atau PO..."
        branchFilter={{
          value: branchId,
          onChange: (v) => {
            setBranchId(v);
            setWarehouseId('');
            setPage(1);
          },
          allowAll: true,
        }}
        branchScope="sales"
        fields={[
          {
            key: 'warehouse',
            label: 'Gudang',
            type: 'select',
            options: warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` })),
          },
          {
            key: 'product',
            label: 'Barcode / Nama Produk / Kode Ref',
            type: 'input',
            placeholder: 'cth. 899... / Minyak Telon',
          },
          {
            key: 'operator',
            label: 'Operator',
            type: 'input',
            placeholder: 'Nama pembuat dokumen',
          },
          {
            key: 'qty',
            label: 'Perkiraan Jumlah',
            type: 'number-compare',
            placeholder: '0',
          },
          {
            key: 'date',
            label: 'Tanggal',
            type: 'date-range',
          },
        ]}
        values={{
          warehouse: warehouseId,
          product: productText,
          operator,
          qty,
          qtyOp,
          dateFrom: startDate,
          dateTo: endDate,
        }}
        onFieldChange={(key, v) => {
          if (key === 'warehouse') setWarehouseId(v);
          else if (key === 'product') setProductText(v);
          else if (key === 'operator') setOperator(v);
          else if (key === 'qty') setQty(v);
          else if (key === 'qtyOp') setQtyOp(v);
          else if (key === 'dateFrom') setStartDate(v);
          else if (key === 'dateTo') setEndDate(v);
          setPage(1);
        }}
        onReset={resetFilters}
      />

      {/* ── Documents table ── */}
      <div className="hidden lg:block">
        <DataTable
          columns={columns}
          data={docs}
          keyExtractor={(doc: StockIn) => doc.id}
          emptyMessage={emptyMessage}
          scrollHeightClass="max-h-[68vh]"
        />
      </div>

      <MobileRecordCards
        data={docs}
        keyExtractor={(doc: StockIn) => doc.id}
        isLoading={isLoading}
        emptyMessage={emptyMessage}
        emptyIcon={<Package className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(doc) => (
          <MobileRecordCard
            icon={<Package className="h-5 w-5" />}
            title={doc.documentNumber}
            subtitle={doc.reason}
            meta={[
              { label: 'Outlet', value: doc.outlet?.name || '-' },
              { label: 'Gudang', value: doc.warehouse?.name || '-' },
              { label: 'Supplier', value: doc.supplierId === NO_SUPPLIER ? 'Tanpa Supplier' : doc.supplierName || '-' },
              { label: 'Total nilai', value: formatCurrency(doc.totalValue) },
            ]}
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

      {/* ── Create modal (large: full form incl. import + add-product dialogs) ── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="w-[90vw] max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Buat Stok Masuk</DialogTitle>
            <DialogDescription>
              Pencatatan stok masuk non-pembelian (stok awal, barang hadiah, dll).
            </DialogDescription>
          </DialogHeader>
          <StockInForm
            onSaved={() => setCreateOpen(false)}
            onClose={() => setCreateOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
