import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { ClipboardList, Home, Inbox, User, Users } from 'lucide-react';
import { api } from '../../services/api';
import { hrService } from '../../services/hr.service';
import { useNotificationSocket } from '@/hooks/useNotifications';

export interface MeUser {
  id: string;
  email: string;
  fullName?: string;
  mustChangePassword?: boolean;
  roles?: string[];
  permissions?: string[];
  employee?: {
    id?: string;
    fullName?: string;
    position?: string;
    nip?: string;
    phone?: string;
    division?: string;
    department?: string;
    branch?: string;
    hireDate?: string;
    employmentType?: string;
    manager?: string;
  } | null;
  userBranches?: Array<{
    branchId: string;
    branch?: { id: string; name?: string };
    role?: { name?: string };
  }>;
}

export function useMe() {
  const location = useLocation();
  const isLogin = location.pathname.startsWith('/m/login');
  return useQuery({
    queryKey: ['m-me'],
    queryFn: async (): Promise<MeUser | null> => {
      try {
        const res = await api.get('/auth/me');
        return res.data as MeUser;
      } catch {
        return null;
      }
    },
    // Never probe the session from the login screen itself — an empty token
    // would 401 and the interceptor would reload-loop.
    enabled: !isLogin,
    staleTime: 60_000,
    retry: false,
  });
}

// IGDERP-391: role codes are position-title codes (AS-SE, SPV-HRD, SPV-MKT…).
// Exact matching treated every hyphenated manager title as staff — the queue
// showed up but the tab landed on the empty notification centre. Match the
// line-manager families by prefix.
const MANAGER_ROLES = ['HS', 'MU', 'MM', 'MO', 'MS', 'MGR', 'CHR', 'CFO', 'CSO', 'OWNER', 'SUPERADMIN'];
const MANAGER_ROLE_PREFIXES = ['SPV', 'AS-'];

export function isManagerLike(me?: MeUser | null): boolean {
  const branchRoles = (me?.userBranches ?? []).map((b) => (b.role?.name ?? '').toUpperCase());
  const topRoles = ((me as any)?.roles ?? []).map((r: string) => String(r).toUpperCase());
  return [...branchRoles, ...topRoles].some(
    (r) => MANAGER_ROLES.includes(r) || MANAGER_ROLE_PREFIXES.some((p) => r.startsWith(p)),
  );
}

// IGDERP-373: Stitch 5-tab nav (Indonesian labels, active = enterprise red).
// IGDERP-391: the Approval tab always lands on the real queue — it used to
// redirect staff to /m/inbox (an empty notification centre) even when the
// server had already handed them approvable items.
const TABS = [
  { to: '/m', label: 'Beranda', icon: Home, end: true },
  { to: '/m/employee', label: 'Karyawan', icon: Users, end: false },
  { to: '/m/request', label: 'Pengajuan', icon: ClipboardList, end: false },
  { to: '/m/approvals', label: 'Approval', icon: Inbox, end: false, badge: true },
  { to: '/m/profile', label: 'Profil', icon: User, end: false },
];

/** IGDERP-373: ESS shell. No global header — each screen renders its own
 *  (enterprise-red beranda banner vs white title headers, per Stitch). */
export default function MobileShell() {
  const { data: me, isLoading } = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const isLogin = location.pathname.startsWith('/m/login');

  useNotificationSocket(!isLogin && !!me);

  // Stitch badge: the server's awaitingDecision already counts only items the
  // caller may decide (IGDERP-391), so the badge no longer needs a role guess.
  const { data: approvals } = useQuery({
    queryKey: ['m-shell-approvals'],
    queryFn: () => hrService.getPendingApprovals(),
    enabled: !isLogin,
    staleTime: 60_000,
    retry: false,
  });
  const pendingCount = (approvals as any)?.awaitingDecision ?? 0;

  useEffect(() => {
    if (!isLogin && !isLoading && !me) {
      navigate('/m/login', { replace: true });
    }
  }, [me, isLoading, isLogin, navigate]);

  if (isLogin) {
    return (
      <div className="min-h-dvh bg-gray-100 flex justify-center">
        <div className="w-full max-w-md bg-white min-h-dvh font-ess-body">
          <Outlet />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-gray-100 flex justify-center">
      <div className="m-shell w-full max-w-md bg-ess-canvas min-h-dvh flex flex-col relative font-ess-body text-ess-ink">
        {/* Reused desktop pages have sticky bottom-0 action bars —
            lift them above the fixed tabbar inside the mobile shell. */}
        <style>{`.m-shell .sticky.bottom-0 { bottom: 96px !important; }`}</style>
        <main className="flex-1 px-4 py-3 pb-32">
          <Outlet />
        </main>
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-white border-t border-ess-line flex px-1 pt-2 pb-5 z-20">
          {TABS.map(({ to, label, icon: Icon, end, badge }: any) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className="flex-1 flex flex-col items-center gap-0.5 py-1 relative"
            >
              {({ isActive }) => (
                <>
                  <span className="relative">
                    <Icon className={`w-6 h-6 ${isActive ? 'text-ess-primary' : 'text-gray-400'}`} />
                    {!!badge && pendingCount > 0 && (
                      <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-ess-primary text-white text-[10px] font-bold flex items-center justify-center">
                        {pendingCount > 9 ? '9+' : pendingCount}
                      </span>
                    )}
                  </span>
                  <span
                    className={`text-[11px] font-medium ${isActive ? 'text-ess-primary' : 'text-gray-500'}`}
                  >
                    {label}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
