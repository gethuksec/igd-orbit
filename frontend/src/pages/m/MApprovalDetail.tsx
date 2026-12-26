import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FileText, Loader2 } from 'lucide-react';
import { hrService } from '../../services/hr.service';
import { liburService } from '../../services/libur.service';
import { purchasingService } from '../../services/purchasing.service';
import { Textarea } from '@/components/ui/textarea';

function pill(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'disetujui' || s === 'present') return 'bg-ess-successBg text-ess-success';
  if (s.includes('reject') || s.includes('ditolak') || s.includes('tolak')) return 'bg-ess-errorBg text-ess-error';
  if (s.includes('cancel') || s.includes('batal')) return 'bg-gray-100 text-gray-500';
  return 'bg-amber-100 text-amber-700';
}

function statusLabel(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'disetujui' || s === 'present') return 'Disetujui';
  if (s.includes('reject') || s.includes('ditolak') || s.includes('tolak')) return 'Ditolak';
  if (s.includes('cancel') || s.includes('batal')) return 'Dibatalkan';
  return 'Menunggu';
}

/** IGDERP-373: Stitch Detail Approval — employee card, rincian, catatan, Tolak/Setujui. */
export default function MApprovalDetail() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { kind = '', id = '' } = useParams();
  const [note, setNote] = useState('');
  const [rejectMode, setRejectMode] = useState(false);
  const [decided, setDecided] = useState<'approved' | 'rejected' | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['m-appr-detail', kind, id],
    queryFn: () => hrService.getMobileDetail(kind, id),
    retry: false,
  });
  const d: any = (data as any)?.data ?? data;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['m-appr-detail', kind, id] });
    queryClient.invalidateQueries({ queryKey: ['m-appr-hr'] });
    queryClient.invalidateQueries({ queryKey: ['m-appr-po'] });
    queryClient.invalidateQueries({ queryKey: ['m-appr-gr'] });
    queryClient.invalidateQueries({ queryKey: ['m-appr-att'] });
    queryClient.invalidateQueries({ queryKey: ['m-shell-approvals'] });
  };

  const decide = useMutation({
    mutationFn: (approve: boolean) => {
      const k = kind;
      if (approve) {
        if (k === 'po') return purchasingService.approvePurchaseOrder(id, note.trim() || undefined);
        if (k === 'gr') return purchasingService.approveGoodsReceipt(id);
        if (k === 'attendance') return hrService.approveAttendance(id);
        if (k === 'presensi') return hrService.approveCorrection(id);
        if (k === 'cuti') return d?.status === 'pending' ? hrService.approveLeave(id, {}) : hrService.approveLeaveHr(id);
        if (k === 'lembur') return d?.status === 'pending' ? hrService.approveOvertime(id) : hrService.approveOvertimeHr(id);
        if (k === 'shift') return hrService.approveShiftSwap(id);
        return liburService.approveRequest(id);
      }
      if (!note.trim()) throw new Error('Alasan penolakan wajib diisi');
      if (k === 'po') return purchasingService.rejectPurchaseOrder(id, note.trim());
      if (k === 'gr') return purchasingService.rejectGoodsReceipt(id, note.trim());
      if (k === 'attendance') return hrService.rejectAttendance(id, note.trim());
      if (k === 'presensi') return hrService.rejectCorrection(id, note.trim());
      if (k === 'cuti') return hrService.rejectLeave(id, { reason: note.trim() });
      if (k === 'lembur') return hrService.rejectOvertime(id, note.trim());
      if (k === 'shift') return hrService.rejectShiftSwap(id, note.trim());
      return liburService.rejectRequest(id, note.trim());
    },
    onSuccess: (_r, approve) => {
      setDecided(approve ? 'approved' : 'rejected');
      setRejectMode(false);
      refresh();
    },
  });

  const initials = String(d?.requestedBy?.name || '?')
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase();

  return (
    <div className="-mx-4 -mt-3 pb-4">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line flex items-center gap-3">
        <button onClick={() => navigate(-1)} aria-label="Kembali" className="w-9 h-9 grid place-items-center rounded-full border border-ess-line">
          <ArrowLeft className="w-5 h-5 text-ess-ink" />
        </button>
        <h1 className="font-ess-display text-xl font-bold text-ess-ink">Detail Approval</h1>
      </div>

      <div className="px-4 mt-3 space-y-3">
        {isLoading ? (
          <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>
        ) : isError || !d ? (
          <p className="text-center text-sm text-gray-400 py-10">Detail tidak ditemukan</p>
        ) : decided ? (
          <div className="bg-white rounded-2xl p-8 border border-ess-line flex flex-col items-center text-center">
            <CheckCircle2 className={`w-16 h-16 ${decided === 'approved' ? 'text-ess-success' : 'text-ess-error'}`} />
            <p className="mt-3 text-lg font-bold text-ess-ink">
              {decided === 'approved' ? 'Pengajuan Disetujui' : 'Pengajuan Ditolak'}
            </p>
            <p className="mt-1 text-sm text-gray-500">Status pengajuan {d.requestedBy?.name} telah diperbarui.</p>
            <button onClick={() => navigate('/m/approvals')} className="mt-6 w-full py-3 bg-ess-primary text-white rounded-xl font-bold">
              Selesai
            </button>
          </div>
        ) : (
          <>
            <div className="bg-white rounded-2xl p-4 border border-ess-line">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-full bg-pink-100 text-ess-primary font-ess-display font-bold grid place-items-center shrink-0">
                  {initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-ess-ink truncate">{d.requestedBy?.name}</p>
                  {d.requestedBy?.role && <p className="text-xs text-gray-500 truncate">{d.requestedBy.role}</p>}
                </div>
                <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 shrink-0 ${pill(d.status)}`}>{statusLabel(d.status)}</span>
              </div>
              <p className="text-xs text-gray-500 mt-2">{d.ref}{d.requestedAt ? ` • Diajukan ${new Date(d.requestedAt).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</p>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-ess-line">
              <p className="font-bold text-ess-ink mb-2">Rincian</p>
              <div className="space-y-2.5">
                {(d.rows ?? []).map((r: any, i: number) => (
                  <div key={i} className="flex gap-3">
                    <span className="w-32 shrink-0 text-xs text-gray-500 pt-px">{r.label}</span>
                    <span className="flex-1 text-sm font-medium text-ess-ink text-right">{r.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {d.attachment?.url && (
              <div className="bg-white rounded-2xl p-4 border border-ess-line flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-pink-100 grid place-items-center shrink-0">
                  <FileText className="w-5 h-5 text-ess-primary" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ess-ink truncate">{d.attachment.name || 'Lampiran'}</p>
                  <p className="text-xs text-gray-400">{[d.attachment.mime, d.attachment.size].filter(Boolean).join(' • ')}</p>
                </div>
                <a href={d.attachment.url} target="_blank" rel="noreferrer" className="text-sm font-bold text-ess-primary shrink-0">Lihat</a>
              </div>
            )}

            {d.actions?.canApprove && (
              <label className="block">
                <span className="block text-sm font-semibold text-ess-ink mb-1">Catatan Persetujuan (Opsional)</span>
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  placeholder="Tambahkan catatan untuk pemohon..."
                  className="w-full px-3 py-2.5 bg-white border border-ess-line rounded-xl text-sm resize-none"
                />
              </label>
            )}

            {decide.isError && (
              <p className="text-sm text-ess-error bg-red-50 rounded-xl px-3 py-2">
                {(decide.error as any)?.response?.data?.message || (decide.error as any)?.message || 'Gagal memproses'}
              </p>
            )}

            {d.actions?.canApprove ? (
              rejectMode ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <button onClick={() => setRejectMode(false)} className="flex-1 py-3 border border-ess-line bg-white rounded-xl font-semibold">
                      Batal
                    </button>
                    <button
                      onClick={() => decide.mutate(false)}
                      disabled={decide.isPending || !note.trim()}
                      className="flex-1 py-3 bg-ess-error text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-1"
                    >
                      {decide.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                      Tolak
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    onClick={() => setRejectMode(true)}
                    className="flex-1 py-3 bg-pink-100 text-ess-error rounded-xl font-bold"
                  >
                    Tolak
                  </button>
                  <button
                    onClick={() => decide.mutate(true)}
                    disabled={decide.isPending}
                    className="flex-1 py-3 bg-ess-success text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    {decide.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                    Setujui
                  </button>
                </div>
              )
            ) : (
              <p className="text-center text-xs text-gray-400 py-1">Menunggu persetujuan pihak lain</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
