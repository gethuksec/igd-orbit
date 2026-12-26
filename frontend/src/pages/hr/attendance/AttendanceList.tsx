import { useEffect, useState } from 'react';
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Image as ImageIcon,
  MapPin,
  Palmtree,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { hrService, type RosterRow, type RosterDisplayStatus } from '@/services/hr.service';
import { reverseGeocodeStreet } from '@/utils/reverse-geocode';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { formatDate, formatWibTime, todayWib } from '@/utils/format';

// Default date filter: today (WIB) — Presensi opens on today's roster.
function todayLocal(): string {
  return todayWib();
}

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function dayLabel(iso: string): string {
  const p = iso.split('-');
  if (p.length !== 3) return iso;
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function shiftDay(iso: string, delta: number): string {
  const p = iso.split('-');
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + delta);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** HH:MM (WIB) from ISO datetime, '' when empty/invalid. */
function hm(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return formatWibTime(iso);
}

const STATUS_META: Record<RosterDisplayStatus, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' }> = {
  hadir: { label: 'Hadir', tone: 'ok' },
  terlambat: { label: 'Terlambat', tone: 'warn' },
  alpha: { label: 'Alpha', tone: 'bad' },
  cuti: { label: 'Cuti', tone: 'warn' },
  libur: { label: 'Libur', tone: 'off' },
};

function initialsOf(row: RosterRow): string {
  return (row.employee?.user?.fullName || row.employee?.nip || '?')
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function displayNameOf(row: RosterRow): string {
  return row.employee?.user?.fullName || row.employee?.nip || 'N/A';
}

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

function ClockInCell({ row, onOpen }: { row: RosterRow; onOpen: (row: RosterRow) => void }) {
  const hide = row.displayStatus === 'cuti' || row.displayStatus === 'libur';
  const t = hm(row.clockIn);
  if (!t) {
    if (row.scheduleIn && !hide) {
      return (
        <div>
          <div className="text-sm text-muted-foreground">—</div>
          <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">Jadwal {row.scheduleIn}</div>
        </div>
      );
    }
    return <span className="text-sm text-muted-foreground">—</span>;
  }
  const bad = !!row.scheduleIn && t > row.scheduleIn;
  const hasGps = row.clockInLat != null && row.clockInLng != null;
  return (
    <button
      type="button"
      className="cursor-pointer rounded text-left hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(row);
      }}
      title="Klik untuk lokasi"
    >
      <div className={`flex items-center gap-1 text-sm font-medium tabular-nums ${bad ? 'text-red-600 dark:text-red-400' : ''}`}>
        {t}
        {hasGps && <MapPin className="h-3 w-3 text-blue-600 dark:text-blue-400" />}
      </div>
      {row.scheduleIn && !hide && (
        <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">Jadwal {row.scheduleIn}</div>
      )}
    </button>
  );
}

function ClockOutCell({ row, onOpen }: { row: RosterRow; onOpen: (row: RosterRow) => void }) {
  const hide = row.displayStatus === 'cuti' || row.displayStatus === 'libur';
  const t = hm(row.clockOut);
  if (!t) {
    if (row.scheduleOut && !hide) {
      return (
        <div>
          <div className="text-sm text-muted-foreground">—</div>
          <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">Jadwal {row.scheduleOut}</div>
        </div>
      );
    }
    return <span className="text-sm text-muted-foreground">—</span>;
  }
  const bad = !!row.scheduleOut && t < row.scheduleOut;
  const hasGps = row.clockOutLat != null && row.clockOutLng != null;
  return (
    <button
      type="button"
      className="cursor-pointer rounded text-left hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(row);
      }}
      title="Klik untuk lokasi"
    >
      <div className={`flex items-center gap-1 text-sm font-medium tabular-nums ${bad ? 'text-red-600 dark:text-red-400' : ''}`}>
        {t}
        {hasGps && <MapPin className="h-3 w-3 text-blue-600 dark:text-blue-400" />}
      </div>
      {row.scheduleOut && !hide && (
        <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">Jadwal {row.scheduleOut}</div>
      )}
    </button>
  );
}

