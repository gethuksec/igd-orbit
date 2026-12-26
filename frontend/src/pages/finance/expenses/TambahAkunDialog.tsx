import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormSelect } from '@/components/ui/form-select';

interface TambahAkunDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expenseHeaders: Array<{ id: string; code: string; name: string }>;
  fetchNextCode: (parentId: string) => Promise<{ prefix: string; suffix: string; fullCode: string }>;
  createAccount: (payload: {
    parent_id: string;
    code: string;
    name: string;
    description?: string;
  }) => Promise<{ id: string; code: string; name: string }>;
  onCreated: (account: { id: string; code: string; name: string }) => void;
}

function extractErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;

  if (error && typeof error === 'object') {
    const err = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = err.response?.data?.message ?? err.response?.data?.error ?? err.message;

    if (Array.isArray(raw)) {
      const joined = raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join(', ');
      if (joined) return joined;
    } else if (typeof raw === 'string' && raw.trim()) {
      return raw;
    }
  }

  return fallback;
}

export function TambahAkunDialog({
  open,
  onOpenChange,
  expenseHeaders,
  fetchNextCode,
  createAccount,
  onCreated,
}: TambahAkunDialogProps) {
  const [groupId, setGroupId] = useState('');
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [name, setName] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const codeRequestRef = useRef(0);
  const latestRef = useRef({ expenseHeaders, fetchNextCode });
  latestRef.current = { expenseHeaders, fetchNextCode };

  const firstHeaderId = expenseHeaders[0]?.id ?? '';

  const resetFields = useCallback(() => {
    codeRequestRef.current += 1;
    setGroupId('');
    setPrefix('');
    setSuffix('');
    setName('');
    setLoadingCode(false);
    setFormError(null);
  }, []);

  const loadNextCode = useCallback(async (parentId: string) => {
    const requestId = ++codeRequestRef.current;
    setLoadingCode(true);
    setFormError(null);

    try {
      const result = await latestRef.current.fetchNextCode(parentId);
      if (codeRequestRef.current !== requestId) return;
      setPrefix(result.prefix ?? '');
      setSuffix(result.suffix ?? '');
    } catch {
      if (codeRequestRef.current !== requestId) return;
      const header = latestRef.current.expenseHeaders.find((item) => item.id === parentId);
      setPrefix(header ? `${header.code}-` : '');
      setSuffix('');
      setFormError('Gagal memuat kode akun otomatis. Silakan isi kode secara manual.');
    } finally {
      if (codeRequestRef.current === requestId) {
        setLoadingCode(false);
      }
    }
  }, []);

  // Start with the first expense header each time the dialog opens.
  useEffect(() => {
    if (!open) return;

    codeRequestRef.current += 1;
    setGroupId(firstHeaderId);
    setPrefix('');
    setSuffix('');
    setName('');
    setFormError(null);
    setLoadingCode(false);

    if (firstHeaderId) {
      void loadNextCode(firstHeaderId);
    }
  }, [open, firstHeaderId, loadNextCode]);

  const handleGroupChange = (nextGroupId: string) => {
    setGroupId(nextGroupId);
    setFormError(null);

    if (nextGroupId) {
      void loadNextCode(nextGroupId);
    } else {
      codeRequestRef.current += 1;
      setPrefix('');
      setSuffix('');
      setLoadingCode(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;

    if (!groupId) {
      setFormError('Grup Akun wajib dipilih.');
      return;
    }
    if (!prefix.trim() || !suffix.trim()) {
      setFormError('Kode Akun wajib diisi.');
      return;
    }
    if (!name.trim()) {
      setFormError('Nama Akun wajib diisi.');
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const created = await createAccount({
        parent_id: groupId,
        code: `${prefix}${suffix.trim()}`,
        name: name.trim(),
      });
      onCreated(created);
      resetFields();
      onOpenChange(false);
    } catch (error) {
      setFormError(
        extractErrorMessage(error, 'Gagal menyimpan akun. Kode mungkin sudah digunakan.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>Akun</DialogTitle>
            <DialogDescription className="sr-only">Tambah Akun</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-5">
            <div className="grid gap-1.5">
              <Label htmlFor="tambah-akun-group">Grup Akun</Label>
              <FormSelect
                id="tambah-akun-group"
                value={groupId}
                onValueChange={handleGroupChange}
                placeholder="Silakan pilih"
                disabled={submitting}
              >
                {expenseHeaders.map((header) => (
                  <option key={header.id} value={header.id}>
                    {header.code} - {header.name}
                  </option>
                ))}
              </FormSelect>
            </div>

            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-12">
              <div className="flex flex-col gap-1.5 sm:col-span-5">
                <Label htmlFor="tambah-akun-code-suffix">
                  Kode Akun <span className="text-destructive">*</span>
                </Label>
                <div className="flex items-center gap-2">
                  <div className="relative w-24 shrink-0">
                    <Input
                      value={prefix}
                      readOnly
                      aria-label="Prefix kode akun"
                      placeholder="—"
                      className="w-full bg-muted pr-8 font-mono tabular-nums text-muted-foreground"
                      data-caps="off"
                    />
                    {loadingCode && (
                      <Loader2
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
                      />
                    )}
                  </div>
                  <Input
                    id="tambah-akun-code-suffix"
                    value={suffix}
                    onChange={(e) => setSuffix(e.target.value)}
                    aria-label="Kode akun"
                    disabled={submitting || loadingCode}
                    className="min-w-0 flex-1 font-mono tabular-nums"
                    data-caps="off"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-7">
                <Label htmlFor="tambah-akun-name">
                  Nama Akun <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="tambah-akun-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={submitting}
                  autoComplete="off"
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Contoh: Beban Listrik, Beban Gaji, Beban Operasional, dll.
            </p>

            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Tutup
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
