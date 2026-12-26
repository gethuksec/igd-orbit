import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  BreadcrumbHeader,
  StatCard,
  FilterToolbar,
  DataTable,
  RowsPerPageSelect,
  MobileRecordCard,
  MobileRecordCards,
  type Column,
} from '@/components/shared';
import { Award, AlertTriangle, Building2, ClipboardCheck, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hrService } from '@/services/hr.service';
import { api } from '@/services/api';

interface DivSummary {
  division: any;
  deptName: string;
  active: number;
  sum: number;
  amount: number | null;
}

const EPS = 1e-9;

/**
 * Master Data — Aspek KPI division list (mock v9 A).
 * Template: DataTable, Aksi left icon-only (centered), non-name columns centered.
 * The eye icon navigates to the division page; no detail state here.
 * Only dept heads (HS/SPV scoped) + CHR see this page.
 */
export default function KpiAspectMasterList() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['kpi-divisions-master'],
    queryFn: () => hrService.listKpiDivisions(),
  });

  const { data: departments = [] } = useQuery({
    queryKey: ['departments-options'],
    queryFn: async () => {
      const res = await api.get('/departments');
      return (res.data?.data ?? []) as { id: string; name: string }[];
    },
  });

  const deptNameOf = (id?: string) => departments.find((d) => d.id === id)?.name || '—';

  const { data: summaries = [], isLoading: sumLoading } = useQuery({
    queryKey: ['kpi-master-summary', rows.map((r: any) => r.division.id).join(',')],
    queryFn: async (): Promise<DivSummary[]> =>
      Promise.all(
        rows.map(async (r: any) => {
          const [aspects, cfg] = await Promise.all([
            hrService.listKpiAspects(r.division.id),
            hrService.getKpiConfig(r.division.id).catch(() => null),
          ]);
          const active = (aspects || []).filter((a: any) => a.isActive !== false);
          const sum = active.reduce((s: number, a: any) => s + Number(a.weight || 0), 0);
          const amt = (cfg as any)?.defaultAmount ?? (cfg as any)?.config?.defaultAmount ?? null;
          return {
            division: r.division,
            deptName: deptNameOf(r.division.departmentId),
            active: active.length,
            sum,
            amount: amt !== null && amt !== undefined ? Number(amt) : null,
          };
        }),
      ),
    enabled: rows.length > 0,
  });

  const filtered = summaries.filter((s) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.trim().toLowerCase();
    return (
      (s.division?.name || '').toLowerCase().includes(q) ||
      (s.deptName || '').toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * limit, currentPage * limit);

  const totalActiveAspects = summaries.reduce((acc, s) => acc + s.active, 0);
  const totalWeight = summaries.reduce((acc, s) => acc + s.sum, 0);
  const weightIssues = summaries.filter((s) => Math.abs(s.sum - 1) > EPS).length;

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

  const columns: Column<DivSummary>[] = [
    {
      key: 'division',
      stickyLeft: true,
      header: 'Divisi',
      cell: (s) => (
        <div>
          <p className="font-medium">{s.division?.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{s.deptName}</p>
        </div>
      ),
    },
    {
      key: 'aspects',
      header: 'Aspek',
      headerClassName: 'text-center',
      className: 'text-center font-mono tabular-nums',
      cell: (s) => (s.active > 0 ? `${s.active} aktif` : '—'),
    },
    {
      key: 'weights',
      header: 'Bobot',
      headerClassName: 'text-center',
      className: 'text-center font-mono tabular-nums',
      cell: (s) => (
        <span style={{ color: Math.abs(s.sum - 1) > EPS ? '#b91c1c' : undefined }}>
          {s.sum.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Pengali',
      headerClassName: 'text-center',
      className: 'text-center font-mono tabular-nums',
      cell: (s) => (s.amount !== null ? `Rp${s.amount.toLocaleString('id-ID')}` : '—'),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Aspek KPI"
        subtitle="Phase 1 — pilih divisi untuk kelola aspek + target + bobot"
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Building2 className="h-5 w-5" />}
          label="Total Divisi"
          value={isLoading || sumLoading ? '-' : summaries.length}
          subtitle="Divisi dalam lingkup Anda"
        />
        <StatCard
          icon={<ClipboardCheck className="h-5 w-5" />}
          label="Aspek Aktif"
          value={isLoading || sumLoading ? '-' : totalActiveAspects}
          subtitle="Total aspek aktif"
        />
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Total Bobot"
          value={isLoading || sumLoading ? '-' : totalWeight.toFixed(2)}
          subtitle="Akumulasi bobot semua divisi"
        />
        <StatCard
          icon={<AlertTriangle className="h-5 w-5" />}
          label="Perlu Diperbaiki"
          value={isLoading || sumLoading ? '-' : weightIssues}
          subtitle="Bobot tidak sama dengan 1,00"
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(value) => {
          setSearchTerm(value);
          setPage(1);
        }}
        searchPlaceholder="Cari divisi atau departemen..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {
          setSearchTerm('');
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={paginated}
        keyExtractor={(s) => s.division.id}
        isLoading={isLoading || sumLoading}
        emptyMessage="Tidak ada divisi dalam lingkup Anda"
        actions={(s) => (
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              title="Buka"
              onClick={() => navigate(`/hr/master-data/kpi/${s.division.id}`)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </button>
          </div>
        )}
      />
      </div>

      <MobileRecordCards
        data={paginated}
        keyExtractor={(s) => s.division.id}
        isLoading={isLoading || sumLoading}
        emptyMessage="Tidak ada divisi dalam lingkup Anda"
        emptyIcon={<Building2 className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(s) => (
          <MobileRecordCard
            icon={<Building2 className="h-5 w-5" />}
            title={s.division?.name}
            subtitle={s.deptName}
            meta={[
              { label: 'Aspek', value: s.active > 0 ? `${s.active} aktif` : '—' },
              {
                label: 'Bobot',
                value: (
                  <span style={{ color: Math.abs(s.sum - 1) > EPS ? '#b91c1c' : undefined }}>
                    {s.sum.toFixed(2)}
                  </span>
                ),
              },
              {
                label: 'Pengali',
                value: s.amount !== null ? `Rp${s.amount.toLocaleString('id-ID')}` : '—',
              },
            ]}
            actions={
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Buka"
                  onClick={() => navigate(`/hr/master-data/kpi/${s.division.id}`)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                </button>
              </div>
            }
          />
        )}
      />

      {!isLoading && !sumLoading && filtered.length > 0 && (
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
            Menampilkan {paginated.length} dari{' '}
            <span className="font-medium tabular-nums">{filtered.length}</span> divisi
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

      <p className="text-xs text-muted-foreground">
        Bobot di bawah 1,00 menandai barisan — Assign di menu KPI tetap nonaktif sampai diperbaiki di sini.
      </p>
    </div>
  );
}
