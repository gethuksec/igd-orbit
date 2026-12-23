// Opt-1 multi-PWA host detection: one React build is served on several
// single-level subdomains; each host gets its own install identity (manifest)
// and landing route. All routes stay reachable on every host (no hard guards
// in Opt-1 — entry point + install identity differ, the app is the same).
export type HostApp = 'landing' | 'admin' | 'employee' | 'pos' | 'repair';

export function getHostApp(hostname: string = window.location.hostname): HostApp {
  const h = hostname.toLowerCase();
  if (h.startsWith('pos-igd') || h.startsWith('pos.')) return 'pos';
  if (h.startsWith('sr-igd') || h.startsWith('sr.')) return 'repair';
  if (
    h.startsWith('employee-igd') ||
    h.startsWith('employee.') ||
    h.startsWith('myorbit.')
  )
    return 'employee';
  if (
    h.startsWith('orbit-igd') ||
    h.startsWith('orbit.') ||
    h.startsWith('dashboard.') ||
    h.startsWith('admin.')
  )
    return 'admin';
  // Landing: root domains serve the public LandingPage at /.
  if (h === 'igdponsel.com' || h === 'igd.ad8ya.cloud' || h === 'localhost')
    return 'landing';
  return 'admin';
}

export const HOST_DEFAULT_ROUTE: Record<HostApp, string> = {
  landing: '/',
  admin: '/admin',
  employee: '/m',
  pos: '/pos',
  repair: '/services/smart-repair',
};

const IGDPONSEL_TARGET_HOSTS: Record<HostApp, string> = {
  repair: 'sr.igdponsel.com',
  pos: 'pos.igdponsel.com',
  employee: 'myorbit.igdponsel.com',
  admin: 'orbit.igdponsel.com',
  landing: 'igdponsel.com',
};

const AD8YA_TARGET_HOSTS: Record<HostApp, string> = {
  repair: 'sr-igd.ad8ya.cloud',
  pos: 'pos-igd.ad8ya.cloud',
  employee: 'employee-igd.ad8ya.cloud',
  admin: 'orbit-igd.ad8ya.cloud',
  landing: 'igd.ad8ya.cloud',
};

function normalizePath(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}

function normalizeProtocol(currentProtocol?: string): string {
  const protocol =
    currentProtocol ||
    (typeof window !== 'undefined' ? window.location.protocol : '') ||
    'https:';
  return protocol.endsWith(':') ? protocol : `${protocol}:`;
}

export function getHostAppUrl(
  target: HostApp,
  path: string,
  currentHost?: string,
  currentProtocol?: string,
): string {
  const normalizedPath = normalizePath(path);
  const hostname = (
    currentHost ??
    (typeof window !== 'undefined' ? window.location.hostname : '')
  ).toLowerCase();

  if (hostname === 'igdponsel.com' || hostname.endsWith('.igdponsel.com')) {
    return `${normalizeProtocol(currentProtocol)}//${IGDPONSEL_TARGET_HOSTS[target]}${normalizedPath}`;
  }

  if (hostname === 'igd.ad8ya.cloud' || hostname.endsWith('-igd.ad8ya.cloud')) {
    return `${normalizeProtocol(currentProtocol)}//${AD8YA_TARGET_HOSTS[target]}${normalizedPath}`;
  }

  // Localhost, IP, and dev hosts stay same-origin.
  return normalizedPath;
}

export function getSmartRepairLandingPath(
  user?: { roles?: string[]; role?: { code?: string }; permissions?: string[] } | null,
): '/services/smart-repair' | '/services/smart-repair/queue' {
  const roles =
    Array.isArray(user?.roles) && user.roles.length > 0
      ? user.roles
      : user?.role?.code
        ? [user.role.code]
        : [];

  if (roles.includes('SUPERADMIN')) {
    return '/services/smart-repair';
  }

  const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
  const hasConfiguredSr = permissions.some((p) =>
    p.startsWith('action.service.smart_repair.'),
  );

  if (hasConfiguredSr) {
    return permissions.includes('action.service.smart_repair.create')
      ? '/services/smart-repair'
      : '/services/smart-repair/queue';
  }

  // Option-1 rollout fallback before smart_repair permissions are seeded.
  const nonTcRoles = ['CS', 'HS', 'SPV', 'OWNER', 'SUPERADMIN', 'MGR'];
  if (roles.includes('TC') && !roles.some((r) => nonTcRoles.includes(r))) {
    return '/services/smart-repair/queue';
  }

  return '/services/smart-repair';
}
