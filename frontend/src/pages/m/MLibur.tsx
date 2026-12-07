import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { liburService } from '../../services/libur.service';
import { formatDate } from '../../utils/format';
import { useMe } from './MobileShell';

function pill(status: string) {
  const s = status.toLowerCase();
  if (s.includes('approv') || s === 'disetujui') return 'bg-green-100 text-green-700';
  if (s.includes('reject') || s === 'ditolak') return 'bg-red-100 text-red-700';
  if (s.includes('cancel')) return 'bg-gray-100 text-gray-500';
  return 'bg-amber-100 text-amber-700';
}

/** IGDERP-373: mobile Libur saya — my requests, new request, cancel. */
export default function MLibur() {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['m-my-libur'],
    queryFn: () => liburService.getRequests({ limit: 20 }),
    staleTime: 60_000,
    retry: false,
  });

  const create = useMutation({
    mutationFn: () => {
      const empId = (me as any)?.employee?.id;
      if (!empId) throw new Error('Data karyawan tidak ditemukan');
      return liburService.createRequest({ employeeId: empId, date });
    },
    onSuccess: () => {
      setMsg('Pengajuan libur terkirim');
      setError('');
      queryClient.invalidateQueries({ queryKey: ['m-my-libur'] });
    },
    onError: (e: any) => {
      setError(e?.response?.data?.message || e?.message || 'Gagal mengajukan libur');
      setMsg('');
    },
  });

  const cancel = useMutation({
    mutationFn: (id: string) => liburService.cancelRequest(id),
    onSuccess: () => {
      setMsg('Pengajuan dibatalkan');
      queryClient.invalidateQueries({ queryKey: ['m-my-libur'] });
    },
    onError: (e: any) => setError(e?.response?.data?.message || 'Gagal membatalkan'),
  });

  const rows = (data as any)?.data ?? [];

  return (
    <div className="-mx-4 -mt-3">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
        <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Libur Saya</h1>
      </div>
      <div className="px-4 mt-3 space-y-3 pb-4">
        <div className="bg-white rounded-2xl p-4 border border-ess-line">
          <h2 className="font-bold text-ess-ink">Ajukan libur</h2>
          <label className="block text-xs font-semibold text-gray-500 mt-2 mb-1">TANGGAL LIBUR</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
          />
          {msg && <p className="text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2 mt-2">{msg}</p>}
          {error && <p className="text-sm text-ess-error bg-red-50 rounded-xl px-3 py-2 mt-2">{error}</p>}
          <button
            onClick={() => create.mutate()}
            disabled={create.isPending}
            className="w-full mt-3 py-3 bg-ess-primary text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {create.isPending && <Loader2 className="w-5 h-5 animate-spin" />}
            Ajukan libur
          </button>
        </div>
        {isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : rows.length === 0 ? (
          <p className="text-center text-sm text-gray-400 py-6">Belum ada pengajuan libur</p>
        ) : (
          rows.map((r: any) => (
            <div key={r.id} className="bg-white rounded-2xl p-4 border border-ess-line flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-ess-ink">{formatDate(r.date)}</p>
                <p className="text-xs text-gray-500">{r.kind === 'advance' ? 'Libur dimuka' : 'Libur periode berjalan'}</p>
              </div>
              <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 shrink-0 ${pill(r.status)}`}>
                {r.status}
              </span>
              {r.status === 'pending' && (
                <button
                  onClick={() => cancel.mutate(r.id)}
                  disabled={cancel.isPending}
                  className="text-xs font-bold text-ess-error border border-ess-line rounded-full px-3 py-1.5 shrink-0"
                >
                  Batalkan
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
