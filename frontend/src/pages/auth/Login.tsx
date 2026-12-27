import { useState, useEffect } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { LogIn, Mail, Lock, AlertCircle, Crown, ArrowLeft, KeyRound } from 'lucide-react';
import { api } from '../../services/api';
import { getHostApp, getSmartRepairLandingPath } from '../../utils/hostApp';
import { matchesAnyPermission } from '../../utils/permission-visibility';

// Ordered fallback candidates used to pick the first permitted module route
// when a user has no dashboard / Smart Repair landing permission.
const MODULE_ROUTE_CANDIDATES: Array<{ path: string; keys: string[] }> = [
  { path: '/pos', keys: ['action.pos.create', 'action.pos.edit'] },
  { path: '/sales/history', keys: ['sales.history.view'] },
  { path: '/sales/returns', keys: ['sales.retur.view', 'sales.retur.create'] },
  { path: '/service-orders', keys: ['service.order.view', 'action.service.create', 'action.service.edit', 'action.service.delete', 'action.service.assign'] },
  { path: '/service-returns', keys: ['service.return.view', 'service.return.create', 'service.return.edit', 'service.return.approve'] },
  { path: '/customers', keys: ['master_data.customer.view', 'master_data.customer.create', 'master_data.customer.edit', 'master_data.customer.delete'] },
  { path: '/customer-types', keys: ['master_data.customer_type.view'] },
  { path: '/customer-tiers', keys: ['master_data.customer_tier.view'] },
  { path: '/payment-terms', keys: ['master_data.payment_term.view'] },
  { path: '/payment-methods', keys: ['master_data.payment_method.view'] },
  { path: '/products', keys: ['master_data.product.view', 'master_data.product.create', 'master_data.product.edit', 'master_data.product.delete'] },
  { path: '/categories', keys: ['master_data.category.view', 'master_data.category.create', 'master_data.category.edit', 'master_data.category.delete'] },
  { path: '/brands', keys: ['master_data.brand.view', 'master_data.brand.create', 'master_data.brand.edit', 'master_data.brand.delete'] },
  { path: '/colors', keys: ['master_data.color.view'] },
  { path: '/units', keys: ['master_data.unit.view'] },
  { path: '/sizes', keys: ['master_data.size.view'] },
  { path: '/product-grades', keys: ['master_data.product_grade.view'] },
  { path: '/racks', keys: ['master_data.rack.view'] },
  { path: '/suppliers', keys: ['master_data.supplier.view', 'master_data.supplier.create', 'master_data.supplier.edit', 'master_data.supplier.delete'] },
  { path: '/expeditions', keys: ['master_data.expedition.view'] },
  { path: '/branches', keys: ['master_data.branch.view'] },
  { path: '/warehouses', keys: ['master_data.warehouse.view'] },
  { path: '/warehouses/corrections', keys: ['master_data.stock_correction.view'] },
  { path: '/service-types', keys: ['master_data.service_type.view', 'master_data.service_type.create', 'master_data.service_type.edit', 'master_data.service_type.delete'] },
  { path: '/service-checkpoints', keys: ['master_data.service_checkpoint.view'] },
  { path: '/device-types', keys: ['master_data.device_type.view'] },
  { path: '/purchasing/po', keys: ['purchasing.po.view', 'purchasing.po.create', 'purchasing.po.approve', 'purchasing.edit_after_approval'] },
  { path: '/purchasing/goods-receipt', keys: ['purchasing.goods_receipt.view', 'purchasing.po.receive'] },
  { path: '/purchasing/returns', keys: ['purchasing.return.view'] },
  { path: '/purchasing/approval', keys: ['purchasing.approval.view'] },
  { path: '/inventory/stock', keys: ['inventory.stock.view', 'inventory.stock.adjust'] },
  { path: '/inventory/requests', keys: ['inventory.request.view', 'inventory.request.approve'] },
  { path: '/inventory/stock-in', keys: ['inventory.stock_in.view', 'inventory.stock_in.create'] },
  { path: '/inventory/stock-out', keys: ['inventory.stock_out.view', 'inventory.stock_out.create'] },
  { path: '/inventory/transfer', keys: ['inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve'] },
  { path: '/inventory/mutasi', keys: ['inventory.mutasi.view', 'inventory.mutasi.create'] },
  { path: '/inventory/opname', keys: ['inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve'] },
  { path: '/inventory/movements', keys: ['inventory.history.view'] },
  { path: '/inventory/alerts', keys: ['inventory.alert.view'] },
  { path: '/finance/coa', keys: ['finance.coa.view', 'finance.coa.create', 'finance.coa.edit'] },
  { path: '/finance/journal', keys: ['finance.journal.view', 'finance.journal.create'] },
  { path: '/finance/cash-transfer', keys: ['finance.cash_transfer.view', 'finance.cash_transfer.create'] },
  { path: '/finance/ap', keys: ['finance.ap.view'] },
  { path: '/finance/expenses', keys: ['finance.expense.view', 'finance.expense.create', 'finance.expense.approve', 'finance.expense.pay', 'finance.expense.delete'] },
  { path: '/finance/ar', keys: ['finance.ar.view', 'finance.ar.create'] },
  { path: '/finance/assets', keys: ['finance.asset.view'] },
  { path: '/finance/prive', keys: ['finance.prive.view'] },
  { path: '/finance/petty-cash', keys: ['finance.petty_cash.view', 'finance.petty_cash.create'] },
  { path: '/finance/reports', keys: ['finance.report.view'] },
  { path: '/hr/employees', keys: ['hr.employee.view', 'hr.employee.create', 'hr.employee.edit', 'hr.employee.deactivate'] },
  { path: '/hr/attendance', keys: ['hr.attendance.view', 'hr.attendance.approve'] },
  { path: '/hr/contracts', keys: ['hr.contract.view'] },
  { path: '/hr/kpi', keys: ['hr.kpi.view', 'hr.kpi.create', 'hr.kpi.score', 'hr.kpi.lock'] },
  { path: '/hr/payroll', keys: ['hr.payroll.view'] },
  { path: '/hr/libur', keys: ['hr.libur.view', 'hr.libur.approve'] },
  { path: '/hr/shifting', keys: ['hr.shift.view', 'hr.shift_swap.approve'] },
  { path: '/hr/approval/cuti', keys: ['hr.leave.view', 'hr.leave.approve'] },
  { path: '/hr/approval/lembur', keys: ['hr.overtime.view', 'hr.overtime.approve'] },
  { path: '/users', keys: ['users.user.view', 'users.user.create', 'users.user.edit', 'users.user.deactivate', 'users.password.approve'] },
  { path: '/roles', keys: ['roles.role.view', 'roles.role.create', 'roles.role.edit', 'roles.role.delete'] },
  { path: '/mandatory-rules', keys: ['roles.mandatory.view'] },
  { path: '/admin/activity-logs', keys: ['admin.audit_log.view'] },
  { path: '/admin/approval', keys: ['admin.approval.view'] },
  { path: '/admin/general/barcode', keys: ['admin.general.barcode.view'] },
  { path: '/admin/general/notifications', keys: ['admin.general.notifications.view'] },
  { path: '/admin/general', keys: ['admin.general.view'] },
  { path: '/admin/sync/whatsapp', keys: ['admin.sync.whatsapp.view'] },
  { path: '/admin/sync/marketplace', keys: ['admin.sync.marketplace.view'] },
  { path: '/admin/sync/website', keys: ['admin.sync.website.view'] },
  { path: '/admin/sync/platform', keys: ['admin.sync.platform.view'] },
  { path: '/reports/purchase', keys: ['report.purchase.view'] },
  { path: '/reports/sales', keys: ['report.sales.view'] },
  { path: '/reports/service', keys: ['report.service.view'] },
  { path: '/reports/inventory', keys: ['report.inventory.view'] },
  { path: '/reports/staff', keys: ['report.staff.view'] },
  { path: '/reports/outlet', keys: ['report.outlet.view'] },
];

