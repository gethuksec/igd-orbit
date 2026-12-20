import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Wallet } from 'lucide-react';
import { BreadcrumbHeader } from '@/components/shared';
import CoaSelect from '@/components/shared/CoaSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/services/api';

interface APRow {
  id: string;
  poNumber: string;
  invoiceNumber?: string | null;
  orderDate?: string;
  dueDate?: string | null;
  supplier?: { id: string; name: string; supplierCode?: string } | null;
  branch?: { id: string; code?: string; name?: string } | null;
  total: number;
  paid: number;
  remaining: number;
  status: 'unpaid' | 'partial' | 'paid';
}

const PAY_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO', 'AO'];

function getCurrentUserRoles(): string[] {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return [];
    const user = JSON.parse(raw);
    if (Array.isArray(user?.roles) && user.roles.length > 0) {
      return user.roles
        .map((role: unknown) => {
          if (typeof role === 'string') return role;
          const r = role as { code?: string; role?: { code?: string } };
          return r?.role?.code || r?.code || '';
        })
        .filter(Boolean);
    }
    if (user?.role?.code) return [user.role.code];
  } catch {
    // Ignore malformed local storage
  }
  return [];
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount);

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString('id-ID') : '-';

export default function APList() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<APRow | null>(null);
  const [amount, setAmount] = useState('');
  const [coaId, setCoaId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');

  const canPay = useMemo(
    () => getCurrentUserRoles().some((role) => PAY_ROLES.includes(role.toUpperCase())),
    [],
  );

  const { data, isLoading } = useQuery({
    queryKey: ['purchasing-ap'],
    queryFn: async () => {
      const res = await api.get('/purchasing/ap');
      return res.data as { data: APRow[]; summary?: { total: number; paid: number; remaining: number } };
    },
  });

  const rows = useMemo(() => {
    const list = data?.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((row) =>
      [row.poNumber, row.invoiceNumber, row.supplier?.name]
        .filter(Boolean)
        .some((value) => (value as string).toLowerCase().includes(q)),
    );
  }, [data, search]);

  const summary = data?.summary ?? {
    total: rows.reduce((s, r) => s + r.total, 0),
    paid: rows.reduce((s, r) => s + r.paid, 0),
    remaining: rows.reduce((s, r) => s + r.remaining, 0),
  };

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error('PO belum dipilih');
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) throw new Error('Jumlah pembayaran harus lebih dari 0');
      if (value > selected.remaining) throw new Error('Jumlah pembayaran melebihi sisa hutang');
      if (!coaId) throw new Error('Akun Kas/Bank wajib dipilih');
      const res = await api.post(`/purchasing/ap/${selected.id}/payment`, {
        amount: value,
        coaId,
        paymentDate,
        notes: notes.trim() || undefined,
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchasing-ap'] });
      toast.success('Pembayaran hutang berhasil dicatat');
      setSelected(null);
      setAmount('');
      setCoaId('');
      setNotes('');
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || error?.message || 'Gagal mencatat pembayaran');
    },
  });

  const openPayment = (row: APRow) => {
    setSelected(row);
    setAmount(String(row.remaining));
    setCoaId('');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setNotes('');
  };

  const badgeVariant = (status: APRow['status']) =>
    status === 'paid' ? 'default' : status === 'partial' ? 'outline' : 'destructive';

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Hutang Pembelian (AP)" subtitle="Daftar hutang supplier dan pembayaran" />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[
          { label: 'Total Hutang', value: summary.total },
          { label: 'Sudah Dibayar', value: summary.paid },
          { label: 'Sisa Hutang', value: summary.remaining },
        ].map((item) => (
          <Card key={item.label}>
            <CardContent className="flex items-center justify-between p-4">
              <span className="text-sm text-muted-foreground">{item.label}</span>
              <span className="text-lg font-bold">{formatCurrency(item.value)}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari PO / invoice / supplier..."
              className="max-w-xs"
            />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>PO / Invoice</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Jatuh Tempo</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Dibayar</TableHead>
                <TableHead className="text-right">Sisa</TableHead>
                <TableHead>Status</TableHead>
                {canPay && <TableHead className="text-right">Aksi</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={canPay ? 8 : 7} className="py-10 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={canPay ? 8 : 7} className="py-10 text-center text-muted-foreground">
                    <Wallet className="mx-auto mb-2 h-6 w-6" />
                    Tidak ada hutang pembelian
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <div className="font-medium">{row.poNumber}</div>
                      <div className="text-xs text-muted-foreground">{row.invoiceNumber || '-'}</div>
                    </TableCell>
                    <TableCell>{row.supplier?.name || '-'}</TableCell>
                    <TableCell>{formatDate(row.dueDate)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.total)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.paid)}</TableCell>
                    <TableCell className="text-right font-semibold">{formatCurrency(row.remaining)}</TableCell>
                    <TableCell>
                      <Badge variant={badgeVariant(row.status)}>{row.status}</Badge>
                    </TableCell>
                    {canPay && (
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={row.remaining <= 0}
                          onClick={() => openPayment(row)}
                        >
                          Bayar
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pembayaran Hutang</DialogTitle>
            <DialogDescription>
              {selected?.poNumber} — sisa {formatCurrency(selected?.remaining ?? 0)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ap-amount">Jumlah</Label>
              <Input
                id="ap-amount"
                type="number"
                min="0"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Akun Kas/Bank</Label>
              <CoaSelect
                allowedAccountTypes={['ASSET']}
                accountSubType="Kas/Bank"
                value={coaId}
                onChange={setCoaId}
                placeholder="Pilih akun Kas/Bank…"
                selectSize="sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-date">Tanggal Bayar</Label>
              <Input
                id="ap-date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-notes">Catatan</Label>
              <Input
                id="ap-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opsional"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>
              Batal
            </Button>
            <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending}>
              {payMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Pembayaran
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
