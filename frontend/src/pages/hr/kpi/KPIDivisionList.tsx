import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Building2, Eye, Pencil, UserPlus } from 'lucide-react';
import { BreadcrumbHeader, DataTable, MobileRecordCard, MobileRecordCards, RowsPerPageSelect, type Column } from '@/components/shared';
import { StatusDot } from '@/components/shared/StatusDot';
import { Button } from '@/components/ui/button';
import { hrService, type KpiDivisionRow } from '@/services/hr.service';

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

/**
 * KPI division list (IGDERP-266): one row per division for the running
 * month. Super roles see all divisions, superiors see their own.
 */
export default function KPIDivisionList() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['kpi-divisions'],
    queryFn: () => hrService.listKpiDivisions(),
  });

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = rows.slice((currentPage - 1) * limit, currentPage * limit);

  const statusOf = (s: KpiDivisionRow['status']) =>
    s === 'approved' ? (
      <StatusDot tone="bad">Approved by HR</StatusDot>
    ) : s === 'assigned' ? (
      <StatusDot tone="warn">Assigned</StatusDot>
    ) : (
      <StatusDot tone="off">Belum assign</StatusDot>
    );

  const columns: Column<KpiDivisionRow>[] = [
    {
      key: 'division',
      stickyLeft: true,
      header: 'Divisi',
      cell: (r) => (
        <div>
          <p className="font-medium">{r.division?.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{r.division?.code}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => statusOf(r.status),
    },
    {
      key: 'employees',
      header: 'Karyawan',
      headerClassName: 'text-right',
      className: 'text-right font-mono tabular-nums',
      cell: (r) => (r.employeeCount > 0 ? String(r.employeeCount) : '—'),
    },
  ];

  const actions = (r: KpiDivisionRow) =>
    r.status === 'unassigned' ? (
      <button
        type="button"
        title="Assign"
        aria-label="Assign"
        onClick={() => navigate(`/hr/kpi/assign?division=${r.division.id}`)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <UserPlus className="h-4 w-4" />
      </button>
    ) : (
      <button
        type="button"
        title={r.status === 'approved' ? 'Lihat' : 'Edit'}
        aria-label={r.status === 'approved' ? 'Lihat' : 'Edit'}
        onClick={() => navigate(`/hr/kpi/division/${r.division.id}`)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        {r.status === 'approved' ? <Eye className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
      </button>
    );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="KPI divisi" subtitle="Periode berjalan, satu baris per divisi" />
      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={pagedRows}
          keyExtractor={(r) => r.division.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada divisi dalam lingkup Anda"
          actions={actions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={pagedRows}
        keyExtractor={(r) => r.division.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada divisi dalam lingkup Anda"
        emptyIcon={<Building2 className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(r) => (
          <MobileRecordCard
            icon={<Building2 className="h-5 w-5" />}
            title={r.division?.name}
            subtitle={r.division?.code}
            status={statusOf(r.status)}
            meta={[
              {
                label: 'Periode',
                value: `${new Date(2000, r.periodMonth - 1).toLocaleString('id-ID', { month: 'long' })} ${r.periodYear}`,
              },
              { label: 'Karyawan', value: r.employeeCount > 0 ? String(r.employeeCount) : '—' },
            ]}
            actions={actions(r)}
          />
        )}
      />

      {/* Pagination */}
      {!isLoading && rows.length > 0 && (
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
            Menampilkan {pagedRows.length} dari{' '}
            <span className="font-medium tabular-nums">{total}</span> divisi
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