export const getDefaultRouteForUser = (user: any): string => {
  const hostApp = getHostApp();
  if (hostApp === 'repair') {
    return getSmartRepairLandingPath(user);
  }
  if (hostApp === 'pos') {
    return '/pos';
  }
  if (hostApp === 'employee') {
    return '/m';
  }

  const roles: string[] =
    user?.roles || (user?.role?.code ? [user.role.code] : []);
  if (roles.includes('SUPERADMIN')) {
    return '/admin';
  }

  const permissions: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
  const has = (key: string) => matchesAnyPermission(permissions, [key]);

  if (has('dashboard.view')) return '/admin';
  if (has('dashboard.sales.view')) return '/admin/sales';
  if (has('dashboard.inventory.view')) return '/admin/inventory';
  if (has('dashboard.service.view')) return '/admin/service';
  if (has('action.service.smart_repair.create')) return '/services/smart-repair';
  if (
    has('action.service.smart_repair.work') ||
    has('action.service.smart_repair.queue_all')
  ) {
    return '/services/smart-repair/queue';
  }

  for (const candidate of MODULE_ROUTE_CANDIDATES) {
    if (matchesAnyPermission(permissions, candidate.keys)) {
      return candidate.path;
    }
  }

  return '/profile';
};

// T22 — a safe destination from the ?next= query param (local paths only)
const getNextPath = (search: string): string | null => {
  const next = new URLSearchParams(search).get('next');
  if (next && next.startsWith('/') && !next.startsWith('//')) {
    return next;
  }
  return null;
};

