import { useState, useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Package,
  Warehouse,
  ShoppingCart,
  Wrench,
  Bell,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  Settings,
  ShieldCheck,
  User,
  UserCog,
  Shield,
  DollarSign,
  FileText,
  CreditCard,
  Receipt,
  Building2,
  Tag,
  Award,
  Store,
  Boxes,
  ArrowRightLeft,
  RefreshCcw,
  ArrowDownToLine,
  ArrowUpFromLine,
  Palette,
  Ruler,
  Maximize,
  ClipboardCheck,
  ClipboardList,
  Smartphone,
  Truck,
  ReceiptText,
  Wallet,
  BarChart3,
  Clock,
  CalendarDays,
  Banknote,
  Target,
  RotateCcw,
  ScanBarcode,
  Zap,
  ScrollText,
  Gavel,
  Briefcase,
  MapPin,
  Database,
  Stamp,
  AlarmClock,
  History,
} from 'lucide-react';
import type { Branch } from '@/services/public.service';
import { publicService } from '@/services/public.service';
import { useBranchStore } from '@/stores/branchStore';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { isBranchVisible } from '@/components/shared/PermissionAccordion';
import { PERMISSION_CATALOG } from '@/config/permission-catalog';
import type { PermissionNode } from '@/types/permission';
import { MenuItem, MenuGroup, NavbarUserMenu } from '@/components/shared';

interface DashboardLayoutProps {
  children: ReactNode;
}

// Get user from localStorage or auth store
const getUser = () => {
  try {
    const userStr = localStorage.getItem('user');
    if (userStr) return JSON.parse(userStr);
  } catch {
    // Ignore
  }
  return { fullName: 'Admin', role: { name: 'Administrator', code: 'ADMIN' } };
};

const SIDEBAR_WIDTH = 280;
const SIDEBAR_COLLAPSED_DESKTOP = 64;
const SIDEBAR_COLLAPSED_MOBILE = 56;

const FINANCE_ROLES = ['SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO'];

interface MenuItem {
  icon: any;
  label: string;
  path?: string;
  roles?: string[];
  permission?: string;
  children?: MenuItem[];
}

/**
 * Wildcard-aware permission matching (mirrors backend patternMatchesKey in
 * backend/src/shared/utils/permissions.util.ts).
 * '*' consumes zero or more segments: 'master_data.*.view' matches
 * 'master_data.customer.view' and 'master_data.customer_type.view'.
 */
function patternMatchesKey(pattern: string, key: string): boolean {
  const p = pattern.split('.');
  const k = key.split('.');
  const m = p.length;
  const n = k.length;
  const dp: boolean[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(false));
  dp[0][0] = true;
  for (let i = 1; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      if (p[i - 1] === '*') {
        dp[i][j] = dp[i - 1][j] || (j > 0 && dp[i][j - 1]);
      } else if (j > 0) {
        dp[i][j] = dp[i - 1][j - 1] && p[i - 1] === k[j - 1];
      }
    }
  }
  return dp[m][n];
}

function collectLeafKeys(nodes: PermissionNode[]): string[] {
  const keys: string[] = [];
  const walk = (node: PermissionNode) => {
    if (node.key) keys.push(node.key);
    for (const c of node.children || []) walk(c);
  };
  for (const n of nodes) walk(n);
  return keys;
}

const CATALOG_KEYS = collectLeafKeys(PERMISSION_CATALOG);

/**
 * Expand a user's raw permission patterns (e.g. 'purchasing.*.view') into the
 * concrete catalog keys they cover, so sidebar visibility (exact-match
 * isBranchVisible) honors wildcard role defaults — the D-PERM model.
 */
