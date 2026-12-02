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
