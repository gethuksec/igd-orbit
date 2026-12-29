import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RotateCcw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { serviceOrdersService } from '@/services/service-orders.service';
import ServiceOrderReadOnlyView from '@/components/services/ServiceOrderReadOnlyView';
import PatternPad from '@/components/services/PatternPad';
import { LOCK_TYPE_LABELS } from '@/components/services/LockModal';
import { usePermissions } from '@/hooks/usePermissions';

export default function ServiceOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission, userRoles } = usePermissions();
  const canCreateReturn = hasPermission('service.return.create');
  const canRevealLock =
    hasPermission('action.service.smart_repair.work') ||
    hasPermission('action.service.edit') ||
    (userRoles as string[]).some(
      (role) =>
        typeof role === 'string' &&
        (['SUPERADMIN', 'OWNER', 'HS', 'SPV'].includes(role) ||
          role.startsWith('SPV-')),
    );

  const [openVoid, setOpenVoid] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [openLockView, setOpenLockView] = useState(false);
  const [lockReveal, setLockReveal] = useState<{ lockType: string; value: string | null } | null>(null);
  const [showLockValue, setShowLockValue] = useState(false);
  const [lockLoading, setLockLoading] = useState(false);

  const { data: order, isLoading } = useQuery({
    queryKey: ['service-order', id],
    queryFn: () => serviceOrdersService.getById(id!),
    enabled: !!id,
  });

  const { data: posFaktur = null } = useQuery({
    queryKey: ['sr-pos-faktur', id],
    queryFn: async () => {
      const token = localStorage.getItem('access_token');
      const res = await fetch(`/api/v1/sales/transactions?serviceOrderId=${id}`, {
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      });
      if (!res.ok) return null;
      const json = await res.json();
      const list = Array.isArray(json) ? json : json.data || [];
      return (list as any[])[0] || null;
    },
    enabled: !!id && !!order,
  });

  const voidMutation = useMutation({
    mutationFn: (reason: string) => serviceOrdersService.voidPayment(id!, { reason }),
    onSuccess: () => {
      toast.success('Pembayaran di-void — order kembali ke Ready');
      setOpenVoid(false);
      setVoidReason('');
      queryClient.invalidateQueries({ queryKey: ['service-order', id] });
      queryClient.invalidateQueries({ queryKey: ['sr-pos-faktur', id] });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Gagal void pembayaran'),
  });

  const openLockViewer = () => {
    setLockReveal(null);
    setShowLockValue(false);
    setOpenLockView(true);
  };

  const handleRevealLock = async () => {
    if (!id) return;
    setLockLoading(true);
    try {
      const res = await serviceOrdersService.revealLock(id);
      setLockReveal(res);
      setShowLockValue(true);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Tidak dapat membuka kunci');
    } finally {
      setLockLoading(false);
    }
  };

  const lockNodes: number[] =
    lockReveal && lockReveal.lockType === 'pattern' && lockReveal.value
      ? lockReveal.value
          .replace(/^pattern:/, '')
          .split('-')
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 8)
      : [];

  if (isLoading) return <div className="p-10 text-center text-gray-500 dark:text-gray-400">Memuat…</div>;
  if (!order) return <div className="p-10 text-center text-gray-500 dark:text-gray-400">Service order tidak ditemukan</div>;

  const status = String(order.status || 'pending').toLowerCase();
  const isCancelled = status === 'cancelled';
  const totalFee = Number(order.finalPrice ?? order.estimatedCost ?? 0) || 0;
  const paidSoFar = Number(order.downPayment || 0);
  const sisaBayar = Math.max(0, totalFee - paidSoFar);
  const isPaid = String(order.paymentStatus || '').toLowerCase() === 'paid' || (totalFee > 0 && sisaBayar <= 0);
  const canVoidFromHeader = status === 'done' && isPaid && !isCancelled;
  const existingReturn = Array.isArray(order.serviceReturns)
    ? order.serviceReturns.find((ret: any) => ret?.status !== 'rejected')
    : null;
  const canReturnFromHeader =
    status === 'done' && !isCancelled && canCreateReturn && !existingReturn;
  const canViewReturnFromHeader =
    status === 'done' && !isCancelled && !!existingReturn;

  return (
    <>
      <ServiceOrderReadOnlyView
        order={order}
        posFaktur={posFaktur}
        onBack={() => navigate('/service-orders')}
        subtitle="Detail Service Order"
        lockAction={
          canRevealLock ? (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={openLockViewer}>
              Lihat
            </Button>
          ) : undefined
        }
        headerActions={
          canVoidFromHeader || canReturnFromHeader || canViewReturnFromHeader ? (
            <div className="flex items-center gap-2">
              {canViewReturnFromHeader && existingReturn && (
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/service-returns/${existingReturn.id}`}>
                    <Undo2 className="w-4 h-4 mr-1" /> Lihat Retur ({existingReturn.returnNumber})
                  </Link>
                </Button>
              )}
              {canReturnFromHeader && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(`/service-returns/new?serviceOrderId=${order.id || id}`)}
                >
                  <Undo2 className="w-4 h-4 mr-1" /> Buat Retur / Komplain
                </Button>
              )}
              {canVoidFromHeader && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-red-200 dark:border-red-800 text-red-600 dark:text-red-400"
                  onClick={() => {
                    setVoidReason('');
                    setOpenVoid(true);
                  }}
                >
                  <RotateCcw className="w-4 h-4 mr-1" /> Void Pembayaran
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* IGDERP-171: void confirm — reason mandatory, approver asserted server-side */}
      <Dialog open={openVoid} onOpenChange={setOpenVoid}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Void Pembayaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Order kembali ke Ready dan pembayaran dibuka ulang untuk koreksi. Butuh peran approver.
            </p>
            <div><Label>Alasan void <span className="text-red-500 dark:text-red-400">*</span></Label><Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Mis. salah input metode…" className="mt-1" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenVoid(false)}>Batal</Button>
            <Button
              variant="destructive"
              disabled={!voidReason.trim() || voidMutation.isPending}
              onClick={() => voidMutation.mutate(voidReason.trim())}
            >
              Void
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* IGDERP-185: lock viewer — reveal gated server-side, audit logged */}
      <Dialog open={openLockView} onOpenChange={setOpenLockView}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Kunci Layar Perangkat</DialogTitle>
          </DialogHeader>
          {!lockReveal ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Kunci tersimpan terenkripsi. Klik Lihat untuk membuka — tercatat di histori.
              </p>
              <Button type="button" onClick={handleRevealLock} disabled={lockLoading} className="w-full">
                {lockLoading ? 'Membuka...' : 'Lihat'}
              </Button>
            </div>
          ) : lockReveal.lockType === 'pattern' ? (
            <div className="space-y-2">
              <PatternPad value={lockNodes} readOnly />
              <p className="text-xs text-muted-foreground">
                Ikuti urutan angka untuk membuka HP customer · tercatat di histori
              </p>
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold text-muted-foreground">
                {(LOCK_TYPE_LABELS as any)[lockReveal.lockType] || lockReveal.lockType}
              </p>
              <p className="font-mono text-lg tracking-widest break-all">
                {showLockValue ? lockReveal.value : '••••••'}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowLockValue((v) => !v)}
                >
                  {showLockValue ? 'Sembunyikan' : 'Lihat'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Tercatat di histori</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
