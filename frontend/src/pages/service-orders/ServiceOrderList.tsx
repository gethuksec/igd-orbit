import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Edit, Eye, Wrench } from 'lucide-react';
import { serviceOrdersService } from '../../services/service-orders.service';
import { usersService } from '../../services/users.service';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { api } from '@/services/api';
import { BreadcrumbHeader, DataTable, FilterToolbar, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';

export default function ServiceOrderList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedTechnician, setSelectedTechnician] = useState<string>('ALL');
  const [filterCode, setFilterCode] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterPenerima, setFilterPenerima] = useState('');
  const [filterReceivedBy, setFilterReceivedBy] = useState('');
  const [filterDeviceUnit, setFilterDeviceUnit] = useState('');
  const [filterPartSearch, setFilterPartSearch] = useState('');
  const [filterSerial, setFilterSerial] = useState('');
  const [receivedFrom, setReceivedFrom] = useState('');
  const [receivedTo, setReceivedTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['service-orders', page, limit, searchTerm, selectedStatus, selectedTechnician, branchId, filterCode, filterCustomerId, filterPenerima, filterReceivedBy, filterDeviceUnit, filterPartSearch, filterSerial, receivedFrom, receivedTo],
    queryFn: () =>
      serviceOrdersService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        status: selectedStatus !== 'ALL' ? selectedStatus : undefined,
        branchId: branchId || undefined,
        technicianId: selectedTechnician !== 'ALL' ? selectedTechnician : undefined,
        code: filterCode || undefined,
        customerId: filterCustomerId || undefined,
        penerima: filterPenerima || undefined,
        createdBy: filterReceivedBy || undefined,
        deviceUnit: filterDeviceUnit || undefined,
        partSearch: filterPartSearch || undefined,
        serial: filterSerial || undefined,
        receivedFrom: receivedFrom || undefined,
        receivedTo: receivedTo || undefined,
      }),
  });

  const { data: technicians } = useQuery({
    queryKey: ['technicians', branchId],
    queryFn: async () => {
      try {
        const res = await api.get('/users/technicians', {
          params: { branchId: branchId || undefined },
        });
        const raw = res.data?.data || res.data || [];
        return Array.isArray(raw) ? raw : [];
      } catch {
        return [];
      }
    },
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, selectedStatus, selectedTechnician, filterCode, filterCustomerId, filterPenerima, filterReceivedBy, filterDeviceUnit, filterPartSearch, filterSerial, receivedFrom, receivedTo, refetch]);

  // Searchable customer dropdown (nama / kode)
  const fetchCustomers = async (q: string) => {
    const res = await api.get('/customers', { params: { search: q || undefined, limit: 20 } });
    const rows = res.data.data || res.data || [];
    return (Array.isArray(rows) ? rows : [])
      .map((c: any) => ({
        value: c.id,
        label: c.customerCode ? `${c.name} (${c.customerCode})` : c.name,
      }))
      .filter((o: any) => o.value && o.label);
  };

  // Searchable user dropdown (penerima awal = CS pembuat order)
  const fetchUsers = async (q: string) => {
    const res = await usersService.getAll({ search: q || undefined, limit: 20 });
    const rows = (res as any).data || [];
    return (Array.isArray(rows) ? rows : [])
      .map((u: any) => ({ value: u.id, label: u.fullName || u.email }))
      .filter((o: any) => o.value && o.label);
  };

  // Searchable technician dropdown (eligible list + assigned techs on loaded rows)
  const fetchTechnicians = async (q: string) => {
    const needle = (q || '').toLowerCase();
    const base = [...((technicians || []) as any[])];
    for (const order of ((data?.data || []) as any[])) {
      const tech = order.assignedTechnician;
      if (tech?.id && !base.some((t: any) => t.id === tech.id)) base.push(tech);
    }
    return base
      .filter((t: any) => {
        if (!needle) return true;
        return (
          (t.fullName || '').toLowerCase().includes(needle) ||
          (t.email || '').toLowerCase().includes(needle) ||
          (t.position || '').toLowerCase().includes(needle)
        );
      })
      .slice(0, 20)
      .map((t: any) => ({ value: t.id, label: t.fullName || t.email }));
  };

  const orders = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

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

  const getStatusTone = (status: string): 'ok' | 'warn' | 'off' | 'bad' => {
    const s = String(status || '').toLowerCase();
    if (s === 'completed' || s === 'delivered' || s === 'done' || s === 'ready') return 'ok';
    if (s === 'cancelled') return 'bad';
    if (['pending', 'diagnosed', 'quoted', 'approved', 'in-progress', 'qc'].includes(s)) return 'warn';
    return 'off';
  };

  const getStatusBadge = (status: string) => {
    return <StatusDot tone={getStatusTone(status)}>{status}</StatusDot>;
  };

  const columns: Column<any>[] = [
    {
      key: 'serviceNumber',
      stickyLeft: true,
      header: 'Nomor Service',
      cell: (order) => (
        <Link
          to={`/service-orders/${order.id}`}
          className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 hover:underline transition-colors"
        >
          {order.serviceNumber}
        </Link>
      ),
    },
    {
      key: 'customer',
      header: 'Pelanggan',
      cell: (order) => {
        const customerId = order.customer?.id || order.customerId || null;
        const customerName = order.customerName || order.customer?.name || order.customer?.fullName || 'Walk-in Customer';
        const customerPhone = order.customerPhone || order.customer?.phone;
        return (
          <div>
            {customerId ? (
              <Link to={`/customers/${customerId}`} className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 transition-colors hover:underline">
                {customerName}
              </Link>
            ) : (
              <div className="text-sm font-medium text-foreground">{customerName}</div>
            )}
            {customerPhone && <div className="text-xs text-muted-foreground">{customerPhone}</div>}
          </div>
        );
      },
    },
    {
      key: 'penerima',
      header: 'Penerima',
      cell: (order) => (
        <div className="text-sm text-foreground">
          {(order as any).pickedUpBy || <span className="text-muted-foreground">-</span>}
        </div>
      ),
    },
    {
      key: 'technician',
      header: 'Teknisi',
      cell: (order) => (
        <div className="max-w-[11rem] truncate text-sm text-foreground">
          {order.assignedTechnician?.fullName || order.assignedTechnician?.email || '-'}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (order) => getStatusBadge(order.status),
    },
    {
      key: 'createdAt',
      header: 'Tanggal',
      cell: (order) => (
        <div className="text-sm text-foreground">
          {new Date(order.createdAt).toLocaleDateString('id-ID')}
        </div>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Manajemen Service Order"
        subtitle="Kelola pesanan servis dan perbaikan"
      />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || 'Terjadi kesalahan'}</p>
        </div>
      )}

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nomor service atau nama pelanggan..."
        branchScope="sales"
        branchFilter={{ value: branchId, onChange: setBranchId, allowAll: true }}
        fields={[
          {
            key: 'code',
            label: 'Kode service',
            type: 'input',
            placeholder: 'cth. SRV-20261105',
          },
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'pending', label: 'Pending' },
              { value: 'diagnosed', label: 'Diagnosed' },
              { value: 'in-progress', label: 'In Progress' },
              { value: 'qc', label: 'QC' },
              { value: 'ready', label: 'Ready' },
              { value: 'done', label: 'Done' },
              { value: 'ready-cancel', label: 'Ready-Cancel' },
              { value: 'cancelled', label: 'Cancelled' },
            ],
          },
          {
            key: 'customer',
            label: 'Customer',
            type: 'search-select',
            fetchOptions: fetchCustomers,
            placeholder: 'Ketik nama / kode customer...',
          },
          {
            key: 'technician',
            label: 'Teknisi',
            type: 'search-select',
            fetchOptions: fetchTechnicians,
            placeholder: 'Ketik nama teknisi...',
          },
          {
            key: 'penerima',
            label: 'Nama penerima',
            type: 'input',
            placeholder: 'cth. Siti',
          },
          {
            key: 'receivedBy',
            label: 'Diterima oleh (CS)',
            type: 'search-select',
            fetchOptions: fetchUsers,
            placeholder: 'Ketik nama CS...',
          },
          {
            key: 'deviceUnit',
            label: 'Nama unit',
            type: 'input',
            placeholder: 'cth. Samsung A52',
          },
          {
            key: 'partSearch',
            label: 'Barcode / nama produk / SKU',
            type: 'input',
            placeholder: 'Sparepart yang dipakai...',
          },
          {
            key: 'serial',
            label: 'Serial number',
            type: 'input',
            placeholder: 'cth. 358111234567890',
          },
          {
            key: 'received',
            label: 'Tanggal terima',
            type: 'date-range',
          },
        ]}
        values={{
          code: filterCode,
          status: selectedStatus === 'ALL' ? '' : selectedStatus,
          customer: filterCustomerId,
          technician: selectedTechnician === 'ALL' ? '' : selectedTechnician,
          penerima: filterPenerima,
          receivedBy: filterReceivedBy,
          deviceUnit: filterDeviceUnit,
          partSearch: filterPartSearch,
          serial: filterSerial,
          receivedFrom,
          receivedTo,
        }}
        onFieldChange={(key, v) => {
          setPage(1);
          switch (key) {
            case 'code': setFilterCode(v); break;
            case 'status': setSelectedStatus((v || 'ALL') as any); break;
            case 'customer': setFilterCustomerId(v); break;
            case 'technician': setSelectedTechnician((v || 'ALL') as any); break;
            case 'penerima': setFilterPenerima(v); break;
            case 'receivedBy': setFilterReceivedBy(v); break;
            case 'deviceUnit': setFilterDeviceUnit(v); break;
            case 'partSearch': setFilterPartSearch(v); break;
            case 'serial': setFilterSerial(v); break;
            case 'receivedFrom': setReceivedFrom(v); break;
            case 'receivedTo': setReceivedTo(v); break;
          }
        }}
        onReset={() => {
          setSelectedStatus('ALL');
          setSelectedTechnician('ALL');
          setFilterCode('');
          setFilterCustomerId('');
          setFilterPenerima('');
          setFilterReceivedBy('');
          setFilterDeviceUnit('');
          setFilterPartSearch('');
          setFilterSerial('');
          setReceivedFrom('');
          setReceivedTo('');
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={orders}
          keyExtractor={(order: any) => order.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada service order ditemukan"
          emptyIcon={<Wrench className="w-16 h-16" />}
          actions={(order: any) => (
            <div className="flex items-center justify-end gap-2">
              <Link
                to={`/service-orders/${order.id}`}
                title="Lihat Detail"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="h-4 w-4" />
              </Link>
              <Link
                to={`/service-orders/${order.id}/edit`}
                title="Edit"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Edit className="h-4 w-4" />
              </Link>
            </div>
          )}
        />
      </div>

      <MobileRecordCards
        data={orders}
        keyExtractor={(order: any) => order.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada service order ditemukan"
        emptyIcon={<Wrench className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(order: any) => {
          const customerName = order.customerName || order.customer?.name || order.customer?.fullName || 'Walk-in Customer';
          const customerPhone = order.customerPhone || order.customer?.phone;
          return (
            <MobileRecordCard
              icon={<Wrench className="h-5 w-5" />}
              title={
                <Link
                  to={`/service-orders/${order.id}`}
                  className="text-primary-600 hover:underline dark:text-primary-400"
                >
                  {order.serviceNumber}
                </Link>
              }
              subtitle={customerName}
              status={getStatusBadge(order.status)}
              meta={[
                { label: 'Teknisi', value: order.assignedTechnician?.fullName || order.assignedTechnician?.email || '-' },
                { label: 'Penerima', value: order.pickedUpBy || '-' },
                { label: 'Tanggal', value: new Date(order.createdAt).toLocaleDateString('id-ID') },
              ]}
              actions={
                <>
                  <Link
                    to={`/service-orders/${order.id}`}
                    title="Lihat Detail"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                  <Link
                    to={`/service-orders/${order.id}/edit`}
                    title="Edit"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Edit className="h-4 w-4" />
                  </Link>
                </>
              }
              footer={customerPhone || undefined}
            />
          );
        }}
      />

      {/* Pagination */}
      {!isLoading && orders.length > 0 && (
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
            Menampilkan {orders.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> service order
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 1}>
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
            <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page >= pagination.totalPages}>
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
