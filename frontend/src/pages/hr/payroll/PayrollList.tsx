import { useState, useEffect } from 'react';
import { BreadcrumbHeader, FilterToolbar, StatusDot, StatCard, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Banknote, CheckCircle, AlertCircle, DollarSign, Eye, CheckSquare } from 'lucide-react';
import { hrService, type Payroll } from '@/services/hr.service';
import { formatCurrency } from '@/utils/format';
import { toast } from 'sonner';

const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export default function PayrollList() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedPayrolls, setSelectedPayrolls] = useState<string[]>([]);
  const queryClient = useQueryClient();
  const currentUser = getCurrentUser();
  const userRoles: string[] = currentUser?.roles || (currentUser?.role?.code ? [currentUser.role.code] : []);

  const isCHR = userRoles.some((r) => r === 'CHR');
  const isCFO = userRoles.some((r) => r === 'CFO');

  const [periodMonth, setPeriodMonth] = useState<number | undefined>(() => {
    const month = searchParams.get('periodMonth');
    return month ? parseInt(month, 10) : undefined;
  });
  const [periodYear, setPeriodYear] = useState<number | undefined>(() => {
    const year = searchParams.get('periodYear');
    return year ? parseInt(year, 10) : undefined;
  });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, statusFilter, periodMonth, periodYear]);

  // Update URL when period changes
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    if (periodMonth) {
      params.set('periodMonth', periodMonth.toString());
    } else {
      params.delete('periodMonth');
    }
    if (periodYear) {
      params.set('periodYear', periodYear.toString());
    } else {
      params.delete('periodYear');
    }
    setSearchParams(params, { replace: true });
  }, [periodMonth, periodYear, searchParams, setSearchParams]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['payrolls', statusFilter, periodMonth, periodYear],
    queryFn: async () => {
      const params: any = {};

      // Only add period filters if they are set
      if (periodMonth) {
        params.periodMonth = periodMonth;
      }
      if (periodYear) {
        params.periodYear = periodYear;
      }

      if (statusFilter !== 'all') {
        params.status = statusFilter;
      }

      const result = await hrService.getPayrolls(params);
      console.log('Payroll data fetched:', result, 'type:', typeof result, 'isArray:', Array.isArray(result), 'with params:', params);
      // Ensure result is always { data: [], total: number }
      if (Array.isArray(result)) {
        return { data: result, total: result.length };
      }
      return result;
    },
  });

  // Handle both response formats: { data: [], total: number } or array directly
  let payrolls: Payroll[] = [];
  let total = 0;

  if (Array.isArray(data)) {
    // Backend returned array directly
    payrolls = data;
    total = data.length;
  } else if (data && typeof data === 'object') {
    // Backend returned { data: [], total: number }
    payrolls = data.data || [];
    total = data.total || payrolls.length;
  }

  console.log('Payrolls in component:', payrolls.length, payrolls, 'data:', data);

  const filteredPayrolls = payrolls.filter((payroll: Payroll) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      payroll.payrollNumber.toLowerCase().includes(search) ||
      payroll.employee?.user?.fullName?.toLowerCase().includes(search) ||
      payroll.employee?.nip?.toLowerCase().includes(search)
    );
  });

  // Get payrolls that can be bulk approved
  const getApprovablePayrolls = () => {
    if (isCHR) {
      return filteredPayrolls.filter((p) => p.status === 'draft' && !p.approvedBy);
    }
    if (isCFO) {
      return filteredPayrolls.filter((p) => p.status === 'draft' && p.approvedBy && !p.approvedBy2);
    }
    return [];
  };

  // CHR can approve drafts that haven't been approved yet
  const canCHRBulkApprove = isCHR && filteredPayrolls.some((p) => p.status === 'draft' && !p.approvedBy);
  // CFO can approve drafts that have been approved by CHR but not yet by CFO
  const canCFOBulkApprove = isCFO && filteredPayrolls.some((p) => p.status === 'draft' && p.approvedBy && !p.approvedBy2);
  const canBulkApprove = canCHRBulkApprove || canCFOBulkApprove;

  const bulkApproveMutation = useMutation({
    mutationFn: async (payrollIds: string[]) => {
      const results = await Promise.all(
        payrollIds.map((id) => hrService.approvePayroll(id))
      );
      return results;
    },
    onSuccess: () => {
      toast.success(`Berhasil approve ${selectedPayrolls.length} payroll`);
      setSelectedPayrolls([]);
      queryClient.invalidateQueries({ queryKey: ['payrolls'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal approve payroll');
    },
  });

  const handleSelectAll = () => {
    const approvablePayrolls = getApprovablePayrolls();
    if (selectedPayrolls.length === approvablePayrolls.length) {
      setSelectedPayrolls([]);
    } else {
      setSelectedPayrolls(approvablePayrolls.map((p) => p.id));
    }
  };

  const handleSelectPayroll = (payrollId: string) => {
    if (selectedPayrolls.includes(payrollId)) {
      setSelectedPayrolls(selectedPayrolls.filter((id) => id !== payrollId));
    } else {
      setSelectedPayrolls([...selectedPayrolls, payrollId]);
    }
  };

  const handleBulkApprove = () => {
    if (selectedPayrolls.length === 0) {
      toast.error('Pilih payroll yang akan di-approve');
      return;
    }
    bulkApproveMutation.mutate(selectedPayrolls);
  };

  const getStatusBadge = (payroll: Payroll) => {
    // Check if waiting for CFO approval
    if (payroll.status === 'draft' && payroll.approvedBy && !payroll.approvedBy2) {
      return <StatusDot tone="warn">Waiting Approval CFO</StatusDot>;
    }

    switch (payroll.status) {
      case 'draft':
        return <StatusDot tone="off">Draft</StatusDot>;
      case 'approved':
        return <StatusDot tone="ok">Approved</StatusDot>;
      case 'paid':
        return <StatusDot tone="ok">Paid</StatusDot>;
      case 'cancelled':
        return <StatusDot tone="off">Cancelled</StatusDot>;
      default:
        return null;
    }
  };

  const totalPayroll = filteredPayrolls.reduce((sum, p) => sum + (p.nettSalary || 0), 0);

  const totalPages = Math.max(1, Math.ceil(filteredPayrolls.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedPayrolls = filteredPayrolls.slice((currentPage - 1) * limit, currentPage * limit);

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

  const canApprovePayroll = (payroll: Payroll) =>
    (isCHR && payroll.status === 'draft' && !payroll.approvedBy) ||
    (isCFO && payroll.status === 'draft' && payroll.approvedBy && !payroll.approvedBy2);

  const columns: Column<Payroll>[] = [
    {
      key: 'payrollNumber',
      header: 'Nomor Payroll',
      stickyLeft: true,
      cell: (payroll: Payroll) => (
        <Link
          to={`/hr/payroll/${payroll.id}`}
          className="font-mono text-[15px] font-medium text-primary-600 dark:text-primary-400 hover:text-primary-800 dark:hover:text-primary-200 hover:underline"
        >
          {payroll.payrollNumber}
        </Link>
      ),
    },
    ...(canBulkApprove
      ? [{
          key: 'select',
          header: 'Pilih',
          cell: (payroll: Payroll) =>
            canApprovePayroll(payroll) ? (
              <input
                type="checkbox"
                checked={selectedPayrolls.includes(payroll.id)}
                onChange={() => handleSelectPayroll(payroll.id)}
                className="w-4 h-4 text-primary-600 dark:text-primary-400 border-gray-300 dark:border-gray-600 rounded focus:ring-primary-500"
              />
            ) : null,
        } as Column<Payroll>]
      : []),
    {
      key: 'employee',
      header: 'Karyawan',
      cell: (payroll: Payroll) => (
        <>
          <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">
            {payroll.employee?.user?.fullName || payroll.employee?.nip || 'N/A'}
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{payroll.employee?.nip}</div>
        </>
      ),
    },
    {
      key: 'period',
      header: 'Periode',
      cell: (payroll: Payroll) => (
        <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {new Date(2000, payroll.periodMonth - 1).toLocaleString('id-ID', { month: 'long' })}{' '}
          {payroll.periodYear}
        </div>
      ),
    },
    {
      key: 'totalEarnings',
      header: 'Total Earnings',
      cell: (payroll: Payroll) => (
        <div className="text-sm font-medium tabular-nums text-primary-600 dark:text-primary-400">{formatCurrency(payroll.totalEarnings)}</div>
      ),
    },
    {
      key: 'totalDeductions',
      header: 'Total Deductions',
      cell: (payroll: Payroll) => (
        <div className="text-sm font-medium tabular-nums text-red-600 dark:text-red-400">{formatCurrency(payroll.totalDeductions)}</div>
      ),
    },
    {
      key: 'nettSalary',
      header: 'Nett Salary',
      cell: (payroll: Payroll) => (
        <div className="text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(payroll.nettSalary)}</div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (payroll: Payroll) => getStatusBadge(payroll),
    },
  ];

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <BreadcrumbHeader title="Payroll" subtitle="Kelola penggajian karyawan">
        <div className="flex items-center gap-4">
            {canBulkApprove && selectedPayrolls.length > 0 && (
              <button
                onClick={handleBulkApprove}
                disabled={bulkApproveMutation.isPending}
                className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                <CheckSquare className="w-5 h-5" />
                {bulkApproveMutation.isPending ? 'Menyetujui...' : `Approve ${selectedPayrolls.length} Payroll`}
              </button>
            )}
            <Link
              to="/hr/payroll/calculate"
              className="px-6 py-3 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 rounded-lg font-semibold hover:bg-primary-50 dark:hover:bg-primary-950 transition-colors"
            >
              Hitung Payroll
            </Link>
          </div>
      </BreadcrumbHeader>

      {/* Toolbar: search inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama karyawan, employee code, atau nomor payroll..."
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'approved', label: 'Approved' },
              { value: 'paid', label: 'Paid' },
              { value: 'cancelled', label: 'Cancelled' },
            ],
          },
          {
            key: 'month',
            label: 'Bulan',
            type: 'select',
            options: Array.from({ length: 12 }, (_, i) => i + 1).map((month) => ({
              value: String(month),
              label: new Date(2000, month - 1).toLocaleString('id-ID', { month: 'long' }),
            })),
          },
          {
            key: 'year',
            label: 'Tahun',
            type: 'input',
            placeholder: 'Semua Tahun',
          },
        ]}
        values={{
          status: statusFilter === 'all' ? '' : statusFilter,
          month: periodMonth ? String(periodMonth) : '',
          year: periodYear ? String(periodYear) : '',
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setStatusFilter(v || 'all');
          } else if (key === 'month') {
            setPeriodMonth(v ? parseInt(v, 10) : undefined);
          } else if (key === 'year') {
            setPeriodYear(v ? parseInt(v, 10) : undefined);
          }
        }}
        onReset={() => {
          setStatusFilter('all');
          setPeriodMonth(undefined);
          setPeriodYear(undefined);
        }}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={<Banknote className="h-5 w-5" />} label="Total Payroll" value={total} />
        <StatCard icon={<DollarSign className="h-5 w-5" />} label="Total Gaji" value={formatCurrency(totalPayroll)} />
        <StatCard
          icon={<CheckCircle className="h-5 w-5" />}
          label="Approved"
          value={filteredPayrolls.filter((p) => p.status === 'approved').length}
        />
        <StatCard
          icon={<DollarSign className="h-5 w-5" />}
          label="Paid"
          value={filteredPayrolls.filter((p) => p.status === 'paid').length}
        />
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Memuat data...</p>
        </div>
      ) : error ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <AlertCircle className="w-12 h-12 text-red-500 dark:text-red-400 mx-auto mb-4" />
          <p className="text-red-600 dark:text-red-400">Gagal memuat data payroll</p>
        </div>
      ) : filteredPayrolls.length === 0 ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <Banknote className="w-12 h-12 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 mb-2">Tidak ada data payroll</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {periodMonth || periodYear
              ? `untuk periode ${periodMonth ? `Bulan ${periodMonth}` : ''} ${periodYear || ''}`
              : 'Silakan hitung payroll terlebih dahulu atau ubah filter periode'}
          </p>
          {!periodMonth && !periodYear && (
            <Link
              to="/hr/payroll/calculate"
              className="mt-4 inline-block px-6 py-3 bg-primary-600 text-white rounded-lg font-semibold hover:bg-primary-700 transition-colors"
            >
              Hitung Payroll
            </Link>
          )}
        </div>
      ) : (
        <>
          {canBulkApprove && (
            <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={selectedPayrolls.length === getApprovablePayrolls().length && getApprovablePayrolls().length > 0}
                onChange={handleSelectAll}
                className="w-4 h-4 text-primary-600 dark:text-primary-400 border-gray-300 dark:border-gray-600 rounded focus:ring-primary-500"
              />
              <span>Pilih semua payroll yang dapat di-approve ({getApprovablePayrolls().length})</span>
            </div>
          )}
          {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
          <div className="hidden lg:block">
            <DataTable
              actionsPosition="left"
              scrollHeightClass="max-h-[68vh]"
              columns={columns}
              data={paginatedPayrolls}
              keyExtractor={(payroll: Payroll) => payroll.id}
              isLoading={isLoading}
              emptyMessage="Tidak ada data payroll"
              emptyIcon={<Banknote className="w-16 h-16" />}
              actions={(payroll: Payroll) => (
                <div className="flex items-center justify-end gap-2">
                  <Link
                    to={`/hr/payroll/${payroll.id}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    title="Detail"
                  >
                    <Eye className="w-4 h-4" />
                  </Link>
                </div>
              )}
            />
          </div>

          {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
          <MobileRecordCards
            data={paginatedPayrolls}
            keyExtractor={(payroll: Payroll) => payroll.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada data payroll"
            emptyIcon={<Banknote className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
            renderCard={(payroll: Payroll) => (
              <MobileRecordCard
                icon={<Banknote className="h-5 w-5" />}
                title={payroll.employee?.user?.fullName || payroll.employee?.nip || 'N/A'}
                subtitle={
                  <>
                    <Link
                      to={`/hr/payroll/${payroll.id}`}
                      className="hover:underline"
                    >
                      {payroll.payrollNumber}
                    </Link>
                    {payroll.employee?.nip ? ` · ${payroll.employee.nip}` : ''}
                  </>
                }
                status={getStatusBadge(payroll)}
                meta={[
                  {
                    label: 'Periode',
                    value: `${new Date(2000, payroll.periodMonth - 1).toLocaleString('id-ID', { month: 'long' })} ${payroll.periodYear}`,
                  },
                  { label: 'Total Earnings', value: formatCurrency(payroll.totalEarnings) },
                  { label: 'Total Deductions', value: formatCurrency(payroll.totalDeductions) },
                  { label: 'Nett Salary', value: formatCurrency(payroll.nettSalary) },
                ]}
                actions={
                  <div className="flex items-center gap-2">
                    {canBulkApprove && canApprovePayroll(payroll) && (
                      <input
                        type="checkbox"
                        checked={selectedPayrolls.includes(payroll.id)}
                        onChange={() => handleSelectPayroll(payroll.id)}
                        className="w-4 h-4 text-primary-600 dark:text-primary-400 border-gray-300 dark:border-gray-600 rounded focus:ring-primary-500"
                      />
                    )}
                    <Link
                      to={`/hr/payroll/${payroll.id}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      title="Detail"
                    >
                      <Eye className="w-4 h-4" />
                    </Link>
                  </div>
                }
              />
            )}
          />
        </>
      )}

      {!isLoading && !error && filteredPayrolls.length > 0 && (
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
            Menampilkan {paginatedPayrolls.length} dari{' '}
            <span className="font-medium tabular-nums">{filteredPayrolls.length}</span> payroll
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
