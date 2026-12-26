import { useQuery } from '@tanstack/react-query';
import { CalendarX2, Loader2 } from 'lucide-react';
import { hrService, type Attendance } from '../../services/hr.service';
import { formatWibTime, todayWib } from '../../utils/format';
import { useMe } from './MobileShell';

/** IGDERP-276: riwayat absensi saya (30 hari terakhir). */
export default function MHistory() {
  const { data: me } = useMe();
  const myEmpId = me?.employee?.id;
  const end = todayWib();
  const startDate = new Date(`${end}T00:00:00Z`);
  startDate.setUTCDate(startDate.getUTCDate() - 29);
  const start = todayWib(startDate);

  const { data, isLoading } = useQuery({
    queryKey: ['m-history', start, end, myEmpId],
    queryFn: () =>
      hrService.getAttendances({ employeeId: myEmpId, startDate: start, endDate: end }),
    enabled: !!myEmpId,
    staleTime: 60_000,
  });

  const rows: Attendance[] = (data as any)?.data ?? [];

  if (isLoading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className="bg-white rounded-2xl p-8 text-center border border-ess-line">
        <CalendarX2 className="w-8 h-8 text-gray-300 mx-auto mb-2" />
        <p className="text-sm text-gray-500">Belum ada riwayat absensi 30 hari terakhir</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {rows.map((r: any) => (
        <div key={r.id} className="bg-white rounded-2xl p-3.5 shadow-sm border border-ess-line flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-ess-ink">
              {new Date(r.date ?? r.createdAt).toLocaleDateString('id-ID', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                timeZone: 'Asia/Jakarta',
              })}
            </p>
            <p className="text-xs text-gray-500">
              {r.clockIn ? `Masuk ${formatWibTime(r.clockIn)}` : '—'}
              {' · '}
              {r.clockOut ? `Pulang ${formatWibTime(r.clockOut)}` : 'belum pulang'}
            </p>
          </div>
          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
              r.isLate ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'
            }`}
          >
            {r.isLate ? `Terlambat ${r.lateMinutes ?? ''} mnt`.trim() : r.clockOut ? 'Tepat waktu' : 'Berjalan'}
          </span>
        </div>
      ))}
    </div>
  );
}
