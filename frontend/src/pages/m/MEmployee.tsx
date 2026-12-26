import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { ChevronRight, Loader2, Search, Users } from 'lucide-react';
import { usersService } from '../../services/users.service';
import { hrService } from '../../services/hr.service';
import { todayWib } from '../../utils/format';
import { isManagerLike, useMe } from './MobileShell';

const PASTELS = [
  'bg-pink-100 text-pink-700',
  'bg-blue-100 text-blue-700',
  'bg-green-100 text-green-700',
  'bg-amber-100 text-amber-700',
  'bg-purple-100 text-purple-700',
];

function initialsOf(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** IGDERP-373: Stitch Karyawan directory — search, outlet + headcount, ESS cards. */
export default function MEmployee() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const mgr = isManagerLike(me);
  const [q, setQ] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['m-employee'],
    queryFn: () => usersService.getAll({ limit: 100 }),
    staleTime: 60_000,
  });
  // Managers: badge colleagues on approved leave covering today.
  const { data: leaves } = useQuery({
    queryKey: ['m-employee-leaves'],
    queryFn: () => hrService.getLeaveRequests({ status: 'approved', limit: 100 } as any),
    enabled: mgr,
    staleTime: 300_000,
    retry: false,
  });

  const rows: any[] = (data as any)?.data ?? [];
  const jabatanOf = (u: any) =>
    u.employee?.position || u.employee?.positionDetail?.name || '';
  const outletOf = (u: any) =>
    u.employee?.branch?.name || u.userBranches?.[0]?.branch?.name || '';
  const needle = q.trim().toLowerCase();
  const visible = needle
    ? rows.filter((u: any) => {
        const empName = u.employee?.fullName || u.fullName || u.email || '';
        return `${empName} ${jabatanOf(u)} ${outletOf(u)}`.toLowerCase().includes(needle);
      })
    : rows;
  const today = todayWib();
  const onLeaveIds = new Set(
    (((leaves as any)?.data ?? []) as any[])
      .filter(
        (l) =>
          String(l.startDate ?? '').slice(0, 10) <= today &&
          today <= String(l.endDate ?? '').slice(0, 10)
      )
      .map((l) => l.userId || l.employee?.userId || l.employeeId)
      .filter(Boolean)
  );

  const outlet = me?.userBranches?.[0]?.branch?.name || '';

  return (
    <div className="-mx-4 -mt-3">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
        <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Karyawan</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          {[outlet, `${rows.length} karyawan`].filter(Boolean).join(' · ')}
        </p>
        <div className="mt-2 relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            data-caps='off'
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama, jabatan, atau outlet..."
            className="w-full pl-9 pr-3 py-2.5 bg-ess-canvas border border-ess-line rounded-xl text-sm"
          />
        </div>
      </div>
      <div className="px-4 mt-3 space-y-2 pb-2">
        {isLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : !visible.length ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-ess-line">
            <Users className="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p className="text-sm text-gray-500">Tidak ada karyawan ditemukan</p>
          </div>
        ) : (
          visible.map((u: any, i: number) => {
            const empName = u.employee?.fullName || u.fullName || u.email || '?';
            const jabatan = jabatanOf(u) || '-';
            const outlet = outletOf(u) || '-';
            const uid = u.id || u.employee?.userId;
            return (
              <button
                key={u.id ?? i}
                onClick={() => u.id && navigate(`/m/employee/${u.id}`)}
                className="w-full bg-white rounded-2xl p-3.5 shadow-sm border border-ess-line flex items-center gap-3 text-left"
              >
                <div
                  className={`w-10 h-10 rounded-full font-bold flex items-center justify-center shrink-0 ${PASTELS[i % PASTELS.length]}`}
                >
                  {initialsOf(empName)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ess-ink truncate">{empName}</p>
                  <p className="text-xs text-gray-500 truncate">{jabatan}</p>
                  <p className="text-xs text-gray-400 truncate">{outlet}</p>
                </div>
                {uid && onLeaveIds.has(uid) && (
                  <span className="text-[11px] font-bold text-amber-700 bg-amber-100 rounded-full px-2.5 py-1 shrink-0">
                    Cuti
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
