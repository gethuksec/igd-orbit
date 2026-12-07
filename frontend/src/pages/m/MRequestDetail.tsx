import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FileText, Loader2 } from 'lucide-react';
import { hrService } from '../../services/hr.service';
import { liburService } from '../../services/libur.service';
import { purchasingService } from '../../services/purchasing.service';

function pill(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'disetujui' || s === 'present') return 'bg-ess-successBg text-ess-success';
  if (s.includes('reject') || s.includes('ditolak') || s.includes('tolak')) return 'bg-ess-errorBg text-ess-error';
  if (s.includes('cancel') || s.includes('batal')) return 'bg-gray-100 text-gray-500';
  return 'bg-amber-100 text-amber-700';
}
const statusLabel = (d: any) => {
  const s = String(d?.status || '').toLowerCase();
  if (s === 'approved' || s === 'disetujui' || s === 'present') return 'Disetujui';
  if (s.includes('reject') || s.includes('ditolak') || s.includes('tolak')) return 'Ditolak';
  if (s.includes('cancel') || s.includes('batal')) return 'Dibatalkan';
  return 'Menunggu';
};

/** IGDERP-373: Stitch Detail Pengajuan — rincian, lampiran, alur, batalkan. */
export default function MRequestDetail() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { kind = '', id = '' } = useParams();
  const [confirm, setConfirm] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['m-req-detail', kind, id],
    queryFn: () => hrService.getMobileDetail(kind, id),
    retry: false,
  });
  const d: any = (data as any)?.data ?? data;

  const cancel = useMutation({
    mutationFn: () => {
      if (kind === 'cuti') return hrService.cancelLeave(id, { reason: 'Dibatalkan via PWA' });
      if (kind === 'shift') return hrService.cancelShiftSwap(id);
      if (kind === 'libur') return liburService.cancelRequest(id);
      return purchasingService.cancelGoodsReceipt(id, 'Dibatalkan via PWA');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['m-my-leaves'] });
      queryClient.invalidateQueries({ queryKey: ['m-my-libur-list'] });
      queryClient.invalidateQueries({ queryKey: ['m-req-detail', kind, id] });
      setConfirm(false);
    },
  });

  return (
    <div className="-mx-4 -mt-3 pb-4">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line flex items-center gap-3">
        <button onClick={() => navigate(-1)} aria-label="Kembali" className="w-9 h-9 grid place-items-center rounded-full border border-ess-line">
          <ArrowLeft className="w-5 h-5 text-ess-ink" />
        </button>
        <h1 className="font-ess-display text-xl font-bold text-ess-ink">Detail Pengajuan</h1>
      </div>

      <div className="px-4 mt-3 space-y-3">
        {isLoading ? (
          <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>
        ) : isError || !d ? (
          <p className="text-center text-sm text-gray-400 py-10">Detail tidak ditemukan</p>
        ) : (
          <>
            <div className="bg-white rounded-2xl p-4 border border-ess-line">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-ess-ink">{d.title}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{d.ref}</p>
                  {d.requestedAt && (
                    <p className="text-xs text-gray-500">Diajukan {new Date(d.requestedAt).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                  )}
                </div>
                <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 shrink-0 ${pill(d.status)}`}>{statusLabel(d)}</span>
              </div>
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

            {(d.timeline ?? []).length > 0 && (
              <div className="bg-white rounded-2xl p-4 border border-ess-line">
                <p className="font-bold text-ess-ink mb-3">Alur Persetujuan</p>
                <div className="space-y-3">
                  {(d.timeline ?? []).map((s: any, i: number) => (
                    <div key={i} className="flex items-start gap-3">
                      <span
                        className={`w-6 h-6 rounded-full grid place-items-center shrink-0 text-xs font-bold ${
                          s.state === 'done' ? 'bg-green-100 text-green-700' : s.state === 'bad' ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {s.state === 'done' ? '✓' : s.state === 'bad' ? '✕' : '◷'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ess-ink">{s.title}</p>
                        {(s.actor || s.at) && (
                          <p className="text-xs text-gray-500">
                            {[s.actor, s.at ? new Date(s.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(' • ')}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {d.actions?.canCancel && (
              confirm ? (
                <div className="bg-white rounded-2xl p-4 border border-ess-error/40 space-y-2">
                  <p className="text-sm font-semibold text-ess-ink">Batalkan pengajuan ini?</p>
                  <div className="flex gap-2">
                    <button onClick={() => setConfirm(false)} className="flex-1 py-2.5 border border-ess-line rounded-xl font-semibold text-sm">Kembali</button>
                    <button
                      onClick={() => cancel.mutate()}
                      disabled={cancel.isPending}
                      className="flex-1 py-2.5 bg-ess-error text-white rounded-xl font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-1"
                    >
                      {cancel.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                      Ya, Batalkan
                    </button>
                  </div>
                  {cancel.isError && <p className="text-xs text-ess-error">Gagal membatalkan. Coba lagi.</p>}
                </div>
              ) : (
                <button onClick={() => setConfirm(true)} className="w-full py-3 bg-pink-100 text-ess-error rounded-xl font-bold">
                  Batalkan Pengajuan
                </button>
              )
            )}
            {d.actions && !d.actions.canCancel && (d.status === 'cancelled' || String(d.status).toLowerCase().includes('batal')) && (
              <p className="flex items-center justify-center gap-1.5 text-sm text-gray-400 py-1">
                <CheckCircle2 className="w-4 h-4" /> Pengajuan ini sudah dibatalkan
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
