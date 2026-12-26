import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, Loader2, Warehouse as WarehouseIcon } from "lucide-react";
import { warehousesService } from "../../services/warehouses.service";
import type { WarehouseInput } from "../../services/warehouses.service";
import { branchesService } from "../../services/branches.service";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { FormSelect } from '@/components/ui/form-select';
import WilayahCascade from '@/components/WilayahCascade';

interface WarehouseFormData {
  name: string;
  code: string;
  type: "GOOD" | "BAD" | "MARKETPLACE";
  scope: "OUTLET" | "SYSTEM";
  outletId: string;
  // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
  showOnPos: boolean;
  showOnSr: boolean;
  sector: "SALES" | "SERVICE" | "GENERAL";
  subdistrict: string;
  city: string;
  province: string;
  address: string;
  phone: string;
  email: string;
  contactPerson: string;
  mobilePhone: string;
  isActive: boolean;
}

const defaultForm: WarehouseFormData = {
  name: "",
  code: "",
  type: "GOOD",
  scope: "OUTLET",
  outletId: "",
  showOnPos: true,
  showOnSr: true,
  sector: "GENERAL",
  subdistrict: "",
  city: "",
  province: "",
  address: "",
  phone: "",
  email: "",
  contactPerson: "",
  mobilePhone: "",
  isActive: true,
};

interface WarehouseFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Warehouse id when editing; undefined = create mode */
  warehouseId?: string;
}

