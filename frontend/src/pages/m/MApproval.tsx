import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Loader2, Search, XCircle } from 'lucide-react';
import { hrService, type PendingApproval } from '../../services/hr.service';
import { liburService } from '../../services/libur.service';
import { purchasingService } from '../../services/purchasing.service';
import { formatCurrency, formatDate } from '../../utils/format';
import { isManagerLike, useMe } from './MobileShell';

type QItem =
  | { qkind: 'leave' | 'overtime' | 'shift_swap' | 'libur'; ref: PendingApproval }
  | { qkind: 'po'; ref: any }
  | { qkind: 'gr'; ref: any }
  | { qkind: 'attendance'; ref: any }
  | { qkind: 'presensi'; ref: any };

const CHIPS = [
  { id: 'all', label: 'Semua' },
  { id: 'leave', label: 'Cuti' },
  { id: 'shift_swap', label: 'Tukar Shift' },
  { id: 'overtime', label: 'Lembur' },
  { id: 'libur', label: 'Libur' },
  { id: 'attendance', label: 'Presensi' },
  { id: 'po', label: 'PO' },
  { id: 'gr', label: 'GR' },
] as const;

const KIND_LABEL: Record<string, string> = {
  leave: 'Cuti',
  overtime: 'Lembur',
  shift_swap: 'Tukar Shift',
  libur: 'Libur',
  attendance: 'Presensi',
  presensi: 'Koreksi Presensi',
  po: 'Purchase Order',
  gr: 'Good Receipt',
};

function titleOf(it: QItem): string {
  if (it.qkind === 'po') return (it.ref.poNumber || 'PO') as string;
  if (it.qkind === 'gr') return (it.ref.grNumber || 'GR') as string;
  if (it.qkind === 'attendance') {
    const a = it.ref as any;
    return a.employee?.fullName || a.employee?.employeeCode || a.employeeName || 'Presensi';
  }
  if (it.qkind === 'presensi') {
    const c = it.ref as any;
    return c.employee?.fullName || c.employee?.employeeCode || 'Koreksi Presensi';
  }
  return it.ref.requester.name || it.ref.requester.employeeCode || it.ref.summary || '';
}

function subOf(it: QItem): string {
  if (it.qkind === 'po') {
    const p = it.ref as any;
    return `${p.supplier?.name ?? ''} · ${formatCurrency(p.totalAmount ?? 0)}`.trim();
  }
  if (it.qkind === 'gr') {
    const g = it.ref as any;
    return `${g.purchaseOrderId ? 'PO terkait' : 'Tanpa PO'} · ${g.receiptDate ? formatDate(g.receiptDate) : ''}`.trim();
  }
  if (it.qkind === 'attendance') {
    const a = it.ref as any;
    const d = a.workDate || a.createdAt;
    return `${d ? formatDate(d) : ''} · ${(a.clockIn ? String(a.clockIn).slice(11, 16) : '--:--')}–${(a.clockOut ? String(a.clockOut).slice(11, 16) : '--:--')}`.trim();
  }
  if (it.qkind === 'presensi') {
    const c = it.ref as any;
    const ci = c.correctClockIn ? String(c.correctClockIn).slice(11, 16) : '--:--';
    const co = c.correctClockOut ? String(c.correctClockOut).slice(11, 16) : '--:--';
    return `${c.date ? formatDate(c.date) : ''} · ${ci}–${co}`.trim();
  }
  return it.ref.summary;
}

