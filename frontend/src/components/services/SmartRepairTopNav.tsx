import { Link, useLocation } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { cn } from '@/lib/utils';

export function SmartRepairTopNav() {
  const location = useLocation();
  const { hasPermission, hasAnyPermission } = usePermissions();

  const canCreate = hasPermission('action.service.smart_repair.create');
  const canWork = hasPermission('action.service.smart_repair.work');
  const canQueueAll = hasAnyPermission([
    'action.service.smart_repair.queue_all',
    'service.order.view',
  ]);
  const showQueue = canWork || canQueueAll;

  if (!canCreate && !showQueue) return null;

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
      {showQueue && (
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