function expandPermissions(patterns: string[]): Set<string> {
  const out = new Set<string>();
  for (const p of patterns || []) {
    out.add(p);
    if (!p.includes('*')) continue;
    for (const k of CATALOG_KEYS) {
      if (patternMatchesKey(p, k)) out.add(k);
    }
  }
  return out;
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({});
  const [openFlyoutKey, setOpenFlyoutKey] = useState<string | null>(null);
  const user = getUser();
  const { setBranches } = useBranchStore();
  const location = useLocation();

  // Menu keys are namespaced: top-level = lowercase label, nested = `<parent>-<label>`
  const getMenuKey = (label: string) => label.toLowerCase().replace(/\s+/g, '');
  const menuKeyFor = (item: MenuItem, parentKey?: string): string =>
    parentKey ? `${parentKey}-${getMenuKey(item.label)}` : getMenuKey(item.label);

  // Find the best menu match by longest matching path prefix (group → subgroup → …)
  function findBestMenuMatch(
    items: MenuItem[],
    path: string,
    parentKey?: string,
  ): { chain: string[]; path: string } | null {
    let best: { chain: string[]; path: string } | null = null;
    for (const item of items) {
      const key = menuKeyFor(item, parentKey);
      if (item.path && (path === item.path || path.startsWith(item.path + '/'))) {
        if (!best || item.path.length > best.path.length) {
          best = { chain: [key], path: item.path };
        }
      }
      if (item.children) {
        const sub = findBestMenuMatch(item.children, path, key);
        if (sub && (!best || sub.path.length > best.path.length)) {
          best = { chain: [key, ...sub.chain], path: sub.path };
        }
      }
    }
    return best;
  }

  function findMenuChain(items: MenuItem[], path: string, parentKey?: string): string[] {
    return findBestMenuMatch(items, path, parentKey)?.chain ?? [];
  }

  useEffect(() => {
    const chain = findMenuChain(allMenuItems, location.pathname);
    if (chain.length > 0) {
      setExpandedMenus(() => {
        const next: Record<string, boolean> = {};
        for (const key of chain) next[key] = true;
        return next;
      });
    }
    setOpenFlyoutKey(null);
    if (isMobile) setSidebarOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Close any open flyout when the sidebar expands
  useEffect(() => {
    if (sidebarOpen) setOpenFlyoutKey(null);
  }, [sidebarOpen]);

  // Handle responsive behavior
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 1024);
      if (window.innerWidth < 1024) {
        setSidebarOpen(false);
      } else {
        setSidebarOpen(true);
      }
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Load branches (reference list only — D7: no global selection, pages filter themselves)
  useEffect(() => {
    const loadBranches = async () => {
      try {
        const data = await publicService.getBranches();
        let branches: Branch[] = data || [];

        if (user?.branchIds && Array.isArray(user.branchIds) && user.branchIds.length > 0) {
          const filtered = branches.filter((b: Branch) => user.branchIds.includes(b.id));
          branches = filtered.length > 0 ? filtered : branches;
        }

        setBranches(branches);
      } catch (error) {
        console.error('Failed to load branches:', error);
      }
    };

    loadBranches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Menu structure with submenus — restructured 2026-08-22 per client reference:
  // Master Data (Customer/Product/Logistik/Outlet/Gudang), Purchase, Sales,
  // Service, Inventory, Accounting, Staff, Report, Administrator.
  const allMenuItems: MenuItem[] = [
    {
      icon: LayoutDashboard,
      label: 'Dashboard',
      path: '/admin',
      permission: 'dashboard.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'],
    },
    {
      icon: Package,
      label: 'Master Data',
      permission: 'master_data.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CS'],
      children: [
        {
          icon: Users,
          label: 'Customer',
          children: [
            { icon: Users, label: 'Pelanggan', path: '/customers', permission: 'master_data.customer.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CS'] },
            { icon: Tag, label: 'Tipe Customer', path: '/customer-types', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Award, label: 'Level', path: '/customer-tiers', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER'] },
            { icon: CreditCard, label: 'Termin', path: '/payment-terms', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Wallet, label: 'Metode Bayar', path: '/payment-methods', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
          ],
        },
        {
          icon: Package,
          label: 'Product',
          children: [
            { icon: Package, label: 'Produk', path: '/products', permission: 'master_data.product.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Tag, label: 'Kategori', path: '/categories', permission: 'master_data.category.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Award, label: 'Merek', path: '/brands', permission: 'master_data.brand.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Palette, label: 'Warna', path: '/colors', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Ruler, label: 'Satuan', path: '/units', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Maximize, label: 'Ukuran', path: '/sizes', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Award, label: 'Grade', path: '/product-grades', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Boxes, label: 'Rak', path: '/racks', permission: 'master_data.warehouse.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA'] },
          ],
        },
        {
          icon: Truck,
          label: 'Logistik',
          children: [
            { icon: Building2, label: 'Supplier', path: '/suppliers', permission: 'master_data.supplier.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
            { icon: Truck, label: 'Ekspedisi', path: '/expeditions', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
          ],
        },
        { icon: Store, label: 'Outlet', path: '/branches', permission: 'master_data.branch.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
        {
          icon: Warehouse,
          label: 'Gudang',
          children: [
            { icon: Warehouse, label: 'Gudang', path: '/warehouses', permission: 'master_data.warehouse.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA'] },
            { icon: ScrollText, label: 'Koreksi Stok', path: '/warehouses/corrections', permission: 'master_data.warehouse.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA'] },
          ],
        },
        {
          icon: Wrench,
          label: 'Servis',
          children: [
            { icon: Wrench, label: 'Layanan', path: '/service-types', permission: 'master_data.service_type.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS'] },
            { icon: ClipboardList, label: 'Kelengkapan', path: '/service-checkpoints', permission: 'service.checkpoint.view', roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS', 'HS', 'SPV'] },
            { icon: Smartphone, label: 'Tipe Perangkat', path: '/device-types', permission: 'service.checkpoint.view', roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS', 'HS', 'SPV'] },
          ],
        },
      ],
    },
    {
      icon: FileText,
      label: 'Purchase',
      permission: 'purchasing.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'],
      children: [
        { icon: FileText, label: 'Purchase Order', path: '/purchasing/po', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
        { icon: Truck, label: 'Goods Receipt', path: '/purchasing/goods-receipt', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
        { icon: RotateCcw, label: 'Retur', path: '/purchasing/returns', permission: 'purchasing.return.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
        { icon: ShieldCheck, label: 'Approval', path: '/purchasing/approval', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
      ],
    },
    {
      icon: ShoppingCart,
      label: 'Sales',
      permission: 'sales.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CS', 'CR', 'HS', 'SPV'],
      children: [
        { icon: ShoppingCart, label: 'POS', path: '/pos', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CS', 'CR', 'HS', 'SPV'] },
        { icon: Receipt, label: 'Riwayat Penjualan', path: '/sales/history', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CS', 'CR', 'HS', 'SPV'] },
        { icon: ArrowRightLeft, label: 'Retur Penjualan', path: '/sales/returns', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'HS', 'SPV'] },
      ],
    },
    {
      icon: Wrench,
      label: 'Service',
      permission: 'service.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS', 'TC', 'HS', 'SPV'],
      children: [
        { icon: Zap, label: 'Smart Repair', path: '/services/smart-repair', roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS'] },
        { icon: Wrench, label: 'Semua Service Order', path: '/service-orders', roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS', 'HS', 'SPV'] },
        { icon: UserCog, label: 'Service Saya', path: '/service-orders/my', roles: ['SUPERADMIN', 'TC', 'HS', 'SPV'] },
        { icon: RotateCcw, label: 'Retur & Komplain', path: '/service-returns', roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS', 'CR', 'HS', 'SPV', 'CMO', 'CSO'] },
      ],
    },
    {
      icon: Boxes,
      label: 'Inventory',
      permission: 'inventory.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'],
      children: [
        { icon: Boxes, label: 'Stok', path: '/inventory/stock', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
        { icon: ClipboardList, label: 'Request', path: '/inventory/requests', permission: 'inventory.request.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
        { icon: ArrowDownToLine, label: 'Stok Masuk', path: '/inventory/stock-in', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
        { icon: ArrowUpFromLine, label: 'Stok Keluar', path: '/inventory/stock-out', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
        { icon: ArrowRightLeft, label: 'Transfer Stok', path: '/inventory/transfer', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
        { icon: RefreshCcw, label: 'Mutasi Stok', path: '/inventory/mutasi', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'SODO'] },
        { icon: ClipboardCheck, label: 'Stock Opname', path: '/inventory/opname', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
        // IGDERP-90: global/detail movement history was URL-only
        { icon: Clock, label: 'Riwayat Pergerakan', path: '/inventory/movements', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS', 'ASA', 'SODO'] },
      ],
    },
    {
      icon: DollarSign,
      label: 'Accounting',
      permission: 'finance.*.view',
      roles: FINANCE_ROLES,
      children: [
        { icon: FileText, label: 'Chart of Accounts', path: '/finance/coa', roles: FINANCE_ROLES },
        { icon: ReceiptText, label: 'Jurnal', path: '/finance/journal', roles: FINANCE_ROLES },
        { icon: ArrowRightLeft, label: 'Transfer Kas/Bank', path: '/finance/cash-transfer', roles: FINANCE_ROLES },
        { icon: CreditCard, label: 'Hutang', path: '/finance/ap', permission: 'finance.ap.view', roles: FINANCE_ROLES },
        { icon: Receipt, label: 'Expense', path: '/finance/expenses', permission: 'finance.expense.view', roles: FINANCE_ROLES },
        { icon: Receipt, label: 'Piutang', path: '/finance/ar', roles: FINANCE_ROLES },
        { icon: Banknote, label: 'Aset', path: '/finance/assets', permission: 'finance.asset.view', roles: FINANCE_ROLES },
        { icon: User, label: 'Prive', path: '/finance/prive', permission: 'finance.prive.view', roles: FINANCE_ROLES },
        { icon: CreditCard, label: 'Petty Cash', path: '/finance/petty-cash', roles: FINANCE_ROLES },
        { icon: BarChart3, label: 'Laporan Keuangan', path: '/finance/reports', roles: FINANCE_ROLES },
      ],
    },
    {
      icon: UserCog,
      label: 'Staff',
      permission: 'hr.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'],
      children: [
        { icon: Users, label: 'Data Karyawan', path: '/hr/employees', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        { icon: Clock, label: 'Presensi', path: '/hr/attendance', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        { icon: ScrollText, label: 'Kontrak', path: '/hr/contracts', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        { icon: Target, label: 'KPI', path: '/hr/kpi', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR', 'HS', 'SPV'] },
        { icon: Banknote, label: 'Payroll', path: '/hr/payroll', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        { icon: CalendarDays, label: 'Libur', path: '/hr/libur', permission: 'hr.libur.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        { icon: ArrowRightLeft, label: 'Shifting', path: '/hr/shifting', permission: 'hr.shift.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        {
          icon: Stamp,
          label: 'Approval',
          children: [
            { icon: CalendarDays, label: 'Cuti', path: '/hr/approval/cuti', permission: 'hr.leave.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: ClipboardList, label: 'Pengajuan libur', path: '/hr/approval/pengajuan-libur', permission: 'hr.libur.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Clock, label: 'Presensi', path: '/hr/approval/presensi', permission: 'hr.attendance.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: ArrowRightLeft, label: 'Tukar shift', path: '/hr/approval/tukar-shift', permission: 'hr.shift.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: AlarmClock, label: 'Lembur', path: '/hr/approval/lembur', permission: 'hr.overtime.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
          ],
        },
        {
          icon: Database,
          label: 'Master Data',
          children: [
            { icon: CalendarDays, label: 'Tipe Cuti', path: '/hr/master-data/cuti', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Gavel, label: 'Tipe Denda', path: '/hr/master-data/denda', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Wallet, label: 'Komponen Payroll', path: '/hr/master-data/komponen-payroll', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Building2, label: 'Departemen', path: '/hr/departments', permission: 'hr.employee.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Building2, label: 'Divisi', path: '/hr/divisions', permission: 'hr.division.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Award, label: 'Grade', path: '/hr/master-data/grade', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Briefcase, label: 'Jabatan', path: '/hr/master-data/jabatan', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: MapPin, label: 'Working Location', path: '/hr/master-data/working-location', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Clock, label: 'Shift kerja', path: '/hr/master-data/shift', permission: 'master_data.*.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
            { icon: Target, label: 'Aspek KPI', path: '/hr/master-data/kpi', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR', 'HS', 'SPV'] },
          ],
        },
      ],
    },
    {
      icon: BarChart3,
      label: 'Report',
      permission: 'finance.report.view',
      roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'],
      children: [
        { icon: Wallet, label: 'Purchase', path: '/reports/purchase', permission: 'finance.report.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
        { icon: Receipt, label: 'Sales', path: '/reports/sales', permission: 'sales.history.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CS'] },
        { icon: Wrench, label: 'Service', path: '/reports/service', permission: 'service.order.view', roles: ['SUPERADMIN', 'OWNER', 'MGR', 'CS'] },
        { icon: Boxes, label: 'Inventory', path: '/reports/inventory', permission: 'inventory.stock.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'SPV', 'HS'] },
        { icon: Users, label: 'Staff', path: '/reports/staff', permission: 'hr.employee.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'CHR'] },
        { icon: Store, label: 'Outlet', path: '/reports/outlet', permission: 'master_data.branch.view', roles: ['SUPERADMIN', 'OWNER', 'CFO', 'MGR'] },
      ],
    },
    {
      icon: Shield,
      label: 'Administrator',
      permission: 'users.*.view',
      roles: ['SUPERADMIN', 'OWNER', 'CHR'],
      children: [
        { icon: Users, label: 'Users', path: '/users', permission: 'users.user.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
        { icon: Shield, label: 'Roles', path: '/roles', permission: 'roles.role.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
        { icon: ClipboardCheck, label: 'Mandatory Rules', path: '/mandatory-rules', permission: 'roles.mandatory.view', roles: ['SUPERADMIN'] },
        { icon: History, label: 'Activity Log', path: '/admin/activity-logs', permission: 'admin.audit_log.view', roles: ['SUPERADMIN'] },
        { icon: Shield, label: 'Approval', path: '/admin/approval', permission: 'roles.role.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
        {
          icon: Settings,
          label: 'General',
          children: [
            { icon: ScanBarcode, label: 'Barcode Setting', path: '/admin/general/barcode', permission: 'users.user.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
          ],
        },
        {
          icon: ArrowRightLeft,
          label: 'Sync',
          children: [
            { icon: ReceiptText, label: 'WhatsApp', path: '/admin/sync/whatsapp', permission: 'users.user.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
            { icon: Store, label: 'Marketplace', path: '/admin/sync/marketplace', permission: 'users.user.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
            { icon: Package, label: 'Website', path: '/admin/sync/website', permission: 'users.user.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
            { icon: Boxes, label: 'Platform', path: '/admin/sync/platform', permission: 'users.user.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
          ],
        },
        { icon: Shield, label: 'Password Requests', path: '/password-requests', permission: 'users.*.view', roles: ['SUPERADMIN', 'OWNER', 'CHR'] },
      ],
    },
  ];

  // Build a set of user's permissions for catalog visibility checks.
  // Wildcards in role defaults (e.g. 'purchasing.*.view') are expanded to the
  // concrete catalog keys they cover (D-PERM model).
  const currentUserData = getUser();
  const userPermSet = expandPermissions(currentUserData?.permissions || []);

  // Map catalog labels to their top-level nodes for quick lookup
  const catalogByLabel = new Map<string, PermissionNode>();
  for (const node of PERMISSION_CATALOG) {
    catalogByLabel.set(node.label, node);
  }

  const hasAccess = (item: MenuItem): boolean => {
    const currentUser = getUser();
    const userRoles = currentUser?.roles || (currentUser?.role?.code ? [currentUser.role.code] : []);

    if (userRoles.includes('SUPERADMIN')) return true;

    // Permission catalog is the SINGLE source of truth for sidebar visibility.
    // Every sidebar item must have a matching entry in PERMISSION_CATALOG.
    const catalogLabel = item.label;
    if (item.label && catalogByLabel.has(catalogLabel)) {
      const catalogNode = catalogByLabel.get(catalogLabel)!;
      return isBranchVisible(catalogNode, userPermSet);
    }

    // Item has no catalog entry — hidden (no legacy fallback)
    return false;
  };

  // Leaf visibility: exact catalog match by label within section, fallback global search
  const isLeafVisible = (item: MenuItem, sectionNode: PermissionNode | null): boolean => {
    const currentUser = getUser();
    const userRoles = currentUser?.roles || (currentUser?.role?.code ? [currentUser.role.code] : []);
    if (userRoles.includes('SUPERADMIN')) return true;

    const catalogLabel = item.label;
    if (sectionNode) {
      const found = findChildInTree(sectionNode, catalogLabel);
      if (found) return isBranchVisible(found, userPermSet);
    }

    // Fallback: search all sections (for cross-section lookup as last resort)
    for (const topNode of PERMISSION_CATALOG) {
      const found = findChildInTree(topNode, catalogLabel);
      if (found) return isBranchVisible(found, userPermSet);
    }

    // Leaf has no catalog entry — hidden (no legacy fallback)
    return false;
  };

  // Recursive menu filtering: subgroups visible when any descendant leaf is visible
  const filterMenuTree = (items: MenuItem[], sectionNode: PermissionNode | null): MenuItem[] => {
    const result: MenuItem[] = [];
    for (const item of items) {
      if (item.children && item.children.length > 0) {
        const children = filterMenuTree(item.children, sectionNode);
        if (children.length > 0) result.push({ ...item, children });
      } else if (isLeafVisible(item, sectionNode)) {
        result.push(item);
      }
    }
    return result;
  };

  // Find a node by label in the catalog tree, return the matched node itself
  function findChildInTree(node: PermissionNode, label: string): PermissionNode | null {
    if (node.label === label) return node;
    if (node.children) {
      for (const c of node.children) {
        const result = findChildInTree(c, label);
        if (result) return result;
      }
    }
    return null;
  }

  const menuItems = allMenuItems
    .filter((item) => hasAccess(item))
    .map((item) => ({
      ...item,
      children: item.children
        ? filterMenuTree(item.children, item.label ? catalogByLabel.get(item.label) ?? null : null)
        : undefined,
    }))
    .filter((item) => !item.children || item.children.length > 0);

  const activeMenuPath = findBestMenuMatch(allMenuItems, location.pathname)?.path ?? null;
  const isActive = (path?: string) => Boolean(path && activeMenuPath === path);

  const isParentActive = (item: MenuItem): boolean => {
    if (item.path && isActive(item.path)) return true;
    if (item.children) return item.children.some((child) => isParentActive(child));
    return false;
  };

  const toggleMenu = (menuKey: string) => {
    setExpandedMenus((prev) => {
      const next: Record<string, boolean> = {};
      const depth = menuKey.split('-').length - 1;
      const targetState = !(prev[menuKey] ?? false);

      // Ancestors of the toggled key stay open; the key itself toggles
      const parts = menuKey.split('-');
      for (let i = 0; i < parts.length; i++) {
        const prefixKey = parts.slice(0, i + 1).join('-');
        next[prefixKey] = prefixKey === menuKey ? targetState : true;
      }

      // Per-level accordion: collapse other branches at same-or-deeper depth
      for (const [key, val] of Object.entries(prev)) {
        const keyDepth = key.split('-').length - 1;
        if (keyDepth >= depth && key !== menuKey && !key.startsWith(menuKey + '-')) {
          next[key] = false;
        } else if (!(key in next)) {
          next[key] = val;
        }
      }
      return next;
    });
  };

  // Recursive sidebar renderer (supports group → subgroup → item, arbitrary depth)
  const renderMenuItems = (items: MenuItem[], parentKey?: string): ReactNode[] =>
    items.map((item) => {
      const menuKey = menuKeyFor(item, parentKey);
      const hasChildren = item.children && item.children.length > 0;

      if (hasChildren) {
        const isExpanded = expandedMenus[menuKey] ?? false;
        const parentActive = isParentActive(item);
        return (
          <MenuGroup
            key={menuKey}
            icon={item.icon}
            label={item.label}
            isExpanded={isExpanded}
            isActive={parentActive}
            onToggle={() => toggleMenu(menuKey)}
          >
            {renderMenuItems(item.children!, menuKey)}
          </MenuGroup>
        );
      }

      // Longest-prefix wins among siblings: /hr/libur and /hr/libur/pengajuan
      // must not light up together, while detail pages (/hr/leave/new) still
      // highlight their section leaf.
      const isLeafActive = item.path
        ? isActive(item.path) &&
          !items.some(
            (sib) =>
              sib !== item &&
              sib.path &&
              sib.path.length > item.path!.length &&
              isActive(sib.path)
          )
        : false;

      return (
        <MenuItem
          key={item.path || item.label}
          icon={item.icon}
          label={item.label}
          path={item.path || '#'}
          isActive={isLeafActive}
          variant={parentKey ? 'child' : 'default'}
        />
      );
    });

  const isLeafActive = (item: MenuItem, siblings: MenuItem[]): boolean =>
    item.path
      ? isActive(item.path) &&
        !siblings.some(
          (sib) =>
            sib !== item &&
            sib.path &&
            sib.path.length > item.path!.length &&
            isActive(sib.path)
        )
      : false;

  // Recursive flyout renderer for collapsed sidebar popovers (supports 3rd-level subgroups)
  const renderFlyoutItems = (items: MenuItem[], parentKey: string): ReactNode[] =>
    items.map((child) => {
      const subKey = menuKeyFor(child, parentKey);
      const Icon = child.icon;
      const hasChildren = child.children && child.children.length > 0;

      if (hasChildren) {
        const isExpanded = expandedMenus[subKey] ?? false;
        return (
          <Collapsible
            key={subKey}
            open={isExpanded}
            onOpenChange={() => toggleMenu(subKey)}
          >
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex items-center justify-between gap-2 w-full px-2.5 py-2 rounded-md text-sm text-foreground/80 hover:bg-muted hover:text-foreground transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{child.label}</span>
                </span>
                {isExpanded ? (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 shrink-0" />
                )}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="ml-3 mt-0.5 pl-2.5 border-l border-border space-y-0.5">
              {renderFlyoutItems(child.children!, subKey)}
            </CollapsibleContent>
          </Collapsible>
        );
      }

      const leafActive = isLeafActive(child, items);
      return (
        <Link
          key={child.path || child.label}
          to={child.path || '#'}
          onClick={() => setOpenFlyoutKey(null)}
          className={cn(
            'flex items-center gap-2 px-2.5 py-2 rounded-md text-sm transition-colors',
            leafActive
              ? 'bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300 font-semibold'
              : 'text-foreground/80 hover:bg-muted hover:text-foreground'
          )}
        >
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{child.label}</span>
        </Link>
      );
    });

  // ======== SIDEBAR CONTENT ========
  const renderSidebarContent = () => (
    <>
      {/* Logo */}
      {sidebarOpen ? (
        <div className="flex items-center h-16 px-6 border-b shrink-0">
          <div className="flex items-center gap-3">
            <img src="/logo/igd-group.png" alt="IGD Group Logo" className="h-10 w-auto object-contain flex-shrink-0" />
            <p className="text-lg font-extrabold tracking-wide text-foreground">ORBIT</p>
            <p className="text-xs text-muted-foreground font-medium">v1.0</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-center h-16 px-2 border-b shrink-0">
          <img src="/logo/igd-group.png" alt="IGD Group Logo" className="h-8 w-auto object-contain" />
        </div>
      )}

      {sidebarOpen ? (
        /* Navigation Menu — expanded */
        <ScrollArea className="flex-1 px-4 py-6">
          <nav className="space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const menuKey = menuKeyFor(item);
              const hasChildren = item.children && item.children.length > 0;
              const isExpanded = expandedMenus[menuKey] ?? false;
              const parentActive = isParentActive(item);
              const itemActive = item.path ? isActive(item.path) : false;

              if (hasChildren) {
                return (
                  <MenuGroup
                    key={menuKey}
                    icon={Icon}
                    label={item.label}
                    isExpanded={isExpanded}
                    isActive={parentActive}
                    onToggle={() => toggleMenu(menuKey)}
                  >
                    {renderMenuItems(item.children!, menuKey)}
                  </MenuGroup>
                );
              }

              return (
                <MenuItem
                  key={item.path || item.label}
                  icon={Icon}
                  label={item.label}
                  path={item.path || '#'}
                  isActive={itemActive}
                />
              );
            })}
          </nav>
        </ScrollArea>
      ) : (
        /* Navigation Menu — collapsed icon rail with flyouts */
        <TooltipProvider delayDuration={200}>
          <ScrollArea className="flex-1 px-1.5 py-4">
            <nav className="flex flex-col items-center space-y-1.5">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const menuKey = menuKeyFor(item);
                const hasChildren = item.children && item.children.length > 0;
                const itemActive = item.path ? isActive(item.path) : false;

                if (!hasChildren) {
                  return (
                    <Tooltip key={menuKey}>
                      <TooltipTrigger asChild>
                        <Link
                          to={item.path || '#'}
                          className={cn(
                            'h-10 w-10 flex items-center justify-center rounded-lg transition-colors',
                            itemActive
                              ? 'bg-gradient-to-r from-primary-600 to-primary-500 text-white shadow-md'
                              : 'text-foreground hover:bg-muted'
                          )}
                        >
                          <Icon className="w-5 h-5" />
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  );
                }

                const flyoutOpen = openFlyoutKey === menuKey;
                const parentActive = isParentActive(item);
                return (
                  <Popover
                    key={menuKey}
                    open={flyoutOpen}
                    onOpenChange={(open) => setOpenFlyoutKey(open ? menuKey : null)}
                  >
                    <Tooltip open={flyoutOpen ? false : undefined}>
                      <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label={item.label}
                            className={cn(
                              'h-10 w-10 flex items-center justify-center rounded-lg transition-colors',
                              parentActive
                                ? 'bg-gradient-to-r from-primary-600 to-primary-500 text-white shadow-md'
                                : flyoutOpen
                                  ? 'bg-muted text-foreground'
                                  : 'text-foreground hover:bg-muted'
                            )}
                          >
                            <Icon className="w-5 h-5" />
                          </button>
                        </PopoverTrigger>
                      </TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                    <PopoverContent
                      side="right"
                      align="start"
                      sideOffset={8}
                      className="w-60 p-2 max-h-[75vh] overflow-y-auto"
                    >
                      <div className="px-2.5 py-1.5 mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border">
                        {item.label}
                      </div>
                      {renderFlyoutItems(item.children!, menuKey)}
                    </PopoverContent>
                  </Popover>
                );
              })}
            </nav>
          </ScrollArea>
        </TooltipProvider>
      )}
    </>
  );

  const collapsedWidth = isMobile ? SIDEBAR_COLLAPSED_MOBILE : SIDEBAR_COLLAPSED_DESKTOP;
  const mainOffset = !isMobile && sidebarOpen ? SIDEBAR_WIDTH : collapsedWidth;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 w-full overflow-x-hidden">
      {/* Unified fixed sidebar (icon rail when collapsed, full panel when expanded) */}
      <aside
        className="fixed top-0 left-0 z-40 h-screen bg-white dark:bg-gray-900 border-r border-border shadow-xl transition-all duration-300 ease-in-out"
        style={{ width: `${sidebarOpen ? SIDEBAR_WIDTH : collapsedWidth}px` }}
      >
        <div className="flex flex-col h-full overflow-hidden">
          {renderSidebarContent()}
        </div>
      </aside>

      {/* Main Content */}
      <div
        className="transition-all duration-300 ease-in-out"
        style={{
          marginLeft: `${mainOffset}px`,
          width: `calc(100% - ${mainOffset}px)`,
        }}
      >
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-border shadow-sm">
          <div className="flex items-center justify-between h-16 px-4">
            {/* Left: Toggle */}
            <div className="flex items-center gap-4 flex-1 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="inline-flex flex-shrink-0"
                aria-label="Toggle sidebar"
              >
                {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </Button>
            </div>

            {/* Right: Notifications & User */}
            <div className="flex items-center gap-3 flex-shrink-0">
              {/* Notifications */}
              <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
                <Bell className="w-5 h-5" />
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-primary-600 rounded-full" />
              </Button>

              <NavbarUserMenu />
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="min-h-[calc(100vh-4rem)] p-3 bg-gray-50 dark:bg-gray-950 w-full overflow-x-hidden">
          {children}
        </main>
      </div>

      {/* Mobile backdrop — collapses the expanded sidebar on click */}
      {sidebarOpen && isMobile && (
        <div
          className="fixed inset-0 z-30 bg-black/50 transition-opacity duration-300"
          onClick={() => setSidebarOpen(false)}
        />
      )}
    </div>
  );
}
