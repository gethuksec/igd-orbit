import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Wrench, CheckCircle, Clock, Star } from 'lucide-react';
import {
  BarChart,
  Bar,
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
import { formatNumber } from '../../utils/format';
import { useBranchFilter, BranchFilterSelect } from '@/components/branch/BranchFilter';

const getApiErrorMessage = (err: any) => {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg || err?.message || 'Terjadi kesalahan saat memuat data dashboard.';
};

export function ServiceDashboard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });
  const [dateRange, setDateRange] = useState<{ startDate: Date; endDate: Date }>({
    startDate: new Date(),
    endDate: new Date(),
  });
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  // Fetch Service KPIs
  const { data: serviceKPIs, isLoading: kpisLoading, error: kpisError } = useQuery({
    queryKey: ['dashboard', 'service', 'kpis', branchId],
    queryFn: () => dashboardService.getServiceKPIs(branchId || undefined),
  });

  // Debug logging
  useEffect(() => {
    if (serviceKPIs) {
      console.log('Service KPIs data:', serviceKPIs);
    }
    if (kpisError) {
      console.error('Service KPIs error:', kpisError);
    }
  }, [serviceKPIs, kpisError]);

  // Fetch Service Pipeline
  const { data: servicePipeline, error: pipelineError } = useQuery({
    queryKey: ['dashboard', 'service', 'pipeline', branchId],
    queryFn: () => dashboardService.getServicePipeline(branchId || undefined),
  });

  // Fetch Service Types Distribution
  const { data: serviceTypesDistribution, error: typesError } = useQuery({
    queryKey: ['dashboard', 'service', 'types', dateRange, branchId],
    queryFn: () =>
      dashboardService.getServiceTypesDistribution({
        startDate: dateRange.startDate.toISOString(),
        endDate: dateRange.endDate.toISOString(),
        branchId: branchId || undefined,
      }),
  });

  // Fetch Workload by Technician
  const { data: workloadByTechnician, error: workloadError } = useQuery({
    queryKey: ['dashboard', 'service', 'workload', branchId],
    queryFn: () => dashboardService.getWorkloadByTechnician(branchId || undefined),
  });

  // Fetch Performance Metrics
  const { data: performanceMetrics, error: performanceError } = useQuery({
    queryKey: ['dashboard', 'service', 'performance', branchId],
    queryFn: () => dashboardService.getPerformanceMetrics(30, branchId || undefined),
  });

  // Fetch Overdue Services
  const { data: overdueServices, error: overdueError } = useQuery({
    queryKey: ['dashboard', 'service', 'overdue', branchId],
    queryFn: () => dashboardService.getOverdueServices(branchId || undefined),
  });

  // Fetch Most Used Parts
  const { data: mostUsedParts, error: mostUsedPartsError } = useQuery({
    queryKey: ['dashboard', 'service', 'most-used-parts', branchId],
    queryFn: () => dashboardService.getMostUsedParts(30, 10, branchId || undefined),
  });

  // Fetch SLA Compliance
  const { data: slaCompliance, error: slaError } = useQuery({
    queryKey: ['dashboard', 'service', 'sla-compliance', branchId],
    queryFn: () => dashboardService.getSLACompliance(branchId || undefined),
  });

  const dashboardErrors = Array.from(
    new Set(
      [
        kpisError,
        pipelineError,
        typesError,
        workloadError,
        performanceError,
        overdueError,
        mostUsedPartsError,
        slaError,
      ]
        .filter(Boolean)
        .map(getApiErrorMessage),
    ),
  );

  const COLORS = ['#dc2626', '#fca5a5', '#fee2e2', '#fef2f2', '#3b82f6'];

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard', 'service'] });
    setLastUpdated(new Date());
  };

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-indonesia-red-700 dark:text-indonesia-red-300">
          {t('dashboard.service.title')}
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

      {/* Service KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <KPICard
          title={t('dashboard.service.activeServices')}
          value={
            kpisLoading
              ? 'Loading...'
              : formatNumber(serviceKPIs?.activeServices || 0)
          }
          icon={Wrench}
          gradient="from-indonesia-red-500 to-indonesia-red-600"
          textColor="text-white"
        />
        <KPICard
          title={t('dashboard.service.completedToday')}
          value={
            kpisLoading
              ? 'Loading...'
              : formatNumber(serviceKPIs?.completedToday || 0)
          }
          icon={CheckCircle}
          gradient="from-white dark:from-gray-900 to-gray-100 dark:to-gray-800"
          textColor="text-indonesia-red-600 dark:text-indonesia-red-400"
          border="border-l-4 border-indonesia-red-600"
        />
        <KPICard
          title={t('dashboard.service.averageTAT')}
          value={
            kpisLoading
              ? 'Loading...'
              : `${(serviceKPIs?.averageTAT || 0).toFixed(1)} hari`
          }
          icon={Clock}
          gradient="from-indonesia-red-500 to-indonesia-red-600"
          textColor="text-white"
        />
        <KPICard
          title={t('dashboard.service.customerRating')}
          value={
            kpisLoading
              ? 'Loading...'
              : `${(serviceKPIs?.customerRating || 0).toFixed(1)}/5.0`
          }
          icon={Star}
          gradient="from-white dark:from-gray-900 to-gray-100 dark:to-gray-800"
          textColor="text-indonesia-red-600 dark:text-indonesia-red-400"
          border="border-l-4 border-indonesia-red-600"
        />
      </div>

      {/* Service Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title={t('dashboard.service.servicePipeline')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={servicePipeline || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" />
                <YAxis dataKey="stage" type="category" width={100} />
                <Tooltip />
                <Bar dataKey="count" fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          }
        />
        <ChartCard
          title={t('dashboard.service.serviceTypesDistribution')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={serviceTypesDistribution || []}
                  dataKey="count"
                  nameKey="type"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  label={(entry) => `${entry.type}: ${entry.count}`}
                >
                  {(serviceTypesDistribution || []).map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          }
        />
      </div>

      {/* Technician Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title={t('dashboard.service.workloadByTechnician')}
          chart={
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={workloadByTechnician || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Bar dataKey="active" fill="#dc2626" name="Aktif" />
                <Bar dataKey="completedToday" fill="#10b981" name="Selesai Hari Ini" />
              </BarChart>
            </ResponsiveContainer>
          }
        />
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.service.performanceMetrics')}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 px-4">Rank</th>
                  <th className="text-left py-2 px-4">Teknisi</th>
                  <th className="text-right py-2 px-4">Selesai</th>
                  <th className="text-right py-2 px-4">TAT</th>
                  <th className="text-right py-2 px-4">Rating</th>
                </tr>
              </thead>
              <tbody>
                {(performanceMetrics || []).map((tech) => (
                  <tr key={tech.name} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                    <td className="py-2 px-4">
                      <span className="px-2 py-1 bg-indonesia-red-600 text-white rounded text-xs">
                        #{tech.rank}
                      </span>
                    </td>
                    <td className="py-2 px-4">{tech.name}</td>
                    <td className="text-right py-2 px-4">{tech.completed}</td>
                    <td className="text-right py-2 px-4">{tech.averageTAT} hari</td>
                    <td className="text-right py-2 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <Star className="w-4 h-4 text-garuda-gold-500 fill-current" />
                        <span>{tech.rating}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* SLA Tracking */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.service.slaCompliance')}
          </h3>
          <div className="flex items-center justify-center h-48">
            <div className="text-center">
              <div
                className={`text-6xl font-bold mb-2 ${
                  (slaCompliance || 0) >= 90
                    ? 'text-success-600 dark:text-emerald-400'
                    : (slaCompliance || 0) >= 70
                      ? 'text-warning-600 dark:text-amber-400'
                      : 'text-danger-600 dark:text-red-400'
                }`}
              >
                {slaCompliance || 0}%
              </div>
              <p className="text-gray-600 dark:text-gray-400">Target: 90%</p>
              <div className="mt-4 w-64 h-4 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                <div
                  className={`h-full ${
                    (slaCompliance || 0) >= 90
                      ? 'bg-success-600'
                      : (slaCompliance || 0) >= 70
                        ? 'bg-warning-600'
                        : 'bg-danger-600'
                  }`}
                  style={{ width: `${slaCompliance || 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-4">
          <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
            {t('dashboard.service.overdueServices')}
          </h3>
          <div className="space-y-3">
            {(overdueServices || []).map((service) => (
              <div
                key={service.serviceNumber}
                className={`p-3 border rounded-lg ${
                  service.priority === 'high'
                    ? 'border-danger-500 bg-danger-50 dark:bg-red-950'
                    : 'border-warning-500 bg-warning-50 dark:bg-amber-950'
                }`}
              >
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <span className="font-medium">{service.serviceNumber}</span>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{service.customer} - {service.device}</p>
                  </div>
                  <span
                    className={`px-2 py-1 rounded text-xs ${
                      service.priority === 'high'
                        ? 'bg-danger-600 text-white'
                        : 'bg-warning-600 text-white'
                    }`}
                  >
                    {service.daysOverdue} hari terlambat
                  </span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Ditugaskan ke: {service.assignedTo}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Parts Usage */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-6">
        <h3 className="text-lg font-bold text-indonesia-red-700 dark:text-indonesia-red-300 mb-4">
          {t('dashboard.service.mostUsedParts')}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b">
                <th className="text-left py-2 px-4">Suku Cadang</th>
                <th className="text-right py-2 px-4">Qty Digunakan</th>
                <th className="text-left py-2 px-4">Status Stok</th>
              </tr>
            </thead>
            <tbody>
              {(mostUsedParts || []).map((part, idx) => (
                <tr key={idx} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                  <td className="py-2 px-4">{part.part}</td>
                  <td className="text-right py-2 px-4">{part.qtyUsed}</td>
                  <td className="py-2 px-4">
                    <span
                      className={`px-2 py-1 rounded text-xs ${
                        part.stockStatus === 'in-stock'
                          ? 'bg-success-100 dark:bg-emerald-950 text-success-700 dark:text-emerald-300'
                          : 'bg-warning-100 dark:bg-amber-950 text-warning-700 dark:text-amber-300'
                      }`}
                    >
                      {part.stockStatus === 'in-stock' ? 'Tersedia' : 'Stok Rendah'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

