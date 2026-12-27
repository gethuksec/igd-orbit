import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DollarSign,
  ShoppingCart,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { KPICard } from '../../components/dashboard/KPICard';
import { ChartCard } from '../../components/dashboard/ChartCard';
import { DateRangePicker } from '../../components/dashboard/DateRangePicker';
import { RefreshButton } from '../../components/dashboard/RefreshButton';
import { dashboardService } from '../../services/dashboard.service';
import { formatCurrency, formatNumber } from '../../utils/format';
import { useBranchFilter, BranchFilterSelect } from '@/components/branch/BranchFilter';

const getApiErrorMessage = (err: any) => {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg || err?.message || 'Terjadi kesalahan saat memuat data dashboard.';
};

export function SalesDashboard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });
  const [dateRange, setDateRange] = useState<{ startDate: Date; endDate: Date }>({
    startDate: new Date(),
    endDate: new Date(),
  });
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  // Fetch Sales KPIs
  const { data: salesKPIs, isLoading: kpisLoading, error: kpisError } = useQuery({
    queryKey: ['dashboard', 'sales', 'kpis', dateRange, branchId],
    queryFn: () =>
      dashboardService.getSalesKPIs({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Debug logging
  useEffect(() => {
    if (salesKPIs) {
      console.log('Sales KPIs data:', salesKPIs);
    }
    if (kpisError) {
      console.error('Sales KPIs error:', kpisError);
    }
  }, [salesKPIs, kpisError]);

  // Fetch Hourly Sales
  const { data: hourlySales, error: hourlyError } = useQuery({
    queryKey: ['dashboard', 'sales', 'hourly', branchId],
    queryFn: () => dashboardService.getHourlySales(undefined, branchId || undefined),
  });

  // Fetch Daily Sales
  const { data: dailySales, error: dailyError } = useQuery({
    queryKey: ['dashboard', 'sales', 'daily', branchId],
    queryFn: () => dashboardService.getDailySales(30, branchId || undefined),
  });

  // Fetch Sales by Payment Method
  const { data: paymentMethodData, error: paymentMethodError } = useQuery({
    queryKey: ['dashboard', 'sales', 'payment-method', dateRange, branchId],
    queryFn: () =>
      dashboardService.getSalesByPaymentMethod({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Fetch Sales by Customer Type
  const { data: customerTypeData, error: customerTypeError } = useQuery({
    queryKey: ['dashboard', 'sales', 'customer-type', dateRange, branchId],
    queryFn: () =>
      dashboardService.getSalesByCustomerType({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Fetch Top Customers
  const { data: topCustomers, error: topCustomersError } = useQuery({
    queryKey: ['dashboard', 'sales', 'top-customers', branchId],
    queryFn: () => dashboardService.getTopCustomers(10, branchId || undefined),
  });

  // Fetch Sales by Cashier
  const { data: salesByCashier, error: cashierError } = useQuery({
    queryKey: ['dashboard', 'sales', 'cashier', dateRange, branchId],
    queryFn: () =>
      dashboardService.getSalesByCashier({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  const dashboardErrors = Array.from(
    new Set(
      [
        kpisError,
        hourlyError,
        dailyError,
        paymentMethodError,
        customerTypeError,
        topCustomersError,
        cashierError,
      ]
        .filter(Boolean)
        .map(getApiErrorMessage),
    ),
  );

  const COLORS = ['#dc2626', '#fca5a5', '#fee2e2', '#fef2f2', '#f3f4f6'];

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard', 'sales'] });
    setLastUpdated(new Date());
  };

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-indonesia-red-700 dark:text-indonesia-red-300">
          {t('dashboard.sales.title')}
        </h1>
        <div className="flex items-center gap-4">
          <BranchFilterSelect value={branchId} onChange={setBranchId} scope="sales" allowAll />
          <DateRangePicker onRangeChange={setDateRange} />
          <RefreshButton
            onRefresh={handleRefresh}
            autoRefreshInterval={60}
            lastUpdated={lastUpdated}
          />
        </div>
      </div>

      {dashboardErrors.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
        >
          <span className="font-medium">Gagal memuat data dashboard:</span>{' '}
          {dashboardErrors.join('; ')}
        </div>
      )}

      {/* Sales KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <KPICard
          title={t('dashboard.sales.totalSales')}
          value={
            kpisLoading
              ? 'Loading...'
              : formatCurrency(salesKPIs?.totalSales || 0)
          }
          icon={DollarSign}
          gradient="from-indonesia-red-500 to-indonesia-red-600"
          textColor="text-white"
        />
        <KPICard
          title={t('dashboard.sales.totalOrders')}
          value={
            kpisLoading
              ? 'Loading...'
              : formatNumber(salesKPIs?.totalOrders || 0)
          }
          icon={ShoppingCart}
          gradient="from-white dark:from-gray-900 to-gray-100 dark:to-gray-800"
          textColor="text-indonesia-red-600 dark:text-indonesia-red-400"
          border="border-l-4 border-indonesia-red-600"
        />
        <KPICard
          title={t('dashboard.sales.averageOrderValue')}
          value={
            kpisLoading
              ? 'Loading...'
              : formatCurrency(salesKPIs?.averageOrderValue || 0)
          }
          icon={TrendingUp}
          gradient="from-indonesia-red-500 to-indonesia-red-600"
          textColor="text-white"
        />
        <KPICard
          title={t('dashboard.sales.conversionRate')}
          value={
            kpisLoading
              ? 'Loading...'
              : `${(salesKPIs?.conversionRate || 0).toFixed(1)}%`
          }
          icon={Users}
          gradient="from-white dark:from-gray-900 to-gray-100 dark:to-gray-800"
          textColor="text-indonesia-red-600 dark:text-indonesia-red-400"
          border="border-l-4 border-indonesia-red-600"
        />
      </div>

      {/* Sales Trend Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title={t('dashboard.sales.hourlySalesPattern')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourlySales || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="hour" />
                <YAxis />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Bar dataKey="sales" fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          }
        />
        <ChartCard
          title={t('dashboard.sales.dailySales')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailySales || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="sales"
                  stroke="#dc2626"
                  strokeWidth={2}
                  name="Bulan Ini"
                />
                <Line
                  type="monotone"
                  dataKey="lastMonth"
                  stroke="#9ca3af"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  name="Bulan Lalu"
                />
              </LineChart>
            </ResponsiveContainer>
          }
        />
      </div>

      {/* Sales Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title={t('dashboard.sales.byPaymentMethod')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={paymentMethodData || []}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  label={(entry) => `${entry.name}: ${entry.value}%`}
                >
                  {(paymentMethodData || []).map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => `${value}%`} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          }
        />
        <ChartCard
          title={t('dashboard.sales.byCustomerType')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={customerTypeData || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="type" />
                <YAxis />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Legend />
                <Bar dataKey="value" fill="#dc2626" name="Nilai" />
                <Bar dataKey="count" fill="#3b82f6" name="Jumlah" />
              </BarChart>
            </ResponsiveContainer>
          }
        />
      </div>

      {/* Sales Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.sales.topCustomers')}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 px-4">Nama</th>
                  <th className="text-left py-2 px-4">Tier</th>
                  <th className="text-right py-2 px-4">Orders</th>
                  <th className="text-right py-2 px-4">Total</th>
                </tr>
              </thead>
              <tbody>
                {(topCustomers || []).map((customer, idx) => (
                  <tr key={idx} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                    <td className="py-2 px-4">{customer.name}</td>
                    <td className="py-2 px-4">
                      <span className="px-2 py-1 bg-garuda-gold-500 text-white rounded text-xs">
                        {customer.tier}
                      </span>
                    </td>
                    <td className="text-right py-2 px-4">{customer.orders}</td>
                    <td className="text-right py-2 px-4">{formatCurrency(customer.totalSpent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.sales.salesByCashier')}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 px-4">Rank</th>
                  <th className="text-left py-2 px-4">Kasir</th>
                  <th className="text-right py-2 px-4">Transaksi</th>
                  <th className="text-right py-2 px-4">Total</th>
                </tr>
              </thead>
              <tbody>
                {(salesByCashier || []).map((cashier) => (
                  <tr key={cashier.name} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                    <td className="py-2 px-4">
                      <span className="px-2 py-1 bg-indonesia-red-600 text-white rounded text-xs">
                        #{cashier.rank}
                      </span>
                    </td>
                    <td className="py-2 px-4">{cashier.name}</td>
                    <td className="text-right py-2 px-4">{cashier.transactions}</td>
                    <td className="text-right py-2 px-4">{formatCurrency(cashier.totalSales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Discount Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.sales.discountImpact')}
          </h3>
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-gray-600 dark:text-gray-400">Total Diskon Diberikan</span>
              <span className="text-2xl font-bold text-indonesia-red-600 dark:text-indonesia-red-400">
                {formatCurrency(3500000)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600 dark:text-gray-400">Persentase dari Penjualan</span>
              <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">7.8%</span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.sales.memberVsNonMember')}
          </h3>
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-gray-600 dark:text-gray-400">Member</span>
              <span className="text-2xl font-bold text-indonesia-red-600 dark:text-indonesia-red-400">
                {formatCurrency(28000000)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600 dark:text-gray-400">Non-Member</span>
              <span className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                {formatCurrency(17000000)}
              </span>
            </div>
            <div className="pt-4 border-t">
              <span className="text-gray-600 dark:text-gray-400">Tingkat Konversi Member</span>
              <span className="text-2xl font-bold text-success-600 dark:text-emerald-400 block mt-2">62.2%</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

