import { Link, useLocation } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { cn } from '@/lib/utils';

function getStoredUser(): any {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const CREATE_FALLBACK_ROLES = ['SUPERADMIN', 'OWNER', 'CS', 'HS', 'SPV', 'MGR'];
const WORK_FALLBACK_ROLES = ['SUPERADMIN', 'OWNER', 'CS', 'TC', 'HS', 'SPV', 'MGR'];

export function SmartRepairTopNav() {
  const location = useLocation();
  const { hasPermission, userRoles } = usePermissions();
  const user = getStoredUser();

  // Option-1 rollout safety: live DB roles may not yet carry action.service.smart_repair.* keys.
  const hasConfiguredSr =
    Array.isArray(user?.permissions) &&
    user.permissions.some((p: string) => p.startsWith('action.service.smart_repair.'));

  const canCreate =
    hasPermission('action.service.smart_repair.create') ||
    (!hasConfiguredSr && userRoles.some((r: string) => CREATE_FALLBACK_ROLES.includes(r)));

  const canWork =
    hasPermission('action.service.smart_repair.work') ||
    (!hasConfiguredSr && userRoles.some((r: string) => WORK_FALLBACK_ROLES.includes(r)));

  if (!canCreate && !canWork) return null;

  const pathname = location.pathname;
  const intakeActive = pathname === '/services/smart-repair';
  const queueActive =
    pathname.startsWith('/services/smart-repair/queue') ||
    (pathname.startsWith('/services/smart-repair/') && pathname !== '/services/smart-repair');

  const tabClass = (active: boolean) =>
    cn(
      'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap',
      active
        ? 'bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300 shadow-sm'
        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
    );

  return (
    <nav
      aria-label="Smart Repair"
      className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
    >
      {canCreate && (
        <Link
          to="/services/smart-repair"
          aria-current={intakeActive ? 'page' : undefined}
          className={tabClass(intakeActive)}
        >
          Intake
        </Link>
      )}
      {canWork && (
        <Link
          to="/services/smart-repair/queue"
          aria-current={queueActive ? 'page' : undefined}
          className={tabClass(queueActive)}
        >
          Antrian
        </Link>
      )}
    </nav>
  );
}

export default SmartRepairTopNav;