/** OpenStreetMap embed centered on the clock coordinate. */
function osmEmbed(lat: number, lng: number): string {
  const d = 0.004;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d}%2C${lat - d}%2C${lng + d}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lng}`;
}

function MapCard({ label, time, schedule, loc, street, lat, lng }: {
  label: string;
  time: string | null;
  schedule: string | null;
  loc?: string | null;
  street?: string | null;
  lat?: number | null;
  lng?: number | null;
}) {
  const t = hm(time);
  const place = street || loc || (lat != null && lng != null ? `${lat}, ${lng}` : null);
  const [liveStreet, setLiveStreet] = useState<string | null>(null);
  useEffect(() => {
    setLiveStreet(null);
    // Stored street (resolved at clock time) wins; live lookup is fallback.
    if (street || lat == null || lng == null) return;
    let alive = true;
    reverseGeocodeStreet(lat, lng).then((s) => {
      if (alive && s) setLiveStreet(s);
    });
    return () => {
      alive = false;
    };
  }, [street, lat, lng]);
  const shown = street || liveStreet || place;
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="px-3 pb-1 pt-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="font-mono text-lg font-bold tabular-nums">
          {t || '—'}{' '}
          {schedule && <span className="text-xs font-normal text-muted-foreground">· jadwal {schedule}</span>}
        </p>
      </div>
      {lat != null && lng != null ? (
        <>
          <iframe
            title={`Peta ${label}`}
            src={osmEmbed(lat, lng)}
            className="h-44 w-full border-y"
            loading="lazy"
          />
          <div className="px-3 py-2.5">
            {shown && <p className="text-xs font-medium">{shown}</p>}
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {lat}, {lng}
            </p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${lat}%2C${lng}`}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-block text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Buka di Maps →
            </a>
          </div>
        </>
      ) : (
        <div className="px-3 py-5 text-center">
          <MapPin className="mx-auto h-6 w-6 text-muted-foreground/40" />
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t ? 'Tidak ada lokasi tercatat.' : `Belum ada jam ${label.toLowerCase()}.`}
          </p>
        </div>
      )}
    </div>
  );
}

function PhotoCard({ label, time, photoUrl }: {
  label: string;
  time: string | null;
  photoUrl?: string | null;
}) {
  const t = hm(time);
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="px-3 pb-1 pt-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          {label}{t ? ` · ${t}` : ''}
        </p>
      </div>
      {photoUrl ? (
        <>
          <img src={photoUrl} alt={`Foto ${label}`} className="max-h-64 w-full border-y object-cover" loading="lazy" />
          <div className="px-3 py-2.5">
            <a
              href={photoUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Unduh asli →
            </a>
          </div>
        </>
      ) : (
        <div className="px-3 py-5 text-center">
          <ImageIcon className="mx-auto h-6 w-6 text-muted-foreground/40" />
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t ? 'Tidak ada foto terlampir.' : `Belum ada foto ${label.toLowerCase()}.`}
          </p>
        </div>
      )}
    </div>
  );
}