/** IGDERP-373: Stitch Approval — single Menunggu queue (HR + PO + GR + Presensi), type chips, inline actions. */
export default function MApproval() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { data: me } = useMe();
  const mgr = isManagerLike(me);
  const roles = [...((me as any)?.roles ?? []), ...((me?.userBranches ?? []).map((b) => b.role?.name ?? ''))].map((r) =>
    String(r).toUpperCase(),
  );
  const canApprovePO = roles.some((r) => ['CSO', 'CFO', 'OWNER', 'SUPERADMIN'].includes(r));

  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [chip, setChip] = useState<string>(() => searchParams.get('chip') || 'all');
  const [q, setQ] = useState('');
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const hrPending = useQuery({
    queryKey: ['m-appr-hr'],
    queryFn: () => hrService.getPendingApprovals(),
    enabled: tab === 'pending',
    staleTime: 60_000,
    retry: false,
  });
  const poPending = useQuery({
    queryKey: ['m-appr-po'],
    queryFn: () => purchasingService.getPurchaseOrders({ status: 'pending', limit: 50 }),
    enabled: mgr && canApprovePO && tab === 'pending',
    staleTime: 60_000,
    retry: false,
  });
  const grPending = useQuery({
    queryKey: ['m-appr-gr'],
    queryFn: () => purchasingService.getGoodsReceipts({ status: 'received', limit: 50 }),
    enabled: mgr && tab === 'pending',
    staleTime: 60_000,
    retry: false,
  });
  const grInspected = useQuery({
    queryKey: ['m-appr-gr2'],
    queryFn: () => purchasingService.getGoodsReceipts({ status: 'inspected', limit: 50 }),
    enabled: mgr && tab === 'pending',
    staleTime: 60_000,
    retry: false,
  });
  const attPending = useQuery({
    queryKey: ['m-appr-att'],
    queryFn: () => hrService.getAttendances({ status: 'pending' }),
    enabled: mgr && tab === 'pending',
    staleTime: 60_000,
    retry: false,
  });
  const corrPending = useQuery({
    queryKey: ['m-appr-corr'],
    queryFn: () => hrService.getPendingCorrections(),
    enabled: mgr && tab === 'pending',
    staleTime: 60_000,
    retry: false,
  });
  // Riwayat: my own decided requests.
  const myLeaves = useQuery({
    queryKey: ['m-appr-hist-leaves'],
    queryFn: () => hrService.getLeaveRequests({ limit: 20 } as any),
    enabled: tab === 'history',
    staleTime: 60_000,
    retry: false,
  });
  const mySwaps = useQuery({
    queryKey: ['m-appr-hist-swaps'],
    queryFn: () => hrService.getShiftSwaps({}),
    enabled: tab === 'history',
    staleTime: 60_000,
    retry: false,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['m-appr-hr'] }).then(() => {
      queryClient.invalidateQueries({ queryKey: ['m-shell-approvals'] });
      queryClient.invalidateQueries({ queryKey: ['m-appr-po'] });
      queryClient.invalidateQueries({ queryKey: ['m-appr-gr'] });
      queryClient.invalidateQueries({ queryKey: ['m-appr-gr2'] });
      queryClient.invalidateQueries({ queryKey: ['m-appr-att'] });
      queryClient.invalidateQueries({ queryKey: ['m-appr-corr'] });
    });

  const approveMutation = useMutation({
    mutationFn: (it: QItem) => {
      if (it.qkind === 'po') return purchasingService.approvePurchaseOrder(it.ref.id);
      if (it.qkind === 'gr') return purchasingService.approveGoodsReceipt(it.ref.id);
      if (it.qkind === 'attendance') return hrService.approveAttendance(it.ref.id);
      if (it.qkind === 'presensi') return hrService.approveCorrection(it.ref.id);
      const r = it.ref;
      if (it.qkind === 'leave') return r.status === 'pending' ? hrService.approveLeave(r.id, {}) : hrService.approveLeaveHr(r.id);
      if (it.qkind === 'overtime') return r.status === 'pending' ? hrService.approveOvertime(r.id) : hrService.approveOvertimeHr(r.id);
      if (it.qkind === 'shift_swap') return hrService.approveShiftSwap(r.id);
      return liburService.approveRequest(r.id);
    },
    onSuccess: invalidate,
    onError: () => {},
  });
  const rejectMutation = useMutation({
    mutationFn: ({ it, reason }: { it: QItem; reason: string }) => {
      if (it.qkind === 'po') return purchasingService.rejectPurchaseOrder(it.ref.id, reason);
      if (it.qkind === 'gr') return purchasingService.rejectGoodsReceipt(it.ref.id, reason);
      if (it.qkind === 'attendance') return hrService.rejectAttendance(it.ref.id, reason);
      if (it.qkind === 'presensi') return hrService.rejectCorrection(it.ref.id, reason);
      const r = it.ref;
      if (it.qkind === 'leave') return hrService.rejectLeave(r.id, { reason });
      if (it.qkind === 'overtime') return hrService.rejectOvertime(r.id, reason);
      if (it.qkind === 'shift_swap') return hrService.rejectShiftSwap(r.id, reason);
      return liburService.rejectRequest(r.id, reason);
    },
    onSuccess: () => {
      setRejectId(null);
      setRejectReason('');
      invalidate();
    },
    onError: () => {},
  });

  const pendingItems: QItem[] = useMemo(() => {
    const out: QItem[] = [];
    for (const r of ((hrPending.data as any)?.data ?? [])) out.push({ qkind: r.kind, ref: r });
    if (canApprovePO) for (const p of ((poPending.data as any)?.data ?? [])) out.push({ qkind: 'po', ref: p });
    for (const g of ((grPending.data as any)?.data ?? [])) out.push({ qkind: 'gr', ref: g });
    for (const g of ((grInspected.data as any)?.data ?? [])) out.push({ qkind: 'gr', ref: g });
    for (const a of (((attPending.data as any)?.data ?? []) as any[])) out.push({ qkind: 'attendance', ref: a });
    for (const c of ((corrPending.data as any) ?? []) as any[]) out.push({ qkind: 'presensi', ref: c });
    return out;
  }, [hrPending.data, poPending.data, grPending.data, grInspected.data, attPending.data, corrPending.data, canApprovePO]);

  const historyItems: QItem[] = useMemo(() => {
    const out: QItem[] = [];
    for (const l of (((myLeaves.data as any)?.data ?? []) as any[])) {
        const st = String(l.status || '').toLowerCase();
        if (!st.includes('approv') && !st.includes('reject') && st !== 'disetujui' && st !== 'ditolak') continue;
        out.push({
          qkind: 'leave',
          ref: {
            kind: 'leave',
            id: String(l.id),
            status: l.status,
            createdAt: l.createdAt,
            requester: { name: null, employeeCode: '', employeeId: '' },
            summary: `${l.startDate ?? ''} — ${l.reason ?? ''}`,
          } as any,
        });
      }
      for (const s of (((mySwaps.data as any)?.data ?? []) as any[])) {
        const st = String(s.status || '').toLowerCase();
        if (!st.includes('approv') && !st.includes('reject') && st !== 'disetujui' && st !== 'ditolak') continue;
        out.push({
          qkind: 'shift_swap',
          ref: {
            kind: 'shift_swap',
            id: String(s.id),
            status: s.status,
            createdAt: s.createdAt,
            requester: { name: null, employeeCode: '', employeeId: '' },
            summary: `Tukar shift · ${s.reason ?? ''}`,
          } as any,
        });
      }
      return out;
  }, [myLeaves.data, mySwaps.data]);

  const items = tab === 'pending' ? pendingItems : historyItems;

  const filtered = items.filter((it) => {
    if (chip === 'attendance' ? !(it.qkind === 'attendance' || it.qkind === 'presensi') : chip !== 'all' && it.qkind !== chip) return false;
    if (!q.trim()) return true;
    const hay = `${titleOf(it)} ${subOf(it)} ${KIND_LABEL[it.qkind] ?? ''}`.toLowerCase();
    return hay.includes(q.trim().toLowerCase());
  });

  const detailKindOf = (it: QItem): string | null => {
    switch (it.qkind) {
      case 'leave': return 'cuti';
      case 'overtime': return 'lembur';
      case 'shift_swap': return 'shift';
      case 'libur': return 'libur';
      case 'attendance': return 'attendance';
      case 'presensi': return 'presensi';
      case 'po': return 'po';
      case 'gr': return 'gr';
      default: return null;
    }
  };
  const keyOf = (it: QItem) => `${it.qkind}-${(it.ref as any).id}`;
  const loading = hrPending.isLoading || poPending.isLoading || grPending.isLoading;

  return (
    <div className="-mx-4 -mt-3">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
        <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Approval</h1>
        <div className="mt-2 relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama, aktivitas, atau divisi..."
            className="w-full pl-9 pr-3 py-2.5 bg-ess-canvas border border-ess-line rounded-xl text-sm"
          />
        </div>
        <div className="mt-2 flex gap-2">
          <button
            onClick={() => setTab('pending')}
            className={`flex-1 py-2 rounded-xl text-sm font-bold ${tab === 'pending' ? 'bg-ess-primary text-white' : 'bg-ess-canvas text-gray-500'}`}
          >
            Menunggu ({pendingItems.length})
          </button>
          <button
            onClick={() => setTab('history')}
            className={`flex-1 py-2 rounded-xl text-sm font-bold ${tab === 'history' ? 'bg-ess-primary text-white' : 'bg-ess-canvas text-gray-500'}`}
          >
            Riwayat
          </button>
        </div>
      </div>
      <div className="px-4 mt-2 flex gap-2 overflow-x-auto pb-1">
        {CHIPS.map((c) => (
          <button
            key={c.id}
            onClick={() => setChip(c.id)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border ${chip === c.id ? 'bg-ess-ink text-white border-ess-ink' : 'bg-white text-gray-500 border-ess-line'}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="px-4 mt-1 space-y-2 pb-4">
        {loading && tab === 'pending' ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-ess-line">
            <p className="text-sm text-gray-500">
              {tab === 'history'
                ? 'Belum ada riwayat keputusan'
                : 'Tidak ada pengajuan menunggu'}
            </p>
            {tab === 'pending' && !mgr && (
              <p className="text-xs text-gray-400 mt-1">Status pengajuan Anda ada di tab Pengajuan.</p>
            )}
          </div>
        ) : (
          filtered.map((it) => {
            const k = keyOf(it);
            const dk = detailKindOf(it);
            const canDecide =
              tab === 'pending' &&
              (it.qkind === 'po' ? canApprovePO : it.qkind === 'gr' ? mgr : it.qkind === 'attendance' ? mgr : it.qkind === 'presensi' ? mgr : (it.ref as PendingApproval).canDecide ?? mgr);
            return (
              <div key={k} className="bg-white rounded-2xl p-4 border border-ess-line">
                <button
                  className="w-full text-left"
                  onClick={() => dk && navigate(`/m/approvals/${dk}/${(it.ref as any).id}`)}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold px-2.5 py-1 bg-ess-canvas text-ess-primary rounded-full">
                      {KIND_LABEL[it.qkind] ?? it.qkind}
                    </span>
                    <span className="text-[11px] font-bold px-2.5 py-1 bg-amber-100 text-amber-700 rounded-full">
                      {tab === 'pending' ? 'Menunggu' : (it.ref as any).status}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-ess-ink mt-1.5">{titleOf(it)}</p>
                  <p className="text-xs text-gray-500">{subOf(it)}</p>
                </button>
                {tab === 'pending' && canDecide ? (
                  rejectId === k ? (
                    <div className="mt-3 space-y-2">
                      <textarea
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={2}
                        placeholder="Alasan penolakan..."
                        className="w-full px-3 py-2 border border-ess-line rounded-xl text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => { setRejectId(null); setRejectReason(''); }}
                          className="flex-1 py-2.5 border border-ess-line rounded-xl font-semibold text-sm"
                        >
                          Batal
                        </button>
                        <button
                          onClick={() => rejectMutation.mutate({ it, reason: rejectReason })}
                          disabled={!rejectReason.trim() || rejectMutation.isPending}
                          className="flex-1 py-2.5 bg-ess-error text-white rounded-xl font-bold text-sm disabled:opacity-50"
                        >
                          Tolak
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 flex gap-2">
                      <button
                        onClick={() => approveMutation.mutate(it)}
                        disabled={approveMutation.isPending}
                        className="flex-1 py-2.5 bg-ess-success text-white rounded-xl font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-1"
                      >
                        {approveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                        Setujui
                      </button>
                      <button
                        onClick={() => setRejectId(k)}
                        className="flex-1 py-2.5 border border-ess-error text-ess-error rounded-xl font-bold text-sm flex items-center justify-center gap-1"
                      >
                        <XCircle className="w-4 h-4" /> Tolak
                      </button>
                    </div>
                  )
                ) : tab === 'pending' ? (
                  <p className="mt-3 text-xs text-gray-400">Menunggu persetujuan pihak lain</p>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
