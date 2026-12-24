import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { contractsService, type Contract } from "@/services/contracts.service";
import { workingLocationsService } from "@/services/working-locations.service";
import SearchableSelect from "@/components/shared/SearchableSelect";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface Props {
  contract: Contract | null;
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

interface PositionOption {
  id: string;
  code: string;
  name: string;
  rank: number;
  positionGrades?: { isActive: boolean; grade: { id: string; code: string; name: string } }[];
}

const toDateInput = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");

/**
 * D2 (IGDERP-300): draft-only contract edit.
 * The row action is rendered only for status = draft; the dialog itself
 * also refuses non-draft rows and the BE rejects ref edits on non-drafts.
 * Field set mirrors the create form (position title + grade via the D4
 * matrix, dates, salary, placements).
 */
export default function ContractEditDialog({ contract, open, onClose, onSuccess }: Props) {
  const [form, setForm] = useState({
    startDate: "",
    endDate: "",
    probationEndDate: "",
    basicSalary: "",
    positionId: "",
    gradeId: "",
    workingLocationIds: [] as string[],
    branchIds: [] as string[],
    primaryBranchId: "",
  });
  const [saving, setSaving] = useState(false);
  const [matrix, setMatrix] = useState<{
    titleCode: string;
    grades: { id: string; code: string; name: string }[];
  } | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(false);

  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  const { data: positions = [] } = useQuery({
    queryKey: ["positions-options"],
    queryFn: async () => {
      const res = await api.get("/positions", { params: { limit: 300 } });
      return (res.data?.data ?? []) as PositionOption[];
    },
    enabled: open,
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["branches-options"],
    queryFn: async () => {
      const res = await api.get("/branches");
      const body = res.data;
      return ((body?.data ?? body ?? []) as { id: string; code: string; name: string }[]).filter(Boolean);
    },
    enabled: open,
  });

  const { data: locations = [] } = useQuery({
    queryKey: ["working-locations-options"],
    queryFn: async () => {
      const res = await workingLocationsService.getAll();
      return res.data;
    },
    enabled: open,
  });

  // Prefill from the draft row when the dialog opens.
  useEffect(() => {
    if (!open || !contract) return;
    setSaving(false);
    setMatrix(null);
    let cancelled = false;
    (async () => {
      try {
        const full: any = await contractsService.getById(contract.id);
        if (cancelled) return;
        setForm({
          startDate: toDateInput(full.startDate),
          endDate: toDateInput(full.endDate),
          probationEndDate: toDateInput(full.probationEndDate),
          basicSalary: full.basicSalary === null || full.basicSalary === undefined ? "" : String(full.basicSalary),
          positionId: full.positionId ?? "",
          gradeId: full.gradeId ?? "",
          workingLocationIds: (full.contractWorkingLocations ?? []).map((c: any) => c.workingLocationId ?? c.workingLocation?.id).filter(Boolean),
          branchIds: (full.contractBranches ?? []).map((c: any) => c.branchId ?? c.branch?.id).filter(Boolean),
          primaryBranchId: (full.contractBranches ?? []).find((c: any) => c.isPrimary)?.branchId ?? full.primaryBranchId ?? "",
        });
        if (full.positionId) {
          try {
            setMatrixLoading(true);
            const res = await contractsService.getGradesByPosition(full.positionId);
            if (!cancelled) {
              setMatrix({ titleCode: res.titleCode, grades: res.grades ?? [] });
            }
          } catch {
            if (!cancelled) setMatrix(null);
          } finally {
            if (!cancelled) setMatrixLoading(false);
          }
        }
      } catch (e: any) {
        toast.error(e.response?.data?.message || "Gagal memuat kontrak");
        onClose();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contract?.id]);

  // IGDERP-380: one row per title — no family collapse, no positionId remap.
  const titleOptions = positions.map((p: PositionOption) => ({
    value: p.code,
    label: p.name,
    sub: p.rank === 6 ? "Staff · G1–G6" : `Level ${p.rank}`,
  }));

  const selectedPos = positions.find((p) => p.id === form.positionId) ?? null;
  const selectedTitle = selectedPos?.code ?? "";

  const allowedGrades = (() => {
    const m = matrix && matrix.titleCode === selectedTitle ? matrix : null;
    if (m) return m.grades;
    return (selectedPos?.positionGrades || [])
      .filter((p) => p.isActive)
      .map((p) => p.grade);
  })();

  const onTitleChange = async (titleCode: string) => {
    if (!titleCode) {
      setForm((f) => ({ ...f, positionId: "", gradeId: "" }));
      setMatrix(null);
      return;
    }
    const title = positions.find((p) => p.code === titleCode);
    if (!title) return;
    const allowed = (title.positionGrades || []).filter((p) => p.isActive).map((p) => p.grade);
    const targetGradeId =
      allowed.some((g) => g.id === form.gradeId) ? form.gradeId : (allowed[0]?.id ?? "");
    setForm((f) => ({ ...f, positionId: title.id, gradeId: targetGradeId }));
    try {
      setMatrixLoading(true);
      const res = await contractsService.getGradesByPosition(title.id);
      setMatrix({ titleCode: res.titleCode ?? titleCode, grades: res.grades ?? [] });
    } catch {
      setMatrix(null);
    } finally {
      setMatrixLoading(false);
    }
  };

  // IGDERP-380: grade never remaps the position — it snapshots the rung.
  const onGradeChange = (gradeId: string) => {
    set("gradeId", gradeId);
  };

  const matrixForTitle = matrix && matrix.titleCode === selectedTitle ? matrix : null;
  const gradeSource = matrixForTitle ? matrixForTitle.grades : allowedGrades;
  const gradeOptions = (gradeSource ?? []).map((g: any) => ({ value: g.id, label: g.code, sub: g.name }));
  const gradeDisabled = !selectedTitle || matrixLoading;
  const branchOptions = branches.map((b) => ({ value: b.id, label: b.code, sub: b.name }));
  const locationOptions = locations.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }));

  const isDraft = (contract?.status ?? "draft") === "draft";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contract) return;
    if (!isDraft) {
      toast.error("Hanya kontrak draft yang dapat diubah");
      return;
    }
    const missing: string[] = [];
    if (form.workingLocationIds.length < 1) missing.push("Working location");
    if (!form.positionId) missing.push("Posisi");
    if (!form.gradeId) missing.push("Grade");
    if (form.basicSalary === "") missing.push("Gaji pokok");
    if (form.branchIds.length < 1) missing.push("Branch penempatan");
    if (!form.startDate) missing.push("Tanggal mulai");
    if (missing.length > 0) {
      toast.error(`Lengkapi: ${missing.join(", ")}`);
      return;
    }
    setSaving(true);
    try {
      await contractsService.update(contract.id, {
        startDate: form.startDate,
        endDate: form.endDate === "" ? null : form.endDate,
        probationEndDate: form.probationEndDate === "" ? null : form.probationEndDate,
        basicSalary: form.basicSalary === "" ? null : Number(form.basicSalary),
        positionId: form.positionId === "" ? null : form.positionId,
        gradeId: form.gradeId === "" ? null : form.gradeId,
        workingLocationIds: form.workingLocationIds,
        branchIds: form.branchIds,
        primaryBranchId: form.primaryBranchId === "" ? null : form.primaryBranchId,
      } as any);
      toast.success("Kontrak draft berhasil diubah");
      onSuccess?.();
      onClose();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Gagal menyimpan perubahan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Ubah Kontrak Draft{contract ? ` · ${contract.contractNumber}` : ""}
          </DialogTitle>
        </DialogHeader>
        {!isDraft && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Hanya kontrak berstatus draft yang dapat diubah. Kontrak {contract?.status} adalah arsip.
          </div>
        )}
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Posisi (jabatan)</label>
            <SearchableSelect value={selectedTitle} onChange={onTitleChange} options={titleOptions} disabled={!isDraft} />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">
              Grade{matrixLoading ? " (memuat…)" : ""}
            </label>
            <SearchableSelect
              value={form.gradeId}
              onChange={onGradeChange}
              options={gradeOptions}
              disabled={!isDraft || gradeDisabled}
              emptyText={!selectedTitle ? "Pilih posisi dulu" : "Jabatan ini tanpa grade"}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Tanggal mulai</label>
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => set("startDate", e.target.value)}
              disabled={!isDraft}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Tanggal selesai</label>
            <input
              type="date"
              value={form.endDate}
              onChange={(e) => set("endDate", e.target.value)}
              disabled={!isDraft}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Probation selesai</label>
            <input
              type="date"
              value={form.probationEndDate}
              onChange={(e) => set("probationEndDate", e.target.value)}
              disabled={!isDraft}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Gaji pokok</label>
            <input
              value={form.basicSalary}
              onChange={(e) => set("basicSalary", e.target.value)}
              disabled={!isDraft}
              inputMode="numeric"
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Working location</label>
            <SearchableSelect
              multiple
              value={form.workingLocationIds}
              onChange={(v) => set("workingLocationIds", v)}
              options={locationOptions}
              disabled={!isDraft}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Branch penempatan</label>
            <SearchableSelect
              multiple
              value={form.branchIds}
              onChange={(v) => {
                const primaryBranchId = v.includes(form.primaryBranchId) ? form.primaryBranchId : (v[0] ?? "");
                setForm((f) => ({ ...f, branchIds: v, primaryBranchId }));
              }}
              options={branchOptions}
              disabled={!isDraft}
            />
          </div>
          {form.branchIds.length > 1 && (
            <div>
              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Branch primer</label>
              <SearchableSelect
                value={form.primaryBranchId}
                onChange={(v) => set("primaryBranchId", v)}
                options={branchOptions.filter((b) => form.branchIds.includes(b.value))}
                disabled={!isDraft}
              />
            </div>
          )}
          <div className="md:col-span-2 flex gap-2 justify-end pt-2">
            <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
            <Button type="submit" disabled={saving || !isDraft}>{saving ? "Menyimpan…" : "Simpan"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
