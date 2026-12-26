import { NavbarUserMenu } from '@/components/shared/NavbarUserMenu';
import NotificationBell from '@/components/shared/NotificationBell';
import { useHydrateBranchStore } from '@/components/branch/BranchFilter';

interface POSLayoutProps {
  children: React.ReactNode;
  headerNav?: React.ReactNode;
}

export default function POSLayout({ children, headerNav }: POSLayoutProps) {
  useHydrateBranchStore();

  return (
    <div className="h-dvh bg-gray-50 dark:bg-gray-950 w-full overflow-x-hidden flex flex-col">
      {/* Minimal Header — logo left, account right */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-border shadow-sm">
        <div className="flex items-center justify-between h-14 px-4">
          {/* Left: Logo */}
          <div className="flex items-center gap-3">
            <img src="/logo/igd-group.png" alt="IGD Group Logo" className="h-9 w-auto object-contain flex-shrink-0" />
            <span className="text-sm font-extrabold tracking-wide text-foreground hidden sm:inline">ORBIT</span>
            {headerNav && <div className="ml-1 flex items-center">{headerNav}</div>}
          </div>

          {/* Right: Notifications + Account */}
          <div className="flex items-center gap-3 flex-shrink-0">
            {/* Notifications */}
            <NotificationBell />

            {/* User Menu */}
            <NavbarUserMenu />
          </div>
        </div>
      </header>

      {/* Full-width page content — no sidebar */}
      <main className="flex-1 min-h-0 w-full flex flex-col">
        {children}
      </main>
    </div>
  );
}
