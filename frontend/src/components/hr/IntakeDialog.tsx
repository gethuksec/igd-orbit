import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { contractsService, type ContractType } from "@/services/contracts.service";
import { workingLocationsService } from "@/services/working-locations.service";
import SearchableSelect from "@/components/shared/SearchableSelect";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { FormSelect } from '@/components/ui/form-select';

export type IntakeMode = "kontrak" | "karyawan";
export type EntryType = "new" | "update";

interface Props {
  open: boolean;
  mode: IntakeMode;
  onClose: () => void;
  onSuccess?: () => void;
  defaultEmployeeId?: string;
}

interface PositionOption {
  id: string;
  code: string;
  name: string;
  rank: number;
  defaultRoleId: string | null;
  positionGrades?: { isActive: boolean; grade: { id: string; code: string; name: string } }[];
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const emptyForm = {
  entryType: "new" as EntryType,
  contractNumber: "",
  fullName: "",
  nik: "",
  email: "",
  password: "",
  employeeId: "",
  previousContractId: "",
  positionId: "",
  gradeId: "",
  type: "trial" as ContractType,
  startDate: "",
  endDate: "",
  workingLocationIds: [] as string[],
  basicSalary: "",
  branchIds: [] as string[],
  primaryBranchId: "",
  roleId: "",
  changeReason: "",
};

/**
 * Single HR intake dialog (IGDERP-270). Title follows the calling menu via
 * `mode`: Kontrak menu → "Kontrak Baru" (standalone row or chained update
 * for an existing employee), Karyawan menu → "Karyawan Baru" (user +
 * employee + first contract + branches + access in one transaction).
 *
 * Contract status is automatic: started (start ≤ today) → active,
 * otherwise draft. IGDERP-380: one row per title — the grade dropdown is
 * filtered to the title's active pivot rungs; positionId never remaps.
 */
export default function IntakeDialog({ open, mode, onClose, onSuccess, defaultEmployeeId }: Props) {
  const [form, setForm] = useState({ ...emptyForm });
  const [roleTouched, setRoleTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [matrix, setMatrix] = useState<{
    titleCode: string;
    grades: { id: string; code: string; name: string; rank?: number }[];
  } | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ ...emptyForm, employeeId: defaultEmployeeId ?? "" });
      setRoleTouched(false);
      setSaving(false);
      setMatrix(null);
    }
  }, [open, mode, defaultEmployeeId]);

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

  const { data: roles = [] } = useQuery({
    queryKey: ["roles-options"],
    queryFn: async () => {
      const res = await api.get("/roles", { params: { limit: 100 } });
      const body = res.data;
      return ((body?.data ?? body ?? []) as { id: string; code: string; name: string }[]);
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

  const { data: employees = [] } = useQuery({
    queryKey: ["employees-options"],
    queryFn: async () => {
      const res = await api.get("/users", { params: { limit: 100, includeEmployee: true } });
      const body = res.data;
      const rows = body?.data?.data ?? body?.data ?? body ?? [];
      return (Array.isArray(rows) ? rows : []).filter((u: any) => u.employee);
    },
    enabled: open && mode === "kontrak",
  });

  const { data: chain = [] } = useQuery({
    queryKey: ["contract-chain", form.employeeId],
    queryFn: async () => {
      const res = await contractsService.getChain(form.employeeId);
      return res.data;
    },
    enabled: open && mode === "kontrak" && !!form.employeeId,
  });

  const autoStatus = form.startDate && form.startDate <= todayISO() ? "active" : "draft";

  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  // IGDERP-380: one row per title — no family collapse, no positionId remap.
  // Grade options are the title's active pivot rungs (BE matrix when loaded,
  // else the positionGrades already on the option row).
  const titleOptions = positions.map((p) => ({
    value: p.code,
    label: p.name,
    sub: p.rank === 6 ? "Staff · G1–G6" : `Level ${p.rank}`,
  }));

  const selectedPos = positions.find((p) => p.id === form.positionId) ?? null;
  const selectedTitle = selectedPos?.code ?? "";
  const allowedGrades = (() => {
    if (matrix && matrix.titleCode === selectedTitle) return matrix.grades;
    return (selectedPos?.positionGrades || [])
      .filter((p) => p.isActive)
      .map((p) => p.grade);
  })();

  const reloadMatrix = async (positionId: string, titleCode: string) => {
    setMatrixLoading(true);
    try {
      const res = await contractsService.getGradesByPosition(positionId);
      setMatrix({ titleCode: res.titleCode ?? titleCode, grades: res.grades ?? [] });
    } catch {
      // Best-effort: fall back to the positionGrades on the option row.
      setMatrix(null);
    } finally {
      setMatrixLoading(false);
    }
  };

  const onTitleChange = async (titleCode: string) => {
    if (!titleCode) {
      setForm((f) => ({ ...f, positionId: "", gradeId: "" }));
      setMatrix(null);
      return;
    }
    const title = positions.find((p) => p.code === titleCode);
    if (!title) return;
    // Keep the current grade when it stays allowed, else take the first rung.
    const allowed = (title.positionGrades || []).filter((p) => p.isActive).map((p) => p.grade);
    const targetGradeId =
      allowed.some((g) => g.id === form.gradeId) ? form.gradeId : (allowed[0]?.id ?? "");
    setForm((f) => ({ ...f, positionId: title.id, gradeId: targetGradeId }));
    void reloadMatrix(title.id, titleCode);
    if (mode !== "karyawan" || roleTouched || !title) return;
    try {
      const res = await contractsService.suggestRole(title.id);
      if (res.suggestedRole) set("roleId", res.suggestedRole.id);
    } catch {
      /* suggestion is best-effort */
    }
  };

  const onEmployeeChange = (employeeId: string) => {
    setForm((f) => ({ ...f, employeeId, previousContractId: "" }));
  };

  // Auto-select the latest contract once the chain loads (update entries).
  useEffect(() => {
    if (mode === "kontrak" && form.entryType === "update" && form.employeeId && chain.length > 0) {
      setForm((f) => (f.previousContractId ? f : { ...f, previousContractId: chain[0].id }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chain, mode, form.entryType, form.employeeId]);

  // IGDERP-380: grade never remaps the position — it snapshots the rung.
  const onGradeChange = (gradeId: string) => set("gradeId", gradeId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = (v: string) => (v === "" ? undefined : v);
    setSaving(true);
    try {
      if (mode === "karyawan") {
        if (!form.fullName || !form.nik.trim() || !form.email || !form.password) {
          toast.error("Nama, NIP, email, dan password wajib diisi");
          return;
        }
        await contractsService.intake({
          fullName: form.fullName,
          nik: form.nik.trim(),
          email: form.email,
          password: form.password,
          type: form.type,
          startDate: form.startDate,
          endDate: norm(form.endDate),
          workingLocationIds: form.workingLocationIds,
          basicSalary: form.basicSalary === "" ? undefined : Number(form.basicSalary),
          positionId: norm(form.positionId),
          gradeId: norm(form.gradeId),
          branchIds: form.branchIds,
          primaryBranchId: norm(form.primaryBranchId),
          roleId: norm(form.roleId),
          status: autoStatus,
        });
        toast.success("Karyawan berhasil ditambahkan");
      } else {
        if (!form.employeeId) {
          toast.error("Karyawan wajib dipilih");
          return;
        }
        if (form.entryType === "update" && !form.previousContractId) {
          toast.error("Kontrak sebelumnya wajib dipilih");
          return;
        }
        await contractsService.create({
          employeeId: form.employeeId,
          ...(form.entryType === "new"
            ? { contractNumber: norm(form.contractNumber) }
            : {
                previousContractId: form.previousContractId,
                changeReason: norm(form.changeReason),
              }),
          type: form.type,
          startDate: form.startDate,
          endDate: norm(form.endDate),
          workingLocationIds: form.workingLocationIds,
          basicSalary: form.basicSalary === "" ? undefined : Number(form.basicSalary),
          positionId: norm(form.positionId),
          gradeId: norm(form.gradeId),
          status: autoStatus as any,
          branchIds: form.branchIds,
          primaryBranchId: norm(form.primaryBranchId),
        });
        toast.success("Kontrak berhasil ditambahkan");
      }
      onSuccess?.();
      onClose();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  const title = mode === "kontrak" ? "Kontrak Baru" : "Karyawan Baru";

  const employeeOptions = employees.map((u: any) => ({
    value: u.employee.id as string,
    label: `${u.employee.nik} — ${u.fullName || u.email}`,
  }));
  const branchOptions = branches.map((b) => ({ value: b.id, label: b.code, sub: b.name }));
  const locationOptions = locations.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }));
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.code, sub: r.name }));
  // IGDERP-380: grade options = the title's active pivot rungs.
  // Non-staff titles expose G1 only.
  const matrixForTitle = matrix && matrix.titleCode === selectedTitle ? matrix : null;
  const gradeSource = matrixForTitle ? matrixForTitle.grades : allowedGrades;
  const gradeOptions = (gradeSource ?? []).map((g: any) => ({ value: g.id, label: g.code, sub: g.name }));
  const gradeDisabled = !selectedTitle || matrixLoading;
  const chainOptions = chain.map((c: any) => ({
    value: c.id,
    label: `${c.contractNumber} · ${c.type}`,
    sub: c.status,
  }));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {mode === "kontrak" && (
            <div className="md:col-span-2 flex gap-2">
              {(["new", "update"] as EntryType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => set("entryType", t)}
                  className={`flex-1 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                    form.entryType === t
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-primary-400"
                  }`}
                >
                  {t === "new" ? "Kontrak baru" : "Update kontrak"}
                </button>
              ))}
            </div>
          )}

          <div className="md:col-span-2 pt-1 border-t border-gray-100 dark:border-gray-800">
            <h4 className="text-xs font-bold uppercase tracking-wide text-gray-400 dark:text-gray-500">
              {mode === "karyawan" ? "Data karyawan" : "Karyawan"}
            </h4>
          </div>
          {mode === "karyawan" ? (
            <>
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Nama lengkap</label>
                <input value={form.fullName} onChange={(e) => set("fullName", e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              <div>
                {/* IGDERP-298 (C): NIP is the employee number — no auto EMP-xxxx. */}
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">NIP</label>
                <input value={form.nik} onChange={(e) => set("nik", e.target.value)}
                  placeholder="IGD.26-0001"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Email login</label>
                <input value={form.email} onChange={(e) => set("email", e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Password</label>
                <input type="password" value={form.password} onChange={(e) => set("password", e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Role akses</label>
                <SearchableSelect
                  value={form.roleId}
                  onChange={(v) => { setRoleTouched(true); set("roleId", v); }}
                  options={roleOptions}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Karyawan</label>
                <SearchableSelect
                  value={form.employeeId}
                  onChange={onEmployeeChange}
                  options={employeeOptions}
                />
              </div>
              {form.entryType === "new" ? (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Nomor kontrak</label>
                  <input value={form.contractNumber} onChange={(e) => set("contractNumber", e.target.value)}
                    placeholder="Otomatis bila kosong"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Kontrak sebelumnya</label>
                    <SearchableSelect
                      value={form.previousContractId}
                      onChange={(v) => set("previousContractId", v)}
                      options={chainOptions}
                      disabled={!form.employeeId}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Alasan</label>
                    <input value={form.changeReason} onChange={(e) => set("changeReason", e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
                  </div>
                </>
              )}
            </>
          )}

          <div className="md:col-span-2 pt-1 border-t border-gray-100 dark:border-gray-800">
            <h4 className="text-xs font-bold uppercase tracking-wide text-gray-400 dark:text-gray-500">Kontrak</h4>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Posisi (jabatan)</label>
            <SearchableSelect
              value={selectedTitle}
              onChange={onTitleChange}
              options={titleOptions}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">
              Grade{matrixLoading ? " (memuat…)" : ""}
            </label>
            <SearchableSelect
              value={form.gradeId}
              onChange={onGradeChange}
              options={gradeOptions}
              disabled={gradeDisabled}
              emptyText={!selectedTitle ? "Pilih posisi dulu" : "Jabatan ini tanpa grade"}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Tipe kontrak</label>
            <FormSelect value={form.type} onChange={(e) => {
              const t = e.target.value as ContractType;
              setForm((f) => ({ ...f, type: t, endDate: t === "pkwtt" ? "" : f.endDate }));
            }}>
              <option value="trial">Trial</option>
              <option value="probation">Probation</option>
              <option value="pkwt">PKWT</option>
              <option value="pkwtt">PKWTT</option>
            </FormSelect>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Tanggal mulai</label>
            <input type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
          </div>
          {form.type !== "pkwtt" && (
            <div>
              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Tanggal selesai</label>
              <input type="date" value={form.endDate} onChange={(e) => set("endDate", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
            </div>
          )}
          <div className="md:col-span-2 pt-1 border-t border-gray-100 dark:border-gray-800">
            <h4 className="text-xs font-bold uppercase tracking-wide text-gray-400 dark:text-gray-500">Penempatan</h4>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Working location</label>
            <SearchableSelect
              multiple
              value={form.workingLocationIds}
              onChange={(v) => set("workingLocationIds", v)}
              options={locationOptions}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Gaji pokok</label>
            <input value={form.basicSalary} onChange={(e) => set("basicSalary", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Branch penempatan</label>
            <SearchableSelect
              multiple
              value={form.branchIds}
              onChange={(v) => {
                const primaryBranchId = v.includes(form.primaryBranchId)
                  ? form.primaryBranchId
                  : (v[0] ?? "");
                setForm((f) => ({ ...f, branchIds: v, primaryBranchId }));
              }}
              options={branchOptions}
            />
          </div>
          {form.branchIds.length > 1 && (
            <div>
              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Branch primer</label>
              <SearchableSelect
                value={form.primaryBranchId}
                onChange={(v) => set("primaryBranchId", v)}
                options={branchOptions.filter((b) => form.branchIds.includes(b.value))}
              />
            </div>
          )}

          <div className="md:col-span-2 flex gap-2 justify-end pt-2">
            <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
            <Button type="submit" disabled={saving}>{saving ? "Menyimpan…" : "Simpan"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
