import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DollarSign,
  ShoppingCart,
  Wrench,
  Package,
} from 'lucide-react';
import { LineChart, Line, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { KPICard } from '../../components/dashboard/KPICard';
import { ChartCard } from '../../components/dashboard/ChartCard';
import { DateRangePicker } from '../../components/dashboard/DateRangePicker';
import { RefreshButton } from '../../components/dashboard/RefreshButton';
import { TableEmptyState } from '../../components/dashboard/EmptyState';
import { CustomGraphBuilder } from '../../components/dashboard/CustomGraphBuilder';
import { dashboardService } from '../../services/dashboard.service';
import { formatCurrency, formatNumber } from '../../utils/format';
import { io } from 'socket.io-client';
import { useBranchFilter, BranchFilterSelect } from '@/components/branch/BranchFilter';
import {
  Users,
  Package2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL?.replace('/api/v1', '') || 'http://localhost:3000';

export function ExecutiveDashboard() {
  const { t } = useTranslation();
  const { branchId, setBranchId } = useBranchFilter();
  const [dateRange, setDateRange] = useState<{ startDate: Date; endDate: Date }>({
    startDate: new Date(),
    endDate: new Date(),
  });
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const queryClient = useQueryClient();
  
  // Check if user has access (tier 1-3 only: SUPERADMIN, OWNER, CFO, MGR, CSO, CMO, CHR, SPV, HS)
  // Tier 4 (staff level) should not access executive dashboard
  const getUser = () => {
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) return JSON.parse(userStr);
    } catch {
      // Ignore
    }
    return null;
  };
  
  const user = getUser();
  const userRoles = user?.roles || (user?.role?.code ? [user.role.code] : []);
  
  // Executive roles (Tier 0-3): SUPERADMIN, OWNER, CFO, MGR, CSO, CMO, CHR, SPV, HS
  // Staff roles (Tier 4): CS, CR, TC, AR, ASA, SODO, SMO, AS, etc.
  const executiveRoles = ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'CHR', 'SPV', 'HS'];
  const hasExecutiveAccess = userRoles.some((role: string) => executiveRoles.includes(role));
  
  // Redirect tier 4 users (they should see different dashboard or service orders)
  useEffect(() => {
    if (user && !hasExecutiveAccess) {
      // Tier 4 users should be redirected to their default route
      const defaultRoute = userRoles.includes('TC') ? '/service-orders/my' :
                          (userRoles.includes('HS') || userRoles.includes('SPV')) ? '/service-orders' :
                          '/service-orders';
      window.location.href = defaultRoute;
    }
  }, [user, hasExecutiveAccess, userRoles]);
  
  if (user && !hasExecutiveAccess) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <p className="text-gray-600 dark:text-gray-400">Akses ditolak. Dashboard eksekutif hanya untuk tier 1-3.</p>
        </div>
      </div>
    );
  }
  
  // WebSocket connection for real-time updates (with error handling)
  useEffect(() => {
    let newSocket: ReturnType<typeof io> | null = null;
    
    try {
      newSocket = io(API_URL, {
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionAttempts: 5,
        timeout: 5000,
      });

      newSocket.on('connect', () => {
        console.log('Socket connected');
      });

      newSocket.on('connect_error', (error) => {
        // Silently handle connection errors - backend might not be running
        console.warn('Socket connection error (backend may not be running):', error.message);
      });

      newSocket.on('dashboard:updated', () => {
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        setLastUpdated(new Date());
      });

      newSocket.on('transaction:created', () => {
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'kpis'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'recent-transactions'] });
        setLastUpdated(new Date());
      });

      newSocket.on('service:completed', () => {
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'kpis'] });
        setLastUpdated(new Date());
      });
    } catch (error) {
      // Silently handle initialization errors
      console.warn('Socket initialization error:', error);
    }

    return () => {
      if (newSocket) {
        newSocket.disconnect();
      }
    };
  }, [queryClient]);

  // Fetch KPIs
  const { data: kpis, isLoading: kpisLoading } = useQuery({
    queryKey: ['dashboard', 'kpis', dateRange, branchId],
    queryFn: () =>
      dashboardService.getKPIs({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Fetch revenue trend
  const { data: revenueTrend } = useQuery({
    queryKey: ['dashboard', 'revenue-trend', branchId],
    queryFn: () => dashboardService.getRevenueTrend(30, branchId || undefined),
  });

  // Fetch sales by category
  const { data: salesByCategory } = useQuery({
    queryKey: ['dashboard', 'sales-by-category', dateRange, branchId],
    queryFn: () =>
      dashboardService.getSalesByCategory({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Fetch top products
  const { data: topProducts } = useQuery({
    queryKey: ['dashboard', 'top-products', branchId],
    queryFn: () => dashboardService.getTopProducts(30, 10, branchId || undefined),
  });

  // Fetch branch performance
  const { data: branchPerformance } = useQuery({
    queryKey: ['dashboard', 'branch-performance', dateRange, branchId],
    queryFn: () =>
      dashboardService.getBranchPerformance({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Fetch recent transactions
  const { data: recentTransactions } = useQuery({
    queryKey: ['dashboard', 'recent-transactions', branchId],
    queryFn: () => dashboardService.getRecentTransactions(10, branchId || undefined),
  });

  // Fetch pending approvals
  const { data: pendingApprovals } = useQuery({
    queryKey: ['dashboard', 'pending-approvals'],
    queryFn: () => dashboardService.getPendingApprovals(),
  });

  // Fetch additional metrics
  const { data: serviceKPIs } = useQuery({
    queryKey: ['dashboard', 'service-kpis', branchId],
    queryFn: () => dashboardService.getServiceKPIs(),
  });

  const { data: inventoryKPIs } = useQuery({
    queryKey: ['dashboard', 'inventory-kpis', branchId],
    queryFn: () => dashboardService.getInventoryKPIs(),
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    setLastUpdated(new Date());
  };

  // Calculate revenue change
  const revenueChange =
    kpis && kpis.yesterdayRevenue > 0
      ? ((kpis.todayRevenue - kpis.yesterdayRevenue) / kpis.yesterdayRevenue) * 100
      : 0;

  // Calculate transaction change
  const transactionChange =
    kpis && kpis.yesterdayTransactions > 0
      ? ((kpis.totalTransactions - kpis.yesterdayTransactions) / kpis.yesterdayTransactions) * 100
      : 0;

  // Generate sparkline data (last 7 days)
  const sparklineData = revenueTrend
    ?.slice(-7)
    .map((item) => ({ date: item.date, value: item.total })) || [];

  const COLORS = ['#dc2626', '#fca5a5', '#fee2e2', '#fef2f2', '#f3f4f6'];

  return (
    <div className="w-full min-w-0 space-y-3 sm:space-y-4">
      {/* Header — stacks on mobile, row on sm+ */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl sm:text-3xl font-bold text-indonesia-red-700 dark:text-indonesia-red-300 truncate">
          {t('dashboard.executive.title')}
        </h1>
        <div className="flex flex-wrap items-center gap-2 sm:gap-4 min-w-0">
          <BranchFilterSelect value={branchId} onChange={setBranchId} allowAll />
          <DateRangePicker onRangeChange={setDateRange} />
          <RefreshButton
            onRefresh={handleRefresh}
            autoRefreshInterval={60}
            lastUpdated={lastUpdated}
          />
        </div>
      </div>

      {/* KPI Cards - Row 1 */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <KPICard
          title={t('dashboard.executive.todayRevenue')}
          value={formatCurrency(kpis?.todayRevenue || 0)}
          change={
            revenueChange !== 0
              ? `${revenueChange > 0 ? '↑' : '↓'} ${Math.abs(revenueChange).toFixed(1)}%`
              : undefined
          }
          changeType={revenueChange > 0 ? 'positive' : revenueChange < 0 ? 'negative' : 'neutral'}
          sparklineData={sparklineData}
          icon={DollarSign}
          gradient="from-indonesia-red-500 to-indonesia-red-600"
          textColor="text-white"
          isLoading={kpisLoading}
        />
        <KPICard
          title={t('dashboard.executive.totalTransactions')}
          value={formatNumber(kpis?.totalTransactions || 0)}
          change={
            transactionChange !== 0
              ? `${transactionChange > 0 ? '↑' : '↓'} ${Math.abs(transactionChange).toFixed(1)}%`
              : undefined
          }
          changeType={
            transactionChange > 0 ? 'positive' : transactionChange < 0 ? 'negative' : 'neutral'
          }
          icon={ShoppingCart}
          gradient="from-white dark:from-gray-900 to-gray-100 dark:to-gray-800"
          textColor="text-indonesia-red-600 dark:text-indonesia-red-400"
          border="border-l-4 border-indonesia-red-600"
          isLoading={kpisLoading}
        />
        <KPICard
          title={t('dashboard.executive.activeServices')}
          value={`${kpis?.pendingServices || 0} / ${kpis?.activeServices || 0}`}
          change={
            kpis && kpis.activeServices > 0
              ? `${((kpis.pendingServices / kpis.activeServices) * 100).toFixed(0)}% pending`
              : undefined
          }
          changeType={kpis && kpis.overdueServices > 0 ? 'negative' : 'neutral'}
          icon={Wrench}
          gradient="from-indonesia-red-500 to-indonesia-red-600"
          textColor="text-white"
          isLoading={kpisLoading}
        />
        <KPICard
          title={t('dashboard.executive.stockAlerts')}
          value={`${kpis?.lowStockItems || 0} low / ${kpis?.outOfStockItems || 0} out`}
          change={
            kpis && (kpis.lowStockItems > 0 || kpis.outOfStockItems > 0)
              ? `${kpis.lowStockItems + kpis.outOfStockItems} items need attention`
              : undefined
          }
          changeType={
            kpis && (kpis.lowStockItems > 0 || kpis.outOfStockItems > 0) ? 'negative' : 'neutral'
          }
          icon={Package}
          gradient="from-white dark:from-gray-900 to-gray-100 dark:to-gray-800"
          textColor="text-indonesia-red-600 dark:text-indonesia-red-400"
          border="border-l-4 border-indonesia-red-600"
          isLoading={kpisLoading}
        />
      </div>

      {/* KPI Cards - Row 2 */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <KPICard
          title="Total Customers"
          value={formatNumber(kpis?.totalCustomers || 0)}
          icon={Users}
          gradient="from-blue-500 to-blue-600"
          textColor="text-white"
          isLoading={kpisLoading}
        />
        <KPICard
          title="Service Completion Rate"
          value={
            serviceKPIs
              ? `${((serviceKPIs.completedToday / (serviceKPIs.activeServices || 1)) * 100).toFixed(1)}%`
              : '0%'
          }
          icon={CheckCircle2}
          gradient="from-green-500 to-green-600"
          textColor="text-white"
          isLoading={!serviceKPIs}
        />
        <KPICard
          title="Total Products"
          value={formatNumber(inventoryKPIs?.totalSKUs || 0)}
          icon={Package2}
          gradient="from-purple-500 to-purple-600"
          textColor="text-white"
          isLoading={!inventoryKPIs}
        />
        <KPICard
          title="Overdue Services"
          value={formatNumber(kpis?.overdueServices || 0)}
          change={
            kpis && kpis.overdueServices > 0
              ? `${kpis.overdueServices} need attention`
              : undefined
          }
          changeType={kpis && kpis.overdueServices > 0 ? 'negative' : 'neutral'}
          icon={AlertCircle}
          gradient="from-orange-500 to-orange-600"
          textColor="text-white"
          isLoading={kpisLoading}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title={t('dashboard.executive.revenueTrend')}
          isLoading={!revenueTrend}
          isEmpty={!revenueTrend || revenueTrend.length === 0}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueTrend} margin={{ left: -12, right: 8, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={24} />
                <YAxis tick={{ fontSize: 11 }} width={48} tickFormatter={(v: number) => (v >= 1000000 ? `${v / 1000000}jt` : v >= 1000 ? `${v / 1000}rb` : `${v}`)} />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="sales"
                  stroke="#dc2626"
                  strokeWidth={2}
                  name="Penjualan"
                />
                <Line
                  type="monotone"
                  dataKey="service"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  name="Servis"
                />
                <Line
                  type="monotone"
                  dataKey="total"
                  stroke="#10b981"
                  strokeWidth={2}
                  name="Total"
                />
              </LineChart>
            </ResponsiveContainer>
          }
        />
        <ChartCard
          title={t('dashboard.executive.salesByCategory')}
          isLoading={!salesByCategory}
          isEmpty={!salesByCategory || salesByCategory.length === 0}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={salesByCategory}
                  dataKey="amount"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  outerRadius="80%"
                  labelLine={false}
                >
                  {salesByCategory?.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          }
        />
      </div>

      {/* Tables Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4 sm:p-4 min-w-0">
          <h3 className="text-base sm:text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4 truncate">
            {t('dashboard.executive.topProducts')}
          </h3>
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 px-4">Rank</th>
                  <th className="text-left py-2 px-4">Produk</th>
                  <th className="text-right py-2 px-4">Qty</th>
                  <th className="text-right py-2 px-4">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {!topProducts || topProducts.length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      <TableEmptyState message="Tidak ada data produk" />
                    </td>
                  </tr>
                ) : (
                  topProducts.map((product) => (
                    <tr key={product.rank} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                      <td className="py-2 px-4">{product.rank}</td>
                      <td className="py-2 px-4">{product.productName}</td>
                      <td className="text-right py-2 px-4">{formatNumber(product.quantitySold)}</td>
                      <td className="text-right py-2 px-4">{formatCurrency(product.revenue)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <ChartCard
          title={t('dashboard.executive.branchPerformance')}
          isLoading={!branchPerformance}
          isEmpty={!branchPerformance || branchPerformance.length === 0}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={branchPerformance} margin={{ left: -8, right: 8, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="branchName" tick={{ fontSize: 11 }} interval={0} angle={-18} dy={8} height={48} />
                <YAxis tick={{ fontSize: 11 }} width={48} tickFormatter={(v: number) => (v >= 1000000 ? `${v / 1000000}jt` : v >= 1000 ? `${v / 1000}rb` : `${v}`)} />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Legend />
                <Bar dataKey="revenue" fill="#dc2626" name="Revenue" />
              </BarChart>
            </ResponsiveContainer>
          }
        />
      </div>

      {/* Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4 min-w-0">
          <h3 className="text-base sm:text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4 truncate">
            {t('dashboard.executive.recentTransactions')}
          </h3>
          <div className="space-y-2">
            {!recentTransactions || recentTransactions.length === 0 ? (
              <TableEmptyState message="Tidak ada transaksi terbaru" />
            ) : (
              recentTransactions.map((txn) => (
                <div
                  key={txn.id}
                  className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between p-3 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-lg min-w-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{txn.customer}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{txn.time}</p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2 sm:text-right shrink-0">
                    <p className="font-bold">{formatCurrency(txn.amount)}</p>
                    <span
                      className={`text-xs px-2 py-1 rounded ${
                        txn.status === 'completed'
                          ? 'bg-success-100 dark:bg-emerald-950 text-success-700 dark:text-emerald-300'
                          : 'bg-warning-100 dark:bg-amber-950 text-warning-700 dark:text-amber-300'
                      }`}
                    >
                      {txn.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4 min-w-0">
          <h3 className="text-base sm:text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4 truncate">
            {t('dashboard.executive.pendingApprovals')}
          </h3>
          <div className="space-y-2">
            {!pendingApprovals || pendingApprovals.length === 0 ? (
              <TableEmptyState message="Tidak ada approval yang menunggu" />
            ) : (
              pendingApprovals.map((approval) => (
                <div
                  key={approval.id}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between p-3 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-lg min-w-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{approval.requester}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 capitalize">{approval.type}</p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <span className="font-bold">{formatCurrency(approval.amount)}</span>
                    <button className="px-3 py-1 bg-success-500 text-white rounded hover:bg-success-600 text-sm">
                      Approve
                    </button>
                    <button className="px-3 py-1 bg-danger-500 text-white rounded hover:bg-danger-600 text-sm">
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Custom Graph Builder */}
      <div className="mt-6">
        <CustomGraphBuilder />
      </div>
    </div>
  );
}

