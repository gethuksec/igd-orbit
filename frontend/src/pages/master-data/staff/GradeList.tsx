import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, Check, Plus } from "lucide-react";
import { gradesService } from "@/services/grades.service";
import { positionsService, type Position } from "@/services/positions.service";
import { BreadcrumbHeader, StatCard, FilterToolbar } from "@/components/shared";
import { toast } from "sonner";

/**
 * Grade master as title × grade assignment (IGDERP-270, pivot IGDERP-380).
 * One row per staff title; toggling a cell replaces the title's allowed
 * rung set via PUT /positions/:id/grades. Non-staff titles stay on G1 and
 * are hidden here.
 */
export default function GradeList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  const { data: grades = [], isLoading: gradesLoading } = useQuery({
    queryKey: ["grades-definitions"],
    queryFn: async () => {
      const res = await gradesService.getAll({ limit: 100 });
      return res.data;
    },
  });

  const {
    data: titles = [],
    isLoading: rowsLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["grade-matrix"],
    queryFn: async () => {
      const res = await positionsService.getAll({ limit: 500, rank: 6, includeInactive: true });
      return res.data ?? [];
    },
  });

  const isLoading = gradesLoading || rowsLoading;

  const families = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const all = [...titles].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return all;
    return all.filter(
      (t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q),
    );
  }, [titles, searchTerm]);

  const activeRungs = useMemo(
    () =>
      titles.reduce(
        (n, t) => n + (t.positionGrades || []).filter((p) => p.isActive).length,
        0,
      ),
    [titles],
  );

  const busy = pending !== null;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["positions"] });
    queryClient.invalidateQueries({ queryKey: ["positions-options"] });
    refetch();
  };

  const activeGradeIds = (t: Position) =>
    (t.positionGrades || []).filter((p) => p.isActive).map((p) => p.grade.id);

  const toggle = async (title: Position, gradeId: string) => {
    const cellKey = `${title.id}:${gradeId}`;
    setPending(cellKey);
    try {
      const current = new Set(activeGradeIds(title));
      if (current.has(gradeId)) {
        current.delete(gradeId);
      } else {
        current.add(gradeId);
      }
      if (current.size === 0) {
        toast.error("Jabatan harus punya minimal 1 grade aktif");
        return;
      }
      await positionsService.updateGrades(title.id, [...current]);
      toast.success("Rung diperbarui");
      refresh();
    } catch (e: any) {
      toast.error(e.response?.data?.message || "Gagal mengubah rung");
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Grade" subtitle="Penetapan grade per jabatan staff" />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Jabatan Staff"
          value={isLoading ? "-" : families.length}
        />
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Total Rung"
          value={isLoading ? "-" : titles.length * grades.length}
        />
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Rung Aktif"
          value={isLoading ? "-" : activeRungs}
        />
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 px-4 py-3 flex flex-wrap gap-2 items-center">
        {grades.map((g) => (
          <span
            key={g.id}
            className="font-mono text-xs text-muted-foreground border rounded-lg px-2.5 py-1 bg-white"
          >
            {g.code} — {g.name}
          </span>
        ))}
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari jabatan staff..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => setSearchTerm("")}
      />

      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 dark:border-gray-800 text-left text-xs text-gray-400 dark:text-gray-500">
              <th className="px-4 py-3 font-medium">Jabatan</th>
              {grades.map((g) => (
                <th key={g.id} className="px-2 py-3 font-medium text-center w-16">
                  {g.code}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {families.map((t) => {
              const active = new Set(activeGradeIds(t));
              return (
                <tr key={t.id} className="border-b border-gray-50 last:border-0">
                  <td className="px-4 py-2.5">
                    <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{t.name}</div>
                    <div className="text-xs text-muted-foreground font-mono">{t.code}</div>
                  </td>
                  {grades.map((g) => {
                    const on = active.has(g.id);
                    return (
                      <td key={g.id} className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggle(t, g.id)}
                          title={`${t.code} · ${g.code} — ${on ? "aktif, klik untuk nonaktifkan" : "nonaktif, klik untuk aktifkan"}`}
                          className={
                            on
                              ? "inline-flex items-center justify-center w-8 h-8 rounded-lg bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300 border border-green-200 dark:border-green-800 hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-800 transition-colors disabled:opacity-50"
                              : "inline-flex items-center justify-center w-8 h-8 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 text-gray-300 dark:text-gray-600 hover:border-primary-400 hover:text-primary-500 dark:hover:text-primary-400 transition-colors disabled:opacity-50"
                          }
                        >
                          {on ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {!isLoading && families.length === 0 && (
              <tr>
                <td colSpan={grades.length + 1} className="px-4 py-8 text-center text-muted-foreground">
                  Tidak ada jabatan staff ditemukan
                </td>
              </tr>
            )}
            {isLoading && (
              <tr>
                <td colSpan={grades.length + 1} className="px-4 py-8 text-center text-muted-foreground">
                  Memuat…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
