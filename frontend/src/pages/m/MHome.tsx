import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Bell, ClipboardList, ExternalLink, Loader2, MapPin, Users, Wallet, Wrench } from 'lucide-react';
import { branchesService } from '../../services/branches.service';
import { hrService } from '../../services/hr.service';
import { shiftsService } from '../../services/shifts.service';
import { getHostAppUrl } from '../../utils/hostApp';
import { isManagerLike, useMe } from './MobileShell';
import { useUnreadNotificationCount } from '@/hooks/useNotifications';

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function greeting() {
  const h = new Date().getHours();
  if (h >= 4 && h < 11) return 'Selamat pagi';
  if (h >= 11 && h < 15) return 'Selamat siang';
  if (h >= 15 && h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function haversineM(a: number, o: number, b: number, e: number) {
  const R = 6371000;
  const dLa = ((b - a) * Math.PI) / 180;
  const dLo = ((e - o) * Math.PI) / 180;
  const s =
    Math.sin(dLa / 2) ** 2 +
    Math.cos((a * Math.PI) / 180) * Math.cos((b * Math.PI) / 180) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** IGDERP-276d: mockup-faithful beranda — red banner (greeting, name,
 *  position/outlet, avatar, shift pill, radius status), check-in card,
 *  2-col quick menu (Absensi / Request / Payroll). All data real. */
export default function MHome() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const mgr = isManagerLike(me);
  const { data: unreadData } = useUnreadNotificationCount();
  const unreadCount = unreadData?.unreadCount ?? 0;
  const today = todayStr();

  const myEmpId = me?.employee?.id;
  const { data: assignments } = useQuery({
    queryKey: ['m-my-shift', myEmpId, today],
    queryFn: () =>
      shiftsService.getAssignments({ employeeId: myEmpId, activeOn: today, limit: 5 }),
    enabled: !!myEmpId,
    staleTime: 300_000,
    retry: false,
  });
  const { data: att, isLoading } = useQuery({
    queryKey: ['m-today', today],
    queryFn: () => hrService.getAttendances({ startDate: today, endDate: today }),
    staleTime: 30_000,
  });
  const branchId = me?.userBranches?.[0]?.branchId;
  const { data: branch } = useQuery({
    queryKey: ['m-branch', branchId],
    queryFn: () => branchesService.getById(branchId as string),
    enabled: !!branchId,
    staleTime: 300_000,
    retry: false,
  });

  // Live radius status: branch GPS vs device GPS.
  const [radiusOk, setRadiusOk] = useState<boolean | null>(null);
  useEffect(() => {
    const rawLat = (branch as any)?.latitude ?? (branch as any)?.lat;
    const rawLng = (branch as any)?.longitude ?? (branch as any)?.lng;
    const lat = rawLat == null || rawLat === "" ? NaN : Number(rawLat);
    const lng = rawLng == null || rawLng === "" ? NaN : Number(rawLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !navigator.geolocation) {
      setRadiusOk(null);
      return;
    }
    const rawRadius =
      (branch as any)?.attendanceRadiusM ?? (branch as any)?.radiusM ?? (branch as any)?.attendanceRadius;
    const parsedRadius = rawRadius == null || rawRadius === "" ? 100 : Number(rawRadius);
    const radiusM = Number.isFinite(parsedRadius) ? parsedRadius : 100;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setRadiusOk(haversineM(lat, lng, pos.coords.latitude, pos.coords.longitude) <= radiusM);
      },
      () => setRadiusOk(null),
      { timeout: 8000 }
    );
  }, [branch]);

  const rec = (att as any)?.data?.[0];
  const clockedIn = !!rec?.clockIn;

  const name = me?.employee?.fullName || me?.fullName || me?.email || 'Karyawan';
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase();
  const outlet = me?.userBranches?.[0]?.branch?.name || (branch as any)?.name || '';
  const position = me?.employee?.position || '';

  const myShift = (assignments as any)?.data?.[0];
  const shiftLabel = myShift?.shift
    ? `${myShift.shift.name} · ${String(myShift.shift.clockIn).slice(0, 5)}–${String(myShift.shift.clockOut).slice(0, 5)}`
    : null;

  // Smart Repair shortcut for ESS users with configured SR permissions,
  // or the Option-1 rollout fallback before smart_repair.* keys are seeded.
  const storedUser = (() => {
    try {
      const raw = localStorage.getItem('user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();
  const storedRoles: string[] = Array.isArray(storedUser?.roles)
    ? storedUser.roles
    : storedUser?.role?.code
      ? [storedUser.role.code]
      : [];
  const roles = Array.from(new Set([...(me?.roles ?? []), ...storedRoles])).map((r) =>
    String(r).toUpperCase(),
  );
  const permissions = [
    ...(Array.isArray(me?.permissions) ? me.permissions : []),
    ...(Array.isArray(storedUser?.permissions) ? storedUser.permissions : []),
  ];
  const hasConfiguredSr = permissions.some(
    (p: string) =>
      typeof p === 'string' && p.startsWith('action.service.smart_repair.'),
  );
  const canOpenSmartRepair =
    roles.includes('SUPERADMIN') ||
    permissions.some(
      (p: string) =>
        p === 'action.service.smart_repair.work' ||
        p === 'action.service.smart_repair.create',
    ) ||
    (!hasConfiguredSr &&
      roles.some(
        (r: string) => ['TC', 'CS', 'HS', 'SPV'].includes(r) || r.startsWith('SPV'),
      ));

  const openSmartRepair = () => {
    const url = getHostAppUrl('repair', '/services/smart-repair/queue');
    if (url.startsWith('http')) {
      window.location.href = url;
    } else {
      navigate(url);
    }
  };

  const dateTitle = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="-mx-4 -mt-3">
      {/* IGDERP-373: Stitch enterprise-red banner */}
      <div className="bg-ess-primary text-white px-5 pt-12 pb-4 rounded-b-3xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-white/90">{greeting()},</p>
            <h1 className="font-ess-display text-[22px] font-bold leading-tight">{name}</h1>
            <p className="text-xs text-white/85 mt-0.5">
              {[position, outlet].filter(Boolean).join(' · ') || me?.email}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label="Notifikasi"
              onClick={() => navigate('/m/inbox')}
              className="relative w-10 h-10 rounded-full bg-white/20 text-white flex items-center justify-center active:scale-95 transition"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-amber-600 text-[10px] font-bold flex items-center justify-center border border-amber-200">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            <div className="w-11 h-11 rounded-full bg-white/25 text-white font-ess-display font-bold flex items-center justify-center shrink-0">
              {initials}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between mt-3">
          {shiftLabel ? (
            <span className="inline-flex items-center gap-1.5 bg-white/95 text-gray-800 text-xs font-semibold rounded-full pl-2 pr-3 py-1">
              <span className="w-2 h-2 rounded-full bg-green-500" />
              {shiftLabel}
            </span>
          ) : (
            <span />
          )}
          <span className="inline-flex items-center gap-1 text-xs">
            <MapPin className="w-3.5 h-3.5" />
            {radiusOk === true
              ? 'Dalam radius outlet'
              : radiusOk === false
                ? 'Di luar radius'
                : outlet || ''}
          </span>
        </div>
      </div>

      <div className="px-4 mt-3 space-y-3">
        {/* IGDERP-373: Stitch clock-in status card */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line flex items-center justify-between">
          <div>
            <p className="font-bold text-ess-ink">
              {clockedIn ? `Clock-in ${String(rec.clockIn).slice(11, 16)}` : 'Belum clock in hari ini'}
            </p>
            <p className="text-xs text-gray-500 mt-0.5 font-ess-mono">{dateTitle}</p>
          </div>
          <button
            onClick={() => navigate('/m/absen')}
            className="px-5 py-2 bg-ess-primary text-white rounded-full text-sm font-bold"
          >
            Clock In
          </button>
        </div>

        {isLoading && (
          <div className="flex justify-center py-2">
            <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
          </div>
        )}

        {/* IGDERP-373: Stitch Menu Utama 2x2 */}
        <h2 className="font-ess-display font-bold text-ess-ink pt-1">Menu Utama</h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => navigate('/m/absen')}
            className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line flex flex-col items-center gap-1.5"
          >
            <span className="w-11 h-11 rounded-2xl bg-red-50 flex items-center justify-center">
              <MapPin className="w-6 h-6 text-ess-primary" />
            </span>
            <span className="font-bold text-ess-ink">Absensi</span>
            <span className="text-xs text-gray-500">Masuk &amp; pulang</span>
          </button>
          <button
            onClick={() => navigate('/m/request')}
            className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line flex flex-col items-center gap-1.5"
          >
            <span className="w-11 h-11 rounded-2xl bg-blue-50 flex items-center justify-center">
              <ClipboardList className="w-6 h-6 text-blue-600" />
            </span>
            <span className="font-bold text-ess-ink">Pengajuan</span>
            <span className="text-xs text-gray-500">Cuti, shift, lembur</span>
          </button>
          <button
            onClick={() => navigate(mgr ? '/m/approvals' : '/m/inbox')}
            className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line flex flex-col items-center gap-1.5"
          >
            <span className="w-11 h-11 rounded-2xl bg-amber-50 flex items-center justify-center">
              <Users className="w-6 h-6 text-amber-600" />
            </span>
            <span className="font-bold text-ess-ink">Approval</span>
            <span className="text-xs text-gray-500">Antrean tim Anda</span>
          </button>
          <button
            onClick={() => navigate('/m/slip')}
            className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line flex flex-col items-center gap-1.5"
          >
            <span className="w-11 h-11 rounded-2xl bg-green-50 flex items-center justify-center">
              <Wallet className="w-6 h-6 text-ess-success" />
            </span>
            <span className="font-bold text-ess-ink">Slip Gaji</span>
            <span className="text-xs text-gray-500">
              {new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
            </span>
          </button>
        </div>

        {canOpenSmartRepair && (
          <button
            type="button"
            onClick={openSmartRepair}
            className="w-full bg-white rounded-2xl border border-ess-line shadow-sm p-3.5 flex items-center gap-3 text-left active:scale-[0.99] transition"
          >
            <span className="w-11 h-11 rounded-2xl bg-red-50 flex items-center justify-center shrink-0">
              <Wrench className="w-6 h-6 text-ess-primary" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-bold text-ess-ink">Smart Repair</span>
              <span className="block text-xs text-gray-500">Antrian &amp; pengerjaan servis</span>
            </span>
            <ExternalLink className="w-5 h-5 text-gray-400 shrink-0" />
          </button>
        )}
      </div>
    </div>
  );
}