export default function AttendanceList() {
  const [date, setDate] = useState(todayLocal);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [selected, setSelected] = useState<RosterRow | null>(null);
  const [tab, setTab] = useState('peta');
  const { branchId, setBranchId } = useBranchFilter();
  const queryClient = useQueryClient();

  /** Popup selalu dibuka di tab Peta untuk jadwal yang sudah clock. */
  const openDetail = (row: RosterRow) => {
    setTab('peta');
    setSelected(row);
  };

  const { data, isLoading, error } = useQuery({
    queryKey: ['roster', date, searchTerm, statusFilter, branchId],
    queryFn: () =>
      hrService.getRoster({
        date,
        search: searchTerm || undefined,
        status: statusFilter || undefined,
        branchId: branchId || undefined,
      }),
  });

  const rows = data?.data || [];
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = rows.slice((currentPage - 1) * limit, currentPage * limit);
  const counts = data?.counts || { hadir: 0, terlambat: 0, alpha: 0, cuti: 0, libur: 0 };
  const pendingCount = rows.filter((r) => r.needsApproval).length;

  const approve = useMutation({
    mutationFn: (id: string) => hrService.approveAttendance(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roster'] });
      toast.success('Kehadiran disetujui');
      setSelected(null);
    },
    onError: (e: any) => {
      toast.error(e.response?.data?.message || 'Gagal menyetujui kehadiran');
    },
  });
  const reject = useMutation({
    mutationFn: (id: string) => hrService.rejectAttendance(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roster'] });
      toast.success('Kehadiran ditolak');
      setSelected(null);
    },
    onError: (e: any) => {
      toast.error(e.response?.data?.message || 'Gagal menolak kehadiran');
    },
  });

  const columns: Column<RosterRow>[] = [
    {
      key: 'nama',
      stickyLeft: true,
      header: 'Nama',
      cell: (row) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-sm font-medium text-muted-foreground">
            {initialsOf(row)}
          </div>
          <div>
            <div className="text-[15px] font-medium">{displayNameOf(row)}</div>
            <div className="text-xs text-muted-foreground">
              {row.employee?.nip}
              {row.branch ? ` · ${row.branch.name}` : ''}
            </div>
          </div>
        </div>
      ),
    },
    { key: 'in', header: 'Clock in', cell: (row) => <ClockInCell row={row} onOpen={openDetail} /> },
    { key: 'out', header: 'Clock out', cell: (row) => <ClockOutCell row={row} onOpen={openDetail} /> },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => {
        const meta = STATUS_META[row.displayStatus] || STATUS_META.alpha;
        return (
          <div>
            <StatusDot tone={meta.tone}>{meta.label}</StatusDot>
            {row.needsApproval && (
              <div className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                Menunggu ACC atasan
              </div>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Absensi" subtitle="Kehadiran seluruh karyawan hari ini" />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">Gagal memuat data absensi</p>
        </div>
      )}

      {/* Date strip: defaults today, arrows filter the day */}
      <div className="flex items-center gap-3 rounded-md border bg-card p-3">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => setDate((d) => shiftDay(d, -1))}
          title="Hari sebelumnya"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="text-sm font-medium tabular-nums">
          {dayLabel(date)}
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => setDate((d) => shiftDay(d, 1))}
          title="Hari berikutnya"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {rows.length} karyawan · {pendingCount} perlu persetujuan
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <StatCard icon={<CheckCircle className="h-5 w-5" />} label="Hadir" value={isLoading ? '-' : counts.hadir} />
        <StatCard icon={<Clock className="h-5 w-5" />} label="Terlambat" value={isLoading ? '-' : counts.terlambat} />
        <StatCard icon={<XCircle className="h-5 w-5" />} label="Alpha" value={isLoading ? '-' : counts.alpha} />
        <StatCard icon={<Calendar className="h-5 w-5" />} label="Cuti" value={isLoading ? '-' : counts.cuti} />
        <StatCard icon={<Palmtree className="h-5 w-5" />} label="Libur" value={isLoading ? '-' : counts.libur} />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(v) => {
          setSearchTerm(v);
          setPage(1);
        }}
        searchPlaceholder="Cari nama atau NIP"
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'hadir', label: 'Hadir' },
              { value: 'terlambat', label: 'Terlambat' },
              { value: 'alpha', label: 'Alpha' },
              { value: 'cuti', label: 'Cuti' },
              { value: 'libur', label: 'Libur' },
            ],
          },
          { key: 'date', label: 'Tanggal', type: 'date-range' },
        ]}
        values={{ status: statusFilter, dateFrom: date, dateTo: date }}
        onFieldChange={(key, v) => {
          if (key === 'status') setStatusFilter(v || '');
          else if (key === 'dateFrom' || key === 'dateTo') { if (v) setDate(v); }
          setPage(1);
        }}
        onReset={() => {
          setStatusFilter('');
          setDate(todayLocal());
          setPage(1);
        }}
        branchFilter={{
          value: branchId,
          onChange: (v) => {
            setBranchId(v);
            setPage(1);
          },
          allowAll: true,
        }}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={pagedRows}
          keyExtractor={(r: RosterRow) => r.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada data absensi"
          emptyIcon={<Clock className="w-16 h-16" />}
          onRowClick={(row: RosterRow) => openDetail(row)}
          actions={(row: RosterRow) =>
            row.needsApproval && !String(row.id).startsWith('missing-') ? (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  title="Setujui"
                  aria-label="Setujui"
                  onClick={(e) => {
                    e.stopPropagation();
                    approve.mutate(row.id);
                  }}
                  disabled={approve.isPending || reject.isPending}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Tolak"
                  aria-label="Tolak"
                  onClick={(e) => {
                    e.stopPropagation();
                    reject.mutate(row.id);
                  }}
                  disabled={approve.isPending || reject.isPending}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400 disabled:pointer-events-none disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={pagedRows}
        keyExtractor={(r: RosterRow) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada data absensi"
        emptyIcon={<Clock className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: RosterRow) => {
          const meta = STATUS_META[row.displayStatus] || STATUS_META.alpha;
          const hide = row.displayStatus === 'cuti' || row.displayStatus === 'libur';
          const inTime = hm(row.clockIn);
          const outTime = hm(row.clockOut);
          const canApprove = row.needsApproval && !String(row.id).startsWith('missing-');
          return (
            <MobileRecordCard
              icon={<span className="text-sm font-medium">{initialsOf(row)}</span>}
              title={displayNameOf(row)}
              subtitle={`${row.employee?.nip ?? ''}${row.branch ? ` · ${row.branch.name}` : ''}`}
              status={<StatusDot tone={meta.tone}>{meta.label}</StatusDot>}
              meta={[
                {
                  label: 'Clock in',
                  value: inTime
                    ? `${inTime}${row.scheduleIn && !hide ? ` · jadwal ${row.scheduleIn}` : ''}`
                    : row.scheduleIn && !hide
                      ? `— · jadwal ${row.scheduleIn}`
                      : '—',
                },
                {
                  label: 'Clock out',
                  value: outTime
                    ? `${outTime}${row.scheduleOut && !hide ? ` · jadwal ${row.scheduleOut}` : ''}`
                    : row.scheduleOut && !hide
                      ? `— · jadwal ${row.scheduleOut}`
                      : '—',
                },
                { label: 'Shift', value: row.shiftName || '—' },
              ]}
              footer={formatDate(row.date || date)}
              actions={
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    title="Lihat detail"
                    aria-label="Lihat detail"
                    onClick={() => openDetail(row)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  {canApprove && (
                    <>
                      <button
                        type="button"
                        title="Setujui"
                        aria-label="Setujui"
                        onClick={() => approve.mutate(row.id)}
                        disabled={approve.isPending || reject.isPending}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Tolak"
                        aria-label="Tolak"
                        onClick={() => reject.mutate(row.id)}
                        disabled={approve.isPending || reject.isPending}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400 disabled:pointer-events-none disabled:opacity-50"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              }
            />
          );
        }}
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
            <span className="font-medium tabular-nums">{total}</span> karyawan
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

      <p className="text-center text-xs text-muted-foreground">
        Klik baris atau jam untuk melihat peta & detail kehadiran · Setujui/Tolak hanya muncul untuk clock in/out di luar lokasi kerja
      </p>

      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{selected ? displayNameOf(selected) : ''}</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border bg-muted text-sm font-medium text-muted-foreground">
                  {initialsOf(selected)}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {selected.employee?.nip}
                    {selected.branch ? ` · ${selected.branch.name}` : ''}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Shift{selected.shiftName ? ` · ${selected.shiftName}` : ''} · {formatDate(selected.date || date)}
                  </p>
                </div>
              </div>

              <Tabs value={tab} onValueChange={setTab}>
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="peta" className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    Peta
                    {(selected.clockInLat != null || selected.clockOutLat != null) && (
                      <span className="rounded-full bg-muted px-1.5 text-[11px]">
                        {(selected.clockInLat != null ? 1 : 0) + (selected.clockOutLat != null ? 1 : 0)}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="lampiran" className="flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5" />
                    Lampiran
                    {(selected.clockInPhotoUrl || selected.clockOutPhotoUrl) && (
                      <span className="rounded-full bg-muted px-1.5 text-[11px]">
                        {(selected.clockInPhotoUrl ? 1 : 0) + (selected.clockOutPhotoUrl ? 1 : 0)}
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="peta">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <MapCard
                      label="Masuk"
                      time={selected.clockIn}
                      schedule={selected.scheduleIn}
                      loc={selected.clockInLocation}
                      street={selected.clockInStreet}
                      lat={selected.clockInLat}
                      lng={selected.clockInLng}
                    />
                    <MapCard
                      label="Keluar"
                      time={selected.clockOut}
                      schedule={selected.scheduleOut}
                      loc={selected.clockOutLocation}
                      street={selected.clockOutStreet}
                      lat={selected.clockOutLat}
                      lng={selected.clockOutLng}
                    />
                  </div>
                </TabsContent>
                <TabsContent value="lampiran">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <PhotoCard
                      label="Masuk"
                      time={selected.clockIn}
                      photoUrl={selected.clockInPhotoContentUrl || selected.clockInPhotoUrl}
                    />
                    <PhotoCard
                      label="Keluar"
                      time={selected.clockOut}
                      photoUrl={selected.clockOutPhotoContentUrl || selected.clockOutPhotoUrl}
                    />
                  </div>
                </TabsContent>
              </Tabs>

              {selected.isLate && selected.lateMinutes > 0 && (
                <div className="rounded-lg bg-red-50 p-2.5 text-sm text-red-600 dark:bg-red-950 dark:text-red-400">
                  Terlambat {selected.lateMinutes} menit dari jadwal {selected.scheduleIn}
                </div>
              )}

              {selected.note && (
                <div className="bg-orange-50 dark:bg-orange-950 border-l-4 border-orange-500 rounded-lg p-4">
                  <p className="mb-0.5 text-xs font-medium">Note</p>
                  <p className="text-sm">{selected.note}</p>
                </div>
              )}

              {selected.needsApproval && !String(selected.id).startsWith('missing-') && (
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    onClick={() => approve.mutate(selected.id)}
                    disabled={approve.isPending || reject.isPending}
                  >
                    Setujui kehadiran
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 text-red-600 hover:bg-red-50"
                    onClick={() => reject.mutate(selected.id)}
                    disabled={approve.isPending || reject.isPending}
                  >
                    Tolak
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
