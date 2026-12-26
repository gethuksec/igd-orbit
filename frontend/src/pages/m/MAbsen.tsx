import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, LogIn, LogOut } from 'lucide-react';
import { hrService } from '../../services/hr.service';
import { shiftsService } from '../../services/shifts.service';
import { formatWibTime, todayWib } from '../../utils/format';
import { useMe } from './MobileShell';
import MClockSheet from './MClockSheet';

/** IGDERP-373: Stitch Absensi — status hari ini + riwayat bulan ini. */
export default function MAbsen() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const [sheet, setSheet] = useState<'in' | 'out' | null>(null);
  const today = todayWib();
  const myEmpId = me?.employee?.id;

  const { data: att, isLoading } = useQuery({
    queryKey: ['m-today', today, myEmpId],
    queryFn: () => hrService.getAttendances({ employeeId: myEmpId, startDate: today, endDate: today }),
    enabled: !!myEmpId,
    staleTime: 30_000,
    retry: false,
  });
  const { data: assignments } = useQuery({
    queryKey: ['m-my-shift', myEmpId, today],
    queryFn: () =>
      shiftsService.getAssignments({ employeeId: myEmpId, activeOn: today, limit: 5 }),
    enabled: !!myEmpId,
    staleTime: 300_000,
    retry: false,
  });
  const monthStart = today.slice(0, 8) + '01';
  const { data: month } = useQuery({
    queryKey: ['m-month-att', monthStart, myEmpId],
    queryFn: () => hrService.getAttendances({ employeeId: myEmpId, startDate: monthStart, endDate: today }),
    enabled: !!myEmpId,
    staleTime: 60_000,
    retry: false,
  });

  const rec = (att as any)?.data?.[0];
  const clockedIn = !!rec?.clockIn;
  const clockedOut = !!rec?.clockOut;
  const myShift = (assignments as any)?.data?.[0];
  const schedule = myShift?.shift
    ? `${String(myShift.shift.clockIn).slice(0, 5)}–${String(myShift.shift.clockOut).slice(0, 5)}`
    : null;
  const pill = clockedOut
    ? { label: 'Sudah Clock Out', cls: 'bg-ess-successBg text-ess-success' }
    : clockedIn
      ? rec?.isLate
        ? { label: 'Terlambat', cls: 'bg-red-100 text-ess-error' }
        : { label: 'Sudah Clock In', cls: 'bg-blue-100 text-blue-700' }
      : { label: 'Belum Clock In', cls: 'bg-pink-100 text-ess-primary' };

  const dateTitle = new Date().toLocaleDateString('id-ID', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  });
  const monthLabel = new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
  const rows: any[] = ((month as any)?.data ?? []).slice().sort((a: any, b: any) =>
    String(b.date ?? b.createdAt ?? '').localeCompare(String(a.date ?? a.createdAt ?? '')),
  );

  return (
    <div className="-mx-4 -mt-3 pb-4">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          aria-label="Kembali"
          className="w-9 h-9 grid place-items-center rounded-full border border-ess-line"
        >
          <ArrowLeft className="w-5 h-5 text-ess-ink" />
        </button>
        <div>
          <h1 className="font-ess-display text-xl font-bold text-ess-ink">Absensi</h1>
          <p className="text-xs text-gray-500">{dateTitle} • {new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })} WIB</p>
        </div>
      </div>

      <div className="px-4 mt-3 space-y-3">
        <div className="bg-white rounded-2xl p-4 border border-ess-line">
          <div className="flex items-start justify-between">
            <div>
              <p className="font-bold text-ess-ink">Status Hari Ini</p>
              <p className="text-xs text-gray-500 mt-0.5">{schedule ? `Jadwal: ${schedule} WIB` : 'Belum ada jadwal'}</p>
            </div>
            <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 ${pill.cls}`}>{pill.label}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="border border-ess-line rounded-xl px-3 py-2.5 flex items-center gap-2">
              <LogIn className="w-5 h-5 text-ess-success shrink-0" />
              <div>
                <p className="text-xs text-gray-500">Clock In</p>
                <p className="text-sm font-bold text-ess-ink font-ess-mono">{formatWibTime(rec?.clockIn)}</p>
              </div>
            </div>
            <div className="border border-ess-line rounded-xl px-3 py-2.5 flex items-center gap-2">
              <LogOut className="w-5 h-5 text-ess-error shrink-0" />
              <div>
                <p className="text-xs text-gray-500">Clock Out</p>
                <p className="text-sm font-bold text-ess-ink font-ess-mono">{formatWibTime(rec?.clockOut)}</p>
              </div>
            </div>
          </div>
          {isLoading ? (
            <div className="flex justify-center py-3">
              <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
            </div>
          ) : !clockedOut ? (
            <button
              onClick={() => setSheet(clockedIn ? 'out' : 'in')}
              className="mt-3 w-full py-3 bg-ess-primary text-white rounded-xl font-bold flex items-center justify-center gap-2"
            >
              {clockedIn ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              {clockedIn ? 'Clock Out' : 'Clock In'}
            </button>
          ) : null}
        </div>

        <div className="flex items-center justify-between pt-1">
          <h2 className="font-ess-display font-bold text-ess-ink">Riwayat Bulan Ini</h2>
          <span className="text-xs text-gray-500 capitalize">{monthLabel}</span>
        </div>
        <div className="bg-white rounded-2xl border border-ess-line overflow-hidden">
          {rows.length === 0 ? (
            <p className="text-center text-sm text-gray-400 py-6">Belum ada riwayat bulan ini</p>
          ) : (
            rows.map((r: any, i: number) => (
              <div
                key={r.id ?? i}
                className={`px-4 py-3 flex items-center justify-between ${i < rows.length - 1 ? 'border-b border-ess-line' : ''}`}
              >
                <div>
                  <p className="text-sm font-bold text-ess-ink">
                    {new Date(r.date ?? r.createdAt).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' })}
                  </p>
                </div>
                <div className="flex gap-4 text-right">
                  <div>
                    <p className="text-[11px] text-gray-400">In</p>
                    <p className={`text-sm font-bold font-ess-mono ${r.isLate ? 'text-ess-error' : 'text-ess-success'}`}>{formatWibTime(r.clockIn)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-gray-400">Out</p>
                    <p className="text-sm font-bold font-ess-mono text-ess-success">{formatWibTime(r.clockOut)}</p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {!!sheet && <MClockSheet mode={sheet} schedule={schedule} onClose={() => setSheet(null)} />}
    </div>
  );
}