type Step = 'email' | 'password' | 'setup';

export default function Login() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  // T22 — session expired banner (?expired=1 set by the 401 interceptor)
  const sessionExpired = new URLSearchParams(location.search).get('expired') === '1';

  // If already logged in, redirect away from /login (honoring ?next= if present)
  useEffect(() => {
    try {
      const token = localStorage.getItem('access_token');
      const rawUser = localStorage.getItem('user');
      const user = rawUser ? JSON.parse(rawUser) : null;

      if (token && user) {
        const target = getNextPath(location.search) || getDefaultRouteForUser(user);
        navigate(target, { replace: true });
      }
    } catch {
      // ignore parse errors, treat as not logged in
    }
  }, [navigate, location.search]);

  const storeSessionAndGo = (data: any) => {
    const token = data.accessToken || data.access_token;
    if (token) {
      localStorage.setItem('access_token', token);
    }
    if (data.refreshToken) {
      localStorage.setItem('refresh_token', data.refreshToken);
    }
    if (data.user) {
      localStorage.setItem('user', JSON.stringify(data.user));
    }

    const target =
      (data.user as any)?.mustChangePassword === true
        ? // Safety net — set-first-password clears the flag, so this
          // normally never hits. Kept for accounts predating the flow.
          '/profile'
        : getNextPath(location.search) || getDefaultRouteForUser(data.user);
    navigate(target, { replace: true });
  };

  // Step 1: email → is this a first login?
  const handleEmailNext = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const response = await api.post('/auth/first-login-status', { email });
      const data = response.data.data || response.data;
      setStep(data.isFirstLogin ? 'setup' : 'password');
    } catch (err: any) {
      const status = err.response?.status;
      setError(
        status === 404
          ? 'Email tidak terdaftar'
          : err.response?.data?.message || err.message || 'Email tidak valid',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await api.post('/auth/login', { email, password });
      const data = response.data.data || response.data;
      storeSessionAndGo(data);
    } catch (err: any) {
      console.error('Login error:', err);
      const errorMessage = err.response?.data?.message || err.message || 'Email atau password salah';
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2a: first login — employee sets their own password (auto-login).
  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password tidak sama');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password minimal 8 karakter');
      return;
    }
    setIsLoading(true);

    try {
      const response = await api.post('/auth/set-first-password', { email, newPassword });
      const data = response.data.data || response.data;
      storeSessionAndGo(data);
    } catch (err: any) {
      console.error('Set password error:', err);
      const errorMessage = err.response?.data?.message || err.message || 'Gagal membuat password';
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const backToEmail = () => {
    setStep('email');
    setError('');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 via-white to-accent-50 dark:bg-none dark:bg-gray-950 flex items-center justify-center p-6">
      <div className="max-w-md w-full">
        {/* Logo & Title */}
        <div className="text-center mb-8">
          <img
            src="/logo/igd-group.png"
            alt="IGD Group"
            className="h-24 w-auto mx-auto mb-4 object-contain"
          />
          <h1 className="text-3xl font-semibold text-gray-900 dark:text-gray-100">ORBIT</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Login karyawan untuk mengakses dashboard internal</p>
        </div>

        {/* Login Card */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-800 p-8">
          {/* Session expired banner (from ?expired=1 set by the 401 interceptor) */}
          {sessionExpired && (
            <div className="mb-4 p-4 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                  Sesi berakhir, silakan login kembali
                </p>
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="mb-4 p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-medium text-red-800 dark:text-red-200">{error}</p>
              </div>
            </div>
          )}

          {step === 'email' && (
            <form onSubmit={handleEmailNext} className="space-y-6">
              {/* Email Input */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Email</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                  </div>
                  <input
                    type="email"
                    data-caps='off'
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="block w-full pl-10 pr-3 py-3 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-colors"
                    placeholder="admin@igd.com"
                    required
                  />
                </div>
              </div>

              {/* Continue Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white rounded-lg font-semibold hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 shadow-lg transition-colors disabled:opacity-50"
              >
                {isLoading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <LogIn className="w-5 h-5" />
                    <span>Lanjut</span>
                  </>
                )}
              </button>
            </form>
          )}

          {step === 'password' && (
            <form onSubmit={handleLogin} className="space-y-6">
              {/* Email recap */}
              <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 dark:bg-gray-950 px-3 py-2.5 border border-gray-200 dark:border-gray-700">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">{email}</p>
                <button
                  type="button"
                  onClick={backToEmail}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-700"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Ganti
                </button>
              </div>

              {/* Password Input */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Password</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                  </div>
                  <input
                    type="password"
                    data-caps='off'
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="block w-full pl-10 pr-3 py-3 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-colors"
                    placeholder="••••••••"
                    required
                    autoFocus
                  />
                </div>
              </div>

              {/* Remember (no forgot password for internal login) */}
              <div className="flex items-center justify-between">
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    className="w-4 h-4 text-primary-600 dark:text-primary-400 border-gray-300 dark:border-gray-600 rounded focus:ring-primary-500"
                  />
                  <span className="ml-2 text-sm text-gray-600 dark:text-gray-400">Ingat saya</span>
                </label>
              </div>

              {/* Login Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white rounded-lg font-semibold hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 shadow-lg transition-colors disabled:opacity-50"
              >
                {isLoading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <LogIn className="w-5 h-5" />
                    <span>Masuk</span>
                  </>
                )}
              </button>
            </form>
          )}

          {step === 'setup' && (
            <form onSubmit={handleSetup} className="space-y-6">
              {/* Email recap */}
              <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 dark:bg-gray-950 px-3 py-2.5 border border-gray-200 dark:border-gray-700">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">{email}</p>
                <button
                  type="button"
                  onClick={backToEmail}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-700"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Ganti
                </button>
              </div>

              {/* First-login notice */}
              <div className="p-4 bg-primary-50 dark:bg-primary-950 border border-primary-200 dark:border-primary-800 rounded-lg flex items-start gap-3">
                <KeyRound className="w-5 h-5 text-primary-600 dark:text-primary-400 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-primary-800 dark:text-primary-200">
                  Akun baru — buat password kamu untuk login pertama kali.
                </p>
              </div>

              {/* New password */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Password baru</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                  </div>
                  <input
                    type="password"
                    data-caps='off'
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="block w-full pl-10 pr-3 py-3 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-colors"
                    placeholder="Minimal 8 karakter"
                    required
                    minLength={8}
                    autoFocus
                  />
                </div>
                <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                  Huruf besar + kecil + angka + karakter khusus.
                </p>
              </div>

              {/* Confirm password */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Konfirmasi password</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-gray-400 dark:text-gray-500" />
                  </div>
                  <input
                    type="password"
                    data-caps='off'
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="block w-full pl-10 pr-3 py-3 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-colors"
                    placeholder="Ulangi password"
                    required
                  />
                </div>
              </div>

              {/* Setup Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white rounded-lg font-semibold hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 shadow-lg transition-colors disabled:opacity-50"
              >
                {isLoading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <KeyRound className="w-5 h-5" />
                    <span>Buat password & masuk</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* Demo credentials (ORG-REAL, IGDERP-237) — bootstrap accounts only.
              Rendered only when VITE_SHOW_DEMO_LOGIN=true. Never enable in production. */}
          {import.meta.env.VITE_SHOW_DEMO_LOGIN === 'true' && step === 'email' && (
            <>
              {/* Divider */}
              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-200 dark:border-gray-700"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-2 bg-white dark:bg-gray-900 text-gray-500 dark:text-gray-400">Atau gunakan kredensial demo</span>
                </div>
              </div>

              {/* Demo Credentials - bootstrap accounts only */}
              <div className="space-y-2">
                {/* Tier 0 - Super Admin */}
                <button
                  type="button"
                  onClick={() => {
                    setEmail('superadmin@igdgroup.com');
                    setPassword('SuperAdmin@1234');
                    setStep('password');
                  }}
                  className="w-full text-left px-3 py-2.5 bg-gray-50 dark:bg-gray-950 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-800 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg transition-colors"
                >
                  <p className="flex items-center gap-2 text-xs font-medium text-gray-900 dark:text-gray-100">
                    <Crown className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
                    Super Administrator (Full Access)
                    <span className="ml-auto font-mono font-normal text-gray-500 dark:text-gray-400">Tier 0</span>
                  </p>
                  <p className="mt-1 font-mono text-xs text-gray-500 dark:text-gray-400">superadmin@igdgroup.com · SuperAdmin@1234</p>
                </button>

                {/* Tier 1 - Executive */}
                <button
                  type="button"
                  onClick={() => {
                    setEmail('owner@igdgroup.com');
                    setPassword('Owner@1234');
                    setStep('password');
                  }}
                  className="w-full text-left px-3 py-2.5 bg-gray-50 dark:bg-gray-950 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-800 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg transition-colors"
                >
                  <p className="flex items-center gap-2 text-xs font-medium text-gray-900 dark:text-gray-100">
                    <Crown className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
                    Owner (Semua Cabang)
                    <span className="ml-auto font-mono font-normal text-gray-500 dark:text-gray-400">Tier 1</span>
                  </p>
                  <p className="mt-1 font-mono text-xs text-gray-500 dark:text-gray-400">owner@igdgroup.com · Owner@1234</p>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="mt-6 flex flex-col items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-semibold"
          >
            ← Kembali ke halaman utama
          </button>
          <p className="text-center text-[11px] md:text-xs">
            © {new Date().getFullYear()} ORBIT.
          </p>
        </div>
      </div>
    </div>
  );
}
