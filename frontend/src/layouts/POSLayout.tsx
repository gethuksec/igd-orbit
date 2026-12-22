import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NavbarUserMenu } from '@/components/shared/NavbarUserMenu';

interface POSLayoutProps {
  children: React.ReactNode;
}

export default function POSLayout({ children }: POSLayoutProps) {
  return (
    <div className="h-dvh bg-gray-50 dark:bg-gray-950 w-full overflow-x-hidden flex flex-col">
      {/* Minimal Header — logo left, account right */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-border shadow-sm">
        <div className="flex items-center justify-between h-14 px-4">
          {/* Left: Logo */}
          <div className="flex items-center gap-3">
            <img src="/logo/igd-group.png" alt="IGD Group Logo" className="h-9 w-auto object-contain flex-shrink-0" />
            <span className="text-sm font-extrabold tracking-wide text-foreground hidden sm:inline">ORBIT</span>
          </div>

          {/* Right: Notifications + Account */}
          <div className="flex items-center gap-3 flex-shrink-0">
            {/* Notifications */}
            <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
              <Bell className="w-5 h-5" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-primary-600 rounded-full" />
            </Button>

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
