import { useState, useEffect } from 'react';
import { BreadcrumbHeader, FilterToolbar, StatusDot, StatCard, DataTable, RowsPerPageSelect } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Calendar, User, CheckCircle, XCircle, Clock, AlertCircle, Eye } from 'lucide-react';
import { hrService, leaveTypeName, type LeaveRequest } from '@/services/hr.service';
import { formatDate } from '@/utils/format';

export default function LeaveList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('pending');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, statusFilter, startDate, endDate]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['leave-requests', statusFilter, startDate, endDate],
    queryFn: async () => {
      const params: any = {};

      if (statusFilter !== 'all') {
        params.status = statusFilter;
      }

      if (startDate) {
        params.startDate = startDate;
      }

      if (endDate) {
        params.endDate = endDate;
      }

      return hrService.getLeaveRequests(params);
    },
  });

  const leaveRequests = data?.data || [];
  const total = data?.total || 0;

  const filteredRequests = leaveRequests.filter((request: LeaveRequest) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      request.employee?.user?.fullName?.toLowerCase().includes(search) ||
      request.employee?.nip?.toLowerCase().includes(search) ||
      leaveTypeName(request.leaveType).toLowerCase().includes(search) ||
      request.reason.toLowerCase().includes(search)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedRequests = filteredRequests.slice((currentPage - 1) * limit, currentPage * limit);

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

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <StatusDot tone="warn">Pending</StatusDot>;
      case 'manager_approved':
        return <StatusDot tone="info">Disetujui Atasan</StatusDot>;
      case 'approved':
        return <StatusDot tone="ok">Approved</StatusDot>;
      case 'rejected':
        return <StatusDot tone="bad">Rejected</StatusDot>;
      case 'cancelled':
        return <StatusDot tone="off">Cancelled</StatusDot>;
      default:
        return null;
    }
  };

  const getLeaveTypeLabel = (req: any) => {
    if (req?.leaveType && typeof req.leaveType === 'object' && req.leaveType.name) {
      return req.leaveType.name;
    }
    const type = typeof req === 'string' ? req : req?.leaveType;
    switch (type) {
      case 'annual':
        return 'Cuti Tahunan';
      case 'sick':
        return 'Sakit';
      case 'emergency':
        return 'Darurat';
      case 'unpaid':
        return 'Tanpa Gaji';
      default:
        return type;
    }
  };

  const columns: Column<LeaveRequest>[] = [
    {
      key: 'employee',
      header: 'Karyawan',
      stickyLeft: true,
      cell: (request: LeaveRequest) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <User className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">
              {request.employee?.user?.fullName || request.employee?.nip || 'N/A'}
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{request.employee?.nip}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'leaveType',
      header: 'Tipe Cuti',
      cell: (request: LeaveRequest) => (
        <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{getLeaveTypeLabel(request)}</div>
      ),
    },
    {
      key: 'period',
      header: 'Periode',
      cell: (request: LeaveRequest) => (
        <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {formatDate(request.startDate)} - {formatDate(request.endDate)}
        </div>
      ),
    },
    {
      key: 'totalDays',
      header: 'Total Hari',
      cell: (request: LeaveRequest) => (
        <span className="font-mono text-xs text-muted-foreground">{request.totalDays} hari</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (request: LeaveRequest) => getStatusBadge(request.status),
    },
  ];

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <BreadcrumbHeader title="Cuti & Izin" subtitle="Kelola cuti dan izin karyawan">
        <Link
            to="/hr/leave/new"
            className="px-6 py-3 bg-white dark:bg-gray-900 text-green-600 dark:text-green-400 rounded-lg font-semibold hover:bg-green-50 dark:hover:bg-green-950 transition-colors"
          >
            Ajukan Cuti
          </Link>
      </BreadcrumbHeader>

      {/* Toolbar: search inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama karyawan atau employee code..."
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'pending', label: 'Pending' },
              { value: 'manager_approved', label: 'Disetujui Atasan' },
              { value: 'approved', label: 'Approved' },
              { value: 'rejected', label: 'Rejected' },
              { value: 'cancelled', label: 'Cancelled' },
            ],
          },
          {
            key: 'date',
            label: 'Tanggal',
            type: 'date-range',
          },
        ]}
        values={{
          status: statusFilter === 'all' ? '' : statusFilter,
          dateFrom: startDate,
          dateTo: endDate,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setStatusFilter(v || 'all');
          } else if (key === 'dateFrom') {
            setStartDate(v);
          } else if (key === 'dateTo') {
            setEndDate(v);
          }
        }}
        onReset={() => {
          setStatusFilter('pending');
          setStartDate('');
          setEndDate('');
        }}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={<Calendar className="h-5 w-5" />} label="Total Requests" value={total} />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          label="Pending"
          value={filteredRequests.filter((r) => r.status === 'pending').length}
        />
        <StatCard
          icon={<CheckCircle className="h-5 w-5" />}
          label="Approved"
          value={filteredRequests.filter((r) => r.status === 'approved').length}
        />
        <StatCard
          icon={<XCircle className="h-5 w-5" />}
          label="Rejected"
          value={filteredRequests.filter((r) => r.status === 'rejected').length}
        />
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-green-600"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Memuat data...</p>
        </div>
      ) : error ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <AlertCircle className="w-12 h-12 text-red-500 dark:text-red-400 mx-auto mb-4" />
          <p className="text-red-600 dark:text-red-400">Gagal memuat data cuti</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <Calendar className="w-12 h-12 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400">Tidak ada data cuti</p>
        </div>
      ) : (
        <>
          {/* Desktop table (>=md). */}
          <div className="hidden md:block">
            <DataTable
              actionsPosition="left"
              scrollHeightClass="max-h-[68vh]"
              columns={columns}
              data={paginatedRequests}
              keyExtractor={(request: LeaveRequest) => request.id}
              isLoading={isLoading}
              emptyMessage="Tidak ada data cuti"
              emptyIcon={<Calendar className="w-16 h-16" />}
              actions={(request: LeaveRequest) => (
                <div className="flex items-center justify-end gap-2">
                  <Link
                    to={`/hr/leave/${request.id}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    title="Detail"
                  >
                    <Eye className="w-4 h-4" />
                  </Link>
                </div>
              )}
            />
          </div>

          {/* Mobile cards (IGDERP-275) */}
          <div className="md:hidden bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden divide-y divide-gray-200 dark:divide-gray-700">
            {paginatedRequests.map((request) => (
              <Link key={request.id} to={`/hr/leave/${request.id}`} className="block p-4 active:bg-gray-50 dark:active:bg-gray-800">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
                      {request.employee?.user?.fullName || request.employee?.nip || 'N/A'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {getLeaveTypeLabel(request)} · {request.totalDays} hari
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {formatDate(request.startDate)} - {formatDate(request.endDate)}
                    </p>
                  </div>
                  {getStatusBadge(request.status)}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      {!isLoading && !error && filteredRequests.length > 0 && (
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
            Menampilkan {paginatedRequests.length} dari{' '}
            <span className="font-medium tabular-nums">{filteredRequests.length}</span> cuti
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {currentPage} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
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
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
