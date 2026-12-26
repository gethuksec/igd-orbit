import { useState } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormSelect } from '@/components/ui/form-select';
import KecamatanSearch from '@/components/KecamatanSearch';
import { api } from '@/services/api';

export interface QuickAddCustomerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (customer: any) => void;
}

const PHONE_RE = /^(?:\+62|0)[0-9]{9,12}$/;

const EMPTY_FORM = {
  greeting: '',
  name: '',
  phone: '',
  subdistrict: '',
  city: '',
  province: '',
};

function errorMessage(err: any): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.filter(Boolean).join(', ');
  if (typeof msg === 'string' && msg.trim()) return msg;
  return 'Gagal membuat pelanggan';
}

/**
 * Shared quick-add customer modal for PoS & Smart Repair. Searches national
 * kecamatan and stores subdistrict + city + province; returns the created
 * customer to the caller so it can be auto-selected.
 */
export function QuickAddCustomerDialog({
  open,
  onOpenChange,
  onCreated,
}: QuickAddCustomerDialogProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setForm(EMPTY_FORM);
    setError('');
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = async () => {
    setError('');
    const name = form.name.trim();
    const phone = form.phone.trim();
    if (!name) {
      setError('Nama wajib diisi.');
      return;
    }
    if (!phone) {
      setError('No. HP wajib diisi.');
      return;
    }
    if (!PHONE_RE.test(phone)) {
      setError('Format No. HP tidak valid. Gunakan 08… atau +62…');
      return;
    }

    setSaving(true);
    try {
      const response = await api.post('/customers', {
        greeting: form.greeting || undefined,
        name,
        phone,
        subdistrict: form.subdistrict || undefined,
        city: form.city || undefined,
        province: form.province || undefined,
      });
      const customer = response.data?.data || response.data;
      const enriched = {
        ...customer,
        greeting: customer?.greeting ?? (form.greeting || null),
        subdistrict: customer?.subdistrict ?? (form.subdistrict || null),
        city: customer?.city ?? (form.city || null),
        province: customer?.province ?? (form.province || null),
        kontak: customer?.kontak ?? customer?.phone ?? phone,
      };
      reset();
      toast.success('Pelanggan dibuat dan dipilih');
      onCreated(enriched);
      onOpenChange(false);
    } catch (err: any) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tambah Pelanggan</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Sapaan</Label>
              <FormSelect
                value={form.greeting}
                onValueChange={(greeting) => setForm((prev) => ({ ...prev, greeting }))}
                className="mt-1"
              >
                <option value="">—</option>
                <option value="mas">mas</option>
                <option value="mbak">mbak</option>
                <option value="bapak">bapak</option>
                <option value="ibu">ibu</option>
                <option value="toko">toko</option>
              </FormSelect>
            </div>
            <div className="col-span-2">
              <Label>
                <span className="text-red-500 dark:text-red-400">*</span> Nama
              </Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                className="mt-1"
              />
            </div>
          </div>
          <div>
            <Label>
              <span className="text-red-500 dark:text-red-400">*</span> No. HP
            </Label>
            <Input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              className="mt-1"
            />
            <p className="mt-1 text-xs text-muted-foreground">Format: 08… atau +62…</p>
          </div>
          <div>
            <Label>Kecamatan</Label>
            <KecamatanSearch
              value={form.subdistrict}
              city={form.city}
              province={form.province}
              onChange={(subdistrict) =>
                setForm((prev) => ({
                  ...prev,
                  subdistrict,
                  ...(subdistrict.trim().toUpperCase() === 'LAIN-LAIN' || !subdistrict ? { city: '', province: '' } : {}),
                }))
              }
              onPick={(hit) =>
                setForm((prev) => ({
                  ...prev,
                  subdistrict: hit.kecamatan,
                  city: hit.kabupaten,
                  province: hit.provinsi,
                }))
              }
              scope="nasional"
              placeholder="Pilih kecamatan"
              className="mt-1"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            Batal
          </Button>
          <Button type="button" onClick={submit} disabled={saving}>
            {saving ? 'Menyimpan…' : 'Simpan & Pilih'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default QuickAddCustomerDialog;
