import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  LogOut,
  Moon,
  Settings,
  ShoppingCart,
  Sun,
  User,
  Zap,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useThemeStore } from '@/stores/themeStore';
import { api } from '@/services/api';
import { getSmartRepairLandingPath } from '@/utils/hostApp';
import { hasCatalogAccessForUser } from '@/utils/permission-visibility';

interface StoredUser {
  fullName?: string;
  position?: string | null;
  employee?: { position?: string | null } | null;
  roles?: string[];
  role?: { code?: string; name?: string };
  permissions?: string[];
  [key: string]: unknown;
}

const getStoredUser = (): StoredUser | null => {
  try {
    const raw = localStorage.getItem('user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as StoredUser;
    }
  } catch {
    // Ignore
  }
  return null;
};

export function NavbarUserMenu() {
  const navigate = useNavigate();
  const { resolved, setMode } = useThemeStore();
  const [user, setUser] = useState<StoredUser>(() => getStoredUser() ?? { fullName: 'Admin' });

  useEffect(() => {
    const storedUser = getStoredUser();
    if (!storedUser) return;
    if (!localStorage.getItem('access_token')) return;
    if ('position' in storedUser) return;

    let cancelled = false;

    const hydratePosition = async () => {
      try {
        const res = await api.get('/auth/me');
        const pos = (res.data?.data ?? res.data)?.employee?.position ?? null;
        if (cancelled) return;
        setUser((prev) => ({ ...prev, position: pos }));
        try {
          const latest = getStoredUser() ?? storedUser;
          localStorage.setItem('user', JSON.stringify({ ...latest, position: pos }));
        } catch {
          // Ignore
        }
      } catch {
        // Ignore silently
      }
    };

    hydratePosition();
    return () => {
      cancelled = true;
    };
  }, []);

  const fullName = user?.fullName || 'Admin';
  const initial = fullName.charAt(0).toUpperCase() || 'A';
  const rawJabatan = user?.position ?? user?.employee?.position ?? null;
  const jabatan = typeof rawJabatan === 'string' && rawJabatan.trim().length > 0 ? rawJabatan : null;
  const isDark = resolved === 'dark';
  const canAccessPos = hasCatalogAccessForUser(user, 'POS');
  const canAccessSmartRepair = hasCatalogAccessForUser(user, 'Smart Repair');

  const toggleTheme = () => setMode(isDark ? 'light' : 'dark');

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="flex items-center gap-2 px-3 py-2 h-auto">
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-gradient-to-r from-primary-600 to-primary-500 text-white text-sm">
              {initial}
            </AvatarFallback>
          </Avatar>
          <div className="hidden md:flex flex-col items-start text-left">
            <span className="text-sm font-semibold text-foreground leading-tight">{fullName}</span>
            {jabatan && (
              <span className="text-xs text-muted-foreground leading-tight">{jabatan}</span>
            )}
          </div>
          <ChevronDown className="w-4 h-4 text-muted-foreground hidden md:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="md:hidden font-normal">
          <span className="block text-sm font-semibold text-foreground">{fullName}</span>
          {jabatan && (
            <span className="block text-xs text-muted-foreground">{jabatan}</span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="md:hidden" />
        <DropdownMenuItem onClick={() => navigate('/profile')}>
          <User className="w-4 h-4 mr-2" />
          Profil
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate('/settings')}>
          <Settings className="w-4 h-4 mr-2" />
          Pengaturan
        </DropdownMenuItem>
        {canAccessPos && (
          <DropdownMenuItem asChild>
            <a href="/pos" target="_blank" rel="noopener noreferrer">
              <ShoppingCart className="w-4 h-4 mr-2" />
              POS
            </a>
          </DropdownMenuItem>
        )}
        {canAccessSmartRepair && (
          <DropdownMenuItem asChild>
            <a
              href={getSmartRepairLandingPath(user)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Zap className="w-4 h-4 mr-2" />
              Smart Repair
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            toggleTheme();
          }}
          className="flex items-center justify-between cursor-pointer"
        >
          <span className="flex items-center gap-2">
            {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            <span>Tema Gelap</span>
          </span>
          <span className="pointer-events-none">
            <Switch checked={isDark} readOnly aria-label="Tema Gelap" tabIndex={-1} />
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleLogout}
          className="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Keluar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
