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
  ScrollText,
  Gavel,
  Briefcase,
  Database,
  Stamp,
  AlarmClock,
  History,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { MenuItem, MenuGroup, NavbarUserMenu } from '@/components/shared';
import NotificationBell from '@/components/shared/NotificationBell';
import { expandPermissions } from '@/utils/permission-visibility';
import { useHydrateBranchStore } from '@/components/branch/BranchFilter';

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

interface MenuItem {
  icon: any;
  label: string;
  path?: string;
  permissionKeys?: string[];
  children?: MenuItem[];
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({});
  const [openFlyoutKey, setOpenFlyoutKey] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(() => getUser());
  const location = useLocation();

  useHydrateBranchStore();

  // Re-sync sidebar + branch store immediately after a token refresh merges
  // updated permissions / roles / branchIds into localStorage.
  useEffect(() => {
    const syncUser = () => setCurrentUser(getUser());
    window.addEventListener('auth:user-updated', syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('auth:user-updated', syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, []);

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

  // Menu structure with submenus — restructured 2026-08-22 per client reference:
  // Master Data (Customer/Product/Logistik/Outlet/Gudang), Purchase, Sales,
  // Service, Inventory, Accounting, Staff, Report, Administrator.
  const allMenuItems: MenuItem[] = [
    {
      icon: LayoutDashboard,
      label: 'Dashboard',
      path: '/admin',
      permissionKeys: [
        'dashboard.view',
        'dashboard.sales.view',
        'dashboard.inventory.view',
        'dashboard.service.view',
      ],
    },
    {
      icon: Package,
      label: 'Master Data',
      children: [
        {
          icon: Users,
          label: 'Customer',
          children: [
            { icon: Users, label: 'Pelanggan', path: '/customers', permissionKeys: ['master_data.customer.view', 'master_data.customer.create', 'master_data.customer.edit', 'master_data.customer.delete'] },
            { icon: Tag, label: 'Tipe Customer', path: '/customer-types', permissionKeys: ['master_data.customer_type.view'] },
            { icon: Award, label: 'Level', path: '/customer-tiers', permissionKeys: ['master_data.customer_tier.view'] },
            { icon: CreditCard, label: 'Termin', path: '/payment-terms', permissionKeys: ['master_data.payment_term.view'] },
            { icon: Wallet, label: 'Metode Bayar', path: '/payment-methods', permissionKeys: ['master_data.payment_method.view'] },
          ],
        },
        {
          icon: Package,
          label: 'Product',
          children: [
            { icon: Package, label: 'Produk', path: '/products', permissionKeys: ['master_data.product.view', 'master_data.product.create', 'master_data.product.edit', 'master_data.product.delete'] },
            { icon: Tag, label: 'Kategori', path: '/categories', permissionKeys: ['master_data.category.view', 'master_data.category.create', 'master_data.category.edit', 'master_data.category.delete'] },
            { icon: Award, label: 'Merek', path: '/brands', permissionKeys: ['master_data.brand.view', 'master_data.brand.create', 'master_data.brand.edit', 'master_data.brand.delete'] },
            { icon: Palette, label: 'Warna', path: '/colors', permissionKeys: ['master_data.color.view'] },
            { icon: Ruler, label: 'Satuan', path: '/units', permissionKeys: ['master_data.unit.view'] },
            { icon: Maximize, label: 'Ukuran', path: '/sizes', permissionKeys: ['master_data.size.view'] },
            { icon: Award, label: 'Grade', path: '/product-grades', permissionKeys: ['master_data.product_grade.view'] },
            { icon: Boxes, label: 'Rak', path: '/racks', permissionKeys: ['master_data.rack.view'] },
          ],
        },
        {
          icon: Truck,
          label: 'Logistik',
          children: [
            { icon: Building2, label: 'Supplier', path: '/suppliers', permissionKeys: ['master_data.supplier.view', 'master_data.supplier.create', 'master_data.supplier.edit', 'master_data.supplier.delete'] },
            { icon: Truck, label: 'Ekspedisi', path: '/expeditions', permissionKeys: ['master_data.expedition.view'] },
          ],
        },
        { icon: Store, label: 'Outlet', path: '/branches', permissionKeys: ['master_data.branch.view'] },
        {
          icon: Warehouse,
          label: 'Gudang',
          children: [
            { icon: Warehouse, label: 'Gudang', path: '/warehouses', permissionKeys: ['master_data.warehouse.view'] },
            { icon: ScrollText, label: 'Koreksi Stok', path: '/warehouses/corrections', permissionKeys: ['master_data.stock_correction.view'] },
          ],
        },
        {
          icon: Wrench,
          label: 'Servis',
          children: [
            { icon: Wrench, label: 'Layanan', path: '/service-types', permissionKeys: ['master_data.service_type.view', 'master_data.service_type.create', 'master_data.service_type.edit', 'master_data.service_type.delete'] },
            { icon: ClipboardList, label: 'Kelengkapan', path: '/service-checkpoints', permissionKeys: ['master_data.service_checkpoint.view'] },
            { icon: Smartphone, label: 'Tipe Perangkat', path: '/device-types', permissionKeys: ['master_data.device_type.view'] },
          ],
        },
      ],
    },
    {
      icon: FileText,
      label: 'Purchase',
      children: [
        { icon: FileText, label: 'Purchase Order', path: '/purchasing/po', permissionKeys: ['purchasing.po.view', 'purchasing.po.create', 'purchasing.po.approve', 'purchasing.edit_after_approval'] },
        { icon: Truck, label: 'Goods Receipt', path: '/purchasing/goods-receipt', permissionKeys: ['purchasing.goods_receipt.view', 'purchasing.po.receive'] },
        { icon: RotateCcw, label: 'Retur', path: '/purchasing/returns', permissionKeys: ['purchasing.return.view'] },
        { icon: ShieldCheck, label: 'Approval', path: '/purchasing/approval', permissionKeys: ['purchasing.approval.view'] },
      ],
    },
    {
      icon: ShoppingCart,
      label: 'Sales',
      children: [
        { icon: Receipt, label: 'Riwayat Penjualan', path: '/sales/history', permissionKeys: ['sales.history.view'] },
        { icon: ArrowRightLeft, label: 'Retur Penjualan', path: '/sales/returns', permissionKeys: ['sales.retur.view', 'sales.retur.create'] },
      ],
    },
    {
      icon: Wrench,
      label: 'Service',
      children: [
        { icon: Wrench, label: 'Semua Service Order', path: '/service-orders', permissionKeys: ['service.order.view', 'action.service.create', 'action.service.edit', 'action.service.delete', 'action.service.assign'] },
        { icon: RotateCcw, label: 'Retur & Komplain', path: '/service-returns', permissionKeys: ['service.return.view', 'service.return.create', 'service.return.edit', 'service.return.approve'] },
      ],
    },
    {
      icon: Boxes,
      label: 'Inventory',
      children: [
        { icon: Boxes, label: 'Stok', path: '/inventory/stock', permissionKeys: ['inventory.stock.view', 'inventory.stock.adjust'] },
        { icon: ClipboardList, label: 'Request', path: '/inventory/requests', permissionKeys: ['inventory.request.view', 'inventory.request.approve'] },
        { icon: ArrowDownToLine, label: 'Stok Masuk', path: '/inventory/stock-in', permissionKeys: ['inventory.stock_in.view', 'inventory.stock_in.create'] },
        { icon: ArrowUpFromLine, label: 'Stok Keluar', path: '/inventory/stock-out', permissionKeys: ['inventory.stock_out.view', 'inventory.stock_out.create'] },
        { icon: ArrowRightLeft, label: 'Transfer Stok', path: '/inventory/transfer', permissionKeys: ['inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve'] },
        { icon: RefreshCcw, label: 'Mutasi Stok', path: '/inventory/mutasi', permissionKeys: ['inventory.mutasi.view', 'inventory.mutasi.create'] },
        { icon: ClipboardCheck, label: 'Stock Opname', path: '/inventory/opname', permissionKeys: ['inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve'] },
        // IGDERP-90: global/detail movement history was URL-only
        { icon: Clock, label: 'Riwayat Pergerakan', path: '/inventory/movements', permissionKeys: ['inventory.history.view'] },
      ],
    },
    {
      icon: DollarSign,
      label: 'Accounting',
      children: [
        { icon: FileText, label: 'Chart of Accounts', path: '/finance/coa', permissionKeys: ['finance.coa.view', 'finance.coa.create', 'finance.coa.edit'] },
        { icon: ReceiptText, label: 'Jurnal', path: '/finance/journal', permissionKeys: ['finance.journal.view', 'finance.journal.create'] },
        { icon: ArrowRightLeft, label: 'Transfer Kas/Bank', path: '/finance/cash-transfer', permissionKeys: ['finance.cash_transfer.view', 'finance.cash_transfer.create'] },
        { icon: CreditCard, label: 'Hutang', path: '/finance/ap', permissionKeys: ['finance.ap.view'] },
        { icon: Receipt, label: 'Expense', path: '/finance/expenses', permissionKeys: ['finance.expense.view', 'finance.expense.create', 'finance.expense.approve', 'finance.expense.pay', 'finance.expense.delete'] },
        { icon: Receipt, label: 'Piutang', path: '/finance/ar', permissionKeys: ['finance.ar.view', 'finance.ar.create'] },
        { icon: Banknote, label: 'Aset', path: '/finance/assets', permissionKeys: ['finance.asset.view'] },
        { icon: User, label: 'Prive', path: '/finance/prive', permissionKeys: ['finance.prive.view'] },
        { icon: CreditCard, label: 'Petty Cash', path: '/finance/petty-cash', permissionKeys: ['finance.petty_cash.view', 'finance.petty_cash.create'] },
        { icon: BarChart3, label: 'Laporan Keuangan', path: '/finance/reports', permissionKeys: ['finance.report.view'] },
      ],
    },
    {
      icon: UserCog,
      label: 'Staff',
      children: [
        { icon: Users, label: 'Data Karyawan', path: '/hr/employees', permissionKeys: ['hr.employee.view', 'hr.employee.create', 'hr.employee.edit', 'hr.employee.deactivate'] },
        { icon: Clock, label: 'Presensi', path: '/hr/attendance', permissionKeys: ['hr.attendance.view'] },
        { icon: ScrollText, label: 'Kontrak', path: '/hr/contracts', permissionKeys: ['hr.contract.view'] },
        { icon: Target, label: 'KPI', path: '/hr/kpi', permissionKeys: ['hr.kpi.view', 'hr.kpi.create', 'hr.kpi.score', 'hr.kpi.lock'] },
        { icon: Banknote, label: 'Payroll', path: '/hr/payroll', permissionKeys: ['hr.payroll.view'] },
        { icon: CalendarDays, label: 'Libur', path: '/hr/libur', permissionKeys: ['hr.libur.view'] },
        { icon: ArrowRightLeft, label: 'Shifting', path: '/hr/shifting', permissionKeys: ['hr.shift.view'] },
        {
          icon: Stamp,
          label: 'Approval',
          children: [
            { icon: CalendarDays, label: 'Cuti', path: '/hr/approval/cuti', permissionKeys: ['hr.leave.view', 'hr.leave.approve'] },
            { icon: ClipboardList, label: 'Pengajuan libur', path: '/hr/approval/pengajuan-libur', permissionKeys: ['hr.libur.approve'] },
            { icon: Clock, label: 'Presensi', path: '/hr/approval/presensi', permissionKeys: ['hr.attendance.approve'] },
            { icon: ArrowRightLeft, label: 'Tukar shift', path: '/hr/approval/tukar-shift', permissionKeys: ['hr.shift_swap.approve'] },
            { icon: AlarmClock, label: 'Lembur', path: '/hr/approval/lembur', permissionKeys: ['hr.overtime.view', 'hr.overtime.approve'] },
          ],
        },
        {
          icon: Database,
          label: 'Master Data',
          children: [
            { icon: CalendarDays, label: 'Tipe Cuti', path: '/hr/master-data/cuti', permissionKeys: ['hr.leave_type.view'] },
            { icon: Gavel, label: 'Tipe Denda', path: '/hr/master-data/denda', permissionKeys: ['hr.penalty_type.view'] },
            { icon: Wallet, label: 'Komponen Payroll', path: '/hr/master-data/komponen-payroll', permissionKeys: ['hr.payroll_component.view'] },
            { icon: Building2, label: 'Departemen', path: '/hr/departments', permissionKeys: ['hr.department.view'] },
            { icon: Building2, label: 'Divisi', path: '/hr/divisions', permissionKeys: ['hr.division.view'] },
            { icon: Award, label: 'Grade', path: '/hr/master-data/grade', permissionKeys: ['hr.grade.view'] },
            { icon: Briefcase, label: 'Jabatan', path: '/hr/master-data/jabatan', permissionKeys: ['hr.position.view'] },
            { icon: Clock, label: 'Shift kerja', path: '/hr/master-data/shift', permissionKeys: ['hr.shift_master.view'] },
            { icon: Target, label: 'Aspek KPI', path: '/hr/master-data/kpi', permissionKeys: ['hr.kpi_aspect.view'] },
          ],
        },
      ],
    },
    {
      icon: BarChart3,
      label: 'Report',
      children: [
        { icon: Wallet, label: 'Purchase', path: '/reports/purchase', permissionKeys: ['report.purchase.view'] },
        { icon: Receipt, label: 'Sales', path: '/reports/sales', permissionKeys: ['report.sales.view'] },
        { icon: Wrench, label: 'Service', path: '/reports/service', permissionKeys: ['report.service.view'] },
        { icon: Boxes, label: 'Inventory', path: '/reports/inventory', permissionKeys: ['report.inventory.view'] },
        { icon: Users, label: 'Staff', path: '/reports/staff', permissionKeys: ['report.staff.view'] },
        { icon: Store, label: 'Outlet', path: '/reports/outlet', permissionKeys: ['report.outlet.view'] },
      ],
    },
    {
      icon: Shield,
      label: 'Administrator',
      children: [
        { icon: Users, label: 'Users', path: '/users', permissionKeys: ['users.user.view', 'users.user.create', 'users.user.edit', 'users.user.deactivate'] },
        { icon: Shield, label: 'Roles', path: '/roles', permissionKeys: ['roles.role.view', 'roles.role.create', 'roles.role.edit', 'roles.role.delete'] },
        { icon: ClipboardCheck, label: 'Mandatory Rules', path: '/mandatory-rules', permissionKeys: ['roles.mandatory.view'] },
        { icon: History, label: 'Activity Log', path: '/admin/activity-logs', permissionKeys: ['admin.audit_log.view'] },
        { icon: Shield, label: 'Approval', path: '/admin/approval', permissionKeys: ['admin.approval.view'] },
        {
          icon: Settings,
          label: 'General',
          children: [
            { icon: ScanBarcode, label: 'Barcode Setting', path: '/admin/general/barcode', permissionKeys: ['admin.general.barcode.view'] },
            { icon: Bell, label: 'Notification Settings', path: '/admin/general/notifications', permissionKeys: ['admin.general.notifications.view'] },
            { icon: Settings, label: 'Umum', path: '/admin/general', permissionKeys: ['admin.general.view'] },
          ],
        },
        {
          icon: ArrowRightLeft,
          label: 'Sync',
          children: [
            { icon: ReceiptText, label: 'WhatsApp', path: '/admin/sync/whatsapp', permissionKeys: ['admin.sync.whatsapp.view'] },
            { icon: Store, label: 'Marketplace', path: '/admin/sync/marketplace', permissionKeys: ['admin.sync.marketplace.view'] },
            { icon: Package, label: 'Website', path: '/admin/sync/website', permissionKeys: ['admin.sync.website.view'] },
            { icon: Boxes, label: 'Platform', path: '/admin/sync/platform', permissionKeys: ['admin.sync.platform.view'] },
          ],
        },
        { icon: Shield, label: 'Password Requests', path: '/password-requests', permissionKeys: ['users.password.approve'] },
      ],
    },
  ];

  const userRoles: string[] =
    currentUser?.roles || (currentUser?.role?.code ? [currentUser.role.code] : []);
  const isSuperAdmin = userRoles.includes('SUPERADMIN');
  const userPermSet = expandPermissions(currentUser?.permissions || []);

  // Leaf visibility: explicit permissionKeys (expanded wildcards) — fail closed
  // when a leaf has no keys. No label lookups / no cross-section fallback.
  const isLeafVisible = (item: MenuItem): boolean => {
    if (isSuperAdmin) return true;
    const keys = item.permissionKeys || [];
    if (keys.length === 0) return false;
    return keys.some((k) => userPermSet.has(k));
  };

  // Recursive menu filtering: branches visible iff at least one descendant leaf is visible
  const filterMenuTree = (items: MenuItem[]): MenuItem[] => {
    const result: MenuItem[] = [];
    for (const item of items) {
      if (item.children && item.children.length > 0) {
        const children = filterMenuTree(item.children);
        if (children.length > 0) result.push({ ...item, children });
      } else if (isLeafVisible(item)) {
        result.push(item);
      }
    }
    return result;
  };

  const menuItems = filterMenuTree(allMenuItems);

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

  // SIDEBAR CONTENT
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
              <NotificationBell />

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