export default function WarehouseFormModal({ open, onClose, warehouseId }: WarehouseFormModalProps) {
  const queryClient = useQueryClient();
  // IGDERP-377: snapshot the edit target when the dialog opens (render-phase,
  // so the very first open render already uses it — no stale-mode flash).
  // The parent clears warehouseId synchronously on close, which used to flip
  // this dialog into "Tambah Gudang" create mode while the close animation
  // was still visible — a second Simpan click in that window fired a stray
  // POST that 409d and left the dialog stuck in create mode.
  const [snap, setSnap] = useState<{ wasOpen: boolean; id: string | undefined }>({
    wasOpen: false,
    id: undefined,
  });
  if (open !== snap.wasOpen) {
    setSnap({ wasOpen: open, id: open ? warehouseId : snap.id });
  }
  const submitId = snap.id;
  const isEdit = Boolean(submitId);
  // IGDERP-377: single-flight lock — the isPending flag only exists on the
  // next render, so a same-tick double-click would still slip a second
  // mutate through. The ref blocks it synchronously.
  const submitLock = useRef(false);

  const [form, setForm] = useState<WarehouseFormData>({ ...defaultForm });
  const [loaded, setLoaded] = useState(false);

  const { data: warehouse, isLoading: loadingWarehouse } = useQuery({
    queryKey: ["warehouse", submitId],
    queryFn: () => warehousesService.getById(submitId!),
    enabled: isEdit && open,
  });

  // Reset + hydrate whenever the modal opens
  useEffect(() => {
    if (open) {
      setLoaded(false);
      setForm({ ...defaultForm });
      submitLock.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (warehouse && !loaded) {
      setForm({
        name: warehouse.name || "",
        code: warehouse.code || "",
        type: (warehouse as any).isMarketplace === true ? "MARKETPLACE" : warehouse.type || "GOOD",
        scope: warehouse.scope || "OUTLET",
        outletId: warehouse.outletId || "",
        // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
        showOnPos: (warehouse as any).showOnPos !== false,
        showOnSr: (warehouse as any).showOnSr !== false,
        sector: (["SALES", "SERVICE", "GENERAL"] as string[]).includes((warehouse as any).sector)
          ? (warehouse as any).sector
          : "GENERAL",
        subdistrict: (warehouse as any).subdistrict || "",
        city: warehouse.city || "",
        province: (warehouse as any).province || "",
        address: warehouse.address || "",
        phone: warehouse.phone || "",
        email: warehouse.email || "",
        contactPerson: warehouse.contactPerson || "",
        mobilePhone: warehouse.mobilePhone || "",
        isActive: warehouse.isActive !== false,
      });
      setLoaded(true);
    }
  }, [warehouse, loaded]);

  const { data: outletsData } = useQuery({
    queryKey: ["branches-active", { salesOnly: true }],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
  });
  const outlets = outletsData || [];

  const saveMutation = useMutation({
    mutationFn: (data: WarehouseFormData) => {
      // MARKETPLACE is a SYSTEM + GOOD-flagged warehouse; everything else
      // passes scope/type straight through.
      const mp = data.type === "MARKETPLACE";
      const scope = mp ? "SYSTEM" : data.scope;
      const { type: _kind, ...rest } = data;
      const submitData: WarehouseInput = {
        ...rest,
        type: mp || _kind === "MARKETPLACE" ? "GOOD" : _kind,
        scope,
        isMarketplace: mp ? true : data.type === "GOOD" && scope === "SYSTEM" ? false : undefined,
        outletId: scope === "SYSTEM" ? null : data.outletId || undefined,
        // Creation is always active; status is only editable on edit.
        isActive: isEdit ? data.isActive : true,
      };
      if (isEdit) {
        return warehousesService.update(submitId!, submitData);
      }
      return warehousesService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["warehouses"] });
      queryClient.invalidateQueries({ queryKey: ["pos-warehouses"] });
      toast.success(isEdit ? "Gudang berhasil diupdate" : "Gudang berhasil ditambahkan");
      onClose();
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Block re-submit while a save is in flight (double-click / Enter
    // repeat) — the in-flight request already owns this snapshot. The lock
    // stays held after a SUCCESS so clicks landing in the close animation
    // can't fire a duplicate save; it is released on the next open (above)
    // or on error (below).
    if (submitLock.current || saveMutation.isPending) return;
    submitLock.current = true;
    saveMutation.mutate(form, {
      onError: () => {
        submitLock.current = false;
      },
    });
  };

  const inputCls =
    "w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent";
  const labelCls = "block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl max-h-[min(640px,90vh)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <WarehouseIcon className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            {isEdit ? "Edit Gudang" : "Tambah Gudang"}
            {isEdit && warehouse?.code ? (
              <span className="text-xs font-normal text-muted-foreground">Kode: {warehouse.code}</span>
            ) : null}
          </DialogTitle>
        </DialogHeader>

        {isEdit && loadingWarehouse ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelCls}>
                Nama Gudang <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputCls}
                placeholder="Nama gudang"
              />
            </div>
            <div>
              <label className={labelCls}>Kode</label>
              <input
                data-caps="off"
                type="text"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className={inputCls}
                placeholder="Kosongkan untuk otomatis (WH-XXXXXXXX)"
              />
            </div>
            <div>
              <label className={labelCls}>
                Scope Gudang <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <FormSelect
                required
                value={form.scope}
                onChange={(e) => {
                  const scope = e.target.value as "OUTLET" | "SYSTEM";
                  setForm({
                    ...form,
                    scope,
                    // MARKETPLACE only exists under SYSTEM.
                    type: scope === "OUTLET" && form.type === "MARKETPLACE" ? "GOOD" : form.type,
                    outletId: scope === "SYSTEM" ? "" : form.outletId,
                  });
                }}
              >
                <option value="OUTLET">OUTLET — milik satu outlet</option>
                <option value="SYSTEM">SYSTEM — system-wide (central)</option>
              </FormSelect>
            </div>
            <div>
              <label className={labelCls}>
                Jenis Gudang <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <FormSelect
                required
                value={form.type}
                onChange={(e) => {
                  const type = e.target.value as "GOOD" | "BAD" | "MARKETPLACE";
                  setForm({ ...form, type });
                }}
              >
                {form.scope === "OUTLET" ? (
                  <>
                    <option value="GOOD">GOOD — Stok normal</option>
                    <option value="BAD">BAD — Bad stock outlet</option>
                  </>
                ) : (
                  <>
                    <option value="GOOD">GOOD — Central Good Stock</option>
                    <option value="BAD">BAD — Central Bad Stock</option>
                    <option value="MARKETPLACE">MARKETPLACE — Gudang marketplace</option>
                  </>
                )}
              </FormSelect>
            </div>
            {form.scope === "OUTLET" ? (
              <div>
                <label className={labelCls}>
                  Outlet <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <FormSelect
                  required
                  value={form.outletId}
                  onChange={(e) => setForm({ ...form, outletId: e.target.value })}
                >
                  <option value="">Pilih outlet...</option>
                  {outlets.map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </FormSelect>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-3 text-sm text-amber-900 dark:text-amber-100">
                {form.type === "BAD"
                  ? "Central Bad Stock adalah satu gudang system-wide tanpa outlet pemilik."
                  : form.type === "MARKETPLACE"
                    ? "Gudang marketplace khusus — satu gudang system-wide aktif. Rak RAK-M0001…, avalon ACCA00001-M."
                    : "Central Good Stock adalah satu gudang system-wide tanpa outlet pemilik."}
              </div>
            )}
            <WilayahCascade
              value={{
                province: form.province,
                city: form.city,
                subdistrict: form.subdistrict,
              }}
              onChange={(next) => setForm({ ...form, ...next })}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Telepon</label>
                <input
                  data-caps="off"
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className={inputCls}
                  placeholder="Telepon gudang"
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Alamat</label>
              <Textarea
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                rows={2}
                className={inputCls}
                placeholder="Alamat gudang (opsional)"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Email</label>
                <input
                  data-caps="off"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={inputCls}
                  placeholder="Email (opsional)"
                />
              </div>
              <div>
                <label className={labelCls}>Contact Person</label>
                <Input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  className={inputCls}
                  placeholder="Nama contact person"
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>No. HP</label>
              <input
                data-caps="off"
                type="text"
                value={form.mobilePhone}
                onChange={(e) => setForm({ ...form, mobilePhone: e.target.value })}
                className={inputCls}
                placeholder="No. HP contact person"
              />
            </div>
            {/* IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Sektor</label>
                <FormSelect
                  value={form.sector}
                  onChange={(e) => setForm({ ...form, sector: e.target.value as "SALES" | "SERVICE" | "GENERAL" })}
                >
                  <option value="SALES">SALES — sektor sales (SE)</option>
                  <option value="SERVICE">SERVICE — sektor service/sparepart (CS)</option>
                  <option value="GENERAL">GENERAL — umum</option>
                </FormSelect>
              </div>
              <div>
                <label className={labelCls}>Tampil di</label>
                <label className="flex items-center gap-2 text-sm cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={form.showOnPos}
                    onChange={(e) => setForm({ ...form, showOnPos: e.target.checked })}
                    className="h-4 w-4 rounded"
                  />
                  <span>PoS (penjualan)</span>
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={form.showOnSr}
                    onChange={(e) => setForm({ ...form, showOnSr: e.target.checked })}
                    className="h-4 w-4 rounded"
                  />
                  <span>Smart Repair (service)</span>
                </label>
              </div>
            </div>
            {isEdit && (
              <div>
                <label className={labelCls}>Status</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, isActive: !prev.isActive }))}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                      form.isActive ? "bg-green-500" : "bg-gray-300 dark:bg-gray-600"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        form.isActive ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    {form.isActive ? "Aktif" : "Tidak Aktif"}
                  </span>
                </div>
              </div>
            )}
            <div className="flex gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={onClose}
                disabled={saveMutation.isPending}
              >
                Batal
              </Button>
              <Button
                type="submit"
                className="flex-1"
                disabled={saveMutation.isPending}
              >
                {saveMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Simpan
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
