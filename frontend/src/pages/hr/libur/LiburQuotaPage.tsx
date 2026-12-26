import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Pencil, Users } from "lucide-react";
import { liburService, type LiburQuotaRow } from "@/services/libur.service";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NumberInput } from "@/components/ui/number-input";
import { toNullableNumber } from "@/utils/numberInput";
import { toast } from "sonner";

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthOptions(back: number, forward: number): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = -back; i <= forward; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push({ value: v, label: v });
  }
  return out.reverse();
}

type QuotaFilter = "all" | "aman" | "lebih" | "menunggu";

const getPageNumbers = (current: number, totalPages: number): (number | "...")[] => {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, current - 1, current, current + 1, totalPages]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result: (number | "...")[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) result.push("...");
    result.push(p);
    prev = p;
  }
  return result;
};

export default function LiburQuotaPage() {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState(currentPeriod());
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [quotaFilter, setQuotaFilter] = useState<QuotaFilter>("all");
  const [globalOpen, setGlobalOpen] = useState(false);
  const [globalDays, setGlobalDays] = useState<number | null>(4);
  const [overrideTarget, setOverrideTarget] = useState<LiburQuotaRow | null>(null);
  const [overrideDays, setOverrideDays] = useState<number | null>(null);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data, isLoading, error } = useQuery({
    queryKey: ["libur-quotas", period, page, limit, searchTerm],
    queryFn: () =>
      liburService.getQuotas({ period, page, limit, search: searchTerm || undefined }),
  });

  const allRows = data?.data || [];
  const rows =
    quotaFilter === "all"
      ? allRows
      : allRows.filter((r) =>
          quotaFilter === "lebih"
            ? r.isOverQuota
            : quotaFilter === "menunggu"
              ? !r.isOverQuota && r.pending > 0
              : !r.isOverQuota
        );
  const total = data?.meta?.total ?? rows.length;
  const totalPages = data?.meta?.totalPages ?? 1;
  const overCount = allRows.filter((r) => r.isOverQuota).length;
  const pendingCount = allRows.filter((r) => !r.isOverQuota && r.pending > 0).length;
  const avgUsed = allRows.length
    ? (allRows.reduce((s, r) => s + r.used, 0) / allRows.length).toFixed(1).replace(".", ",")
    : "0";

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["libur-quotas"] });

  const globalMutation = useMutation({
    mutationFn: (days: number) => liburService.setGlobalQuota(days),
    onSuccess: () => {
      invalidate();
      toast.success("Jatah global berhasil diupdate");
      setGlobalOpen(false);
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal menyimpan jatah global"),
  });

  const overrideMutation = useMutation({
    mutationFn: ({ id, days }: { id: string; days: number | null }) =>
      liburService.setEmployeeQuota(id, days),
    onSuccess: () => {
      invalidate();
      toast.success("Jatah khusus berhasil disimpan");
      setOverrideTarget(null);
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal menyimpan jatah khusus"),
  });

  const saveGlobalDays = () => {
    if (globalDays === null || globalDays < 0 || globalDays > 31) {
      toast.error("Jatah hari libur harus antara 0 dan 31");
      return;
    }
    globalMutation.mutate(globalDays);
  };

  const saveOverrideDays = () => {
    if (!overrideTarget) return;
    if (overrideDays === null || overrideDays < 0 || overrideDays > 31) {
      toast.error("Jatah hari libur harus antara 0 dan 31");
      return;
    }
    overrideMutation.mutate({ id: overrideTarget.employeeId, days: overrideDays });
  };

  const columns: Column<LiburQuotaRow>[] = [
    {
      key: "employee",
      stickyLeft: true,
      header: "Karyawan",
      cell: (row) => (
        <div>
          <div className="text-[15px] font-medium text-foreground">{row.fullName}</div>
          <div className="text-xs text-muted-foreground mt-1 font-mono">{row.nip}</div>
        </div>
      ),
    },
    {
      key: "quota",
      header: "Jatah",
      cell: (row) => (
        <span>
          {row.quotaDays} hari{" "}
          {row.quotaSource === "khusus" && (
            <span className="ml-1 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
              khusus
            </span>
          )}
        </span>
      ),
    },
    { key: "used", header: "Terpakai", cell: (row) => <span>{row.used} hari</span> },
    {
      key: "remaining",
      header: "Sisa",
      cell: (row) => (
        <span className={row.remaining < 0 ? "font-bold text-red-600" : ""}>
          {row.remaining} hari
        </span>
      ),
    },
    {
      key: "usage",
      header: "Penggunaan",
      cell: (row) => {
        const pct = row.quotaDays > 0 ? Math.min(100, Math.round((row.used / row.quotaDays) * 100)) : 0;
        return (
          <div className="h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 min-w-24">
            <div
              className={`h-full rounded-full ${row.isOverQuota ? "bg-red-600" : "bg-gray-400"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      cell: (row) =>
        row.isOverQuota ? (
          <StatusDot tone="bad">Lebih {row.overQuotaDays} hari</StatusDot>
        ) : row.pending > 0 ? (
          <StatusDot tone="warn">{row.pending} menunggu SPV</StatusDot>
        ) : row.remaining === 0 ? (
          <StatusDot tone="off">Pas</StatusDot>
        ) : (
          <StatusDot tone="ok">Aman</StatusDot>
        ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Libur karyawan" subtitle="Jatah hari tidak masuk per bulan · basis 30 hari kerja">
        <div className="flex gap-2">
          <Button
            onClick={() => {
              setGlobalDays(toNullableNumber(data?.globalQuotaDays ?? 4));
              setGlobalOpen(true);
            }}
            className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50"
          >
            <span>Ubah jatah global</span>
          </Button>
        </div>
      </BreadcrumbHeader>

      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 px-4 py-3 flex items-center gap-2 text-sm">
        <CalendarDays className="w-4 h-4 text-muted-foreground" />
        <span>
          Jatah global bulan berjalan <b>{data?.globalQuotaDays ?? "-" } hari</b> per karyawan
        </span>
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
          {period}
        </span>
        <span className="text-muted-foreground">· dapat diubah per karyawan</span>
        <span className="ml-auto" />
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard icon={<Users className="h-5 w-5" />} label="Karyawan terpantau" value={isLoading ? "-" : total} />
        <StatCard icon={<CalendarDays className="h-5 w-5" />} label="Rata-rata terpakai" value={isLoading ? "-" : `${avgUsed} hari`} />
        <StatCard icon={<CalendarDays className="h-5 w-5" />} label="Menunggu persetujuan" value={isLoading ? "-" : pendingCount} />
        <StatCard icon={<CalendarDays className="h-5 w-5" />} label="Melebihi kuota" value={isLoading ? "-" : overCount} />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama / kode karyawan..."
        fields={[
          {
            key: "period",
            label: "Periode",
            type: "select",
            options: monthOptions(5, 1),
          },
          {
            key: "quota",
            label: "Status",
            type: "select",
            options: [
              { value: "aman", label: "Aman" },
              { value: "lebih", label: "Melebihi kuota" },
              { value: "menunggu", label: "Menunggu SPV" },
            ],
          },
        ]}
        values={{
          period,
          quota: quotaFilter === "all" ? "" : quotaFilter,
        }}
        onFieldChange={(key, v) => {
          if (key === "period" && v) {
            setPeriod(v);
            setPage(1);
          }
          if (key === "quota") {
            setQuotaFilter((v || "all") as QuotaFilter);
            setPage(1);
          }
        }}
        onReset={() => {
          setQuotaFilter("all");
          setSearchTerm("");
          setPage(1);
        }}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={rows}
          keyExtractor={(r: LiburQuotaRow) => r.employeeId}
          isLoading={isLoading}
          emptyMessage="Tidak ada data kuota libur"
          emptyIcon={<CalendarDays className="w-16 h-16" />}
          actions={(row: LiburQuotaRow) => (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                title="Edit jatah khusus"
                aria-label="Edit jatah khusus"
                onClick={() => {
                  setOverrideTarget(row);
                  setOverrideDays(toNullableNumber(row.quotaDays));
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Pencil className="h-4 w-4" />
              </button>
            </div>
          )}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={rows}
        keyExtractor={(r: LiburQuotaRow) => r.employeeId}
        isLoading={isLoading}
        emptyMessage="Tidak ada data kuota libur"
        emptyIcon={<CalendarDays className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: LiburQuotaRow) => (
          <MobileRecordCard
            icon={<CalendarDays className="h-5 w-5" />}
            title={row.fullName}
            subtitle={row.nip}
            status={
              row.isOverQuota ? (
                <StatusDot tone="bad">Lebih {row.overQuotaDays} hari</StatusDot>
              ) : row.pending > 0 ? (
                <StatusDot tone="warn">{row.pending} menunggu SPV</StatusDot>
              ) : row.remaining === 0 ? (
                <StatusDot tone="off">Pas</StatusDot>
              ) : (
                <StatusDot tone="ok">Aman</StatusDot>
              )
            }
            meta={[
              {
                label: "Jatah",
                value: `${row.quotaDays} hari${row.quotaSource === "khusus" ? " · khusus" : ""}`,
              },
              { label: "Terpakai", value: `${row.used} hari` },
              {
                label: "Sisa",
                value: (
                  <span className={row.remaining < 0 ? "font-bold text-red-600" : ""}>
                    {row.remaining} hari
                  </span>
                ),
              },
            ]}
            actions={
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  title="Edit jatah khusus"
                  aria-label="Edit jatah khusus"
                  onClick={() => {
                    setOverrideTarget(row);
                    setOverrideDays(toNullableNumber(row.quotaDays));
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </div>
            }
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
            Menampilkan <span className="font-medium tabular-nums">{rows.length}</span> dari{" "}
            <span className="font-medium tabular-nums">{total}</span> karyawan
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {page} dari {totalPages})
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
              {getPageNumbers(page, totalPages).map((n, i) =>
                n === "..." ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === page ? "default" : "outline"}
                    size="sm"
                    className={n === page ? "bg-primary text-white" : ""}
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
              disabled={page >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <Dialog open={globalOpen} onOpenChange={setGlobalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah jatah global</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Hari libur per bulan</label>
              <NumberInput
                integer={true}
                min={0}
                max={31}
                value={globalDays}
                onValueChange={setGlobalDays}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Berlaku untuk semua karyawan yang tidak punya jatah khusus.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setGlobalOpen(false)}>
                Batal
              </Button>
              <Button
                className="flex-1"
                disabled={globalMutation.isPending}
                onClick={saveGlobalDays}
              >
                {globalMutation.isPending ? "Menyimpan..." : "Simpan"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!overrideTarget} onOpenChange={(o) => !o && setOverrideTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Jatah khusus — {overrideTarget?.fullName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Hari libur per bulan</label>
              <NumberInput
                integer={true}
                min={0}
                max={31}
                value={overrideDays}
                onValueChange={setOverrideDays}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setOverrideTarget(null)}>
                Batal
              </Button>
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                disabled={overrideMutation.isPending}
                onClick={() => overrideTarget && overrideMutation.mutate({ id: overrideTarget.employeeId, days: null })}
              >
                Reset to default
              </Button>
              <Button
                className="flex-1"
                disabled={overrideMutation.isPending}
                onClick={saveOverrideDays}
              >
                {overrideMutation.isPending ? "Menyimpan..." : "Simpan"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
