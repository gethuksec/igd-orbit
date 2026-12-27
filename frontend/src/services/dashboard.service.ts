import { api, handleApiError } from './api';

const handleDashboardError = <T>(error: any, fallback: T): T => {
  const status = error?.response?.status;
  if (
    status === 401 ||
    status === 403 ||
    (typeof status === 'number' && status >= 500)
  ) {
    throw error;
  }
  return handleApiError(error, fallback);
};

const withBranchParam = (
  path: string,
  params: Record<string, string | number | undefined> = {},
): string => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') search.append(key, String(value));
  });
  const query = search.toString();
  return `${path}${query ? `?${query}` : ''}`;
};

export interface DashboardKPIs {
  todayRevenue: number;
  yesterdayRevenue: number;
  totalTransactions: number;
  yesterdayTransactions: number;
  activeServices: number;
  pendingServices: number;
  overdueServices: number;
  lowStockItems: number;
  outOfStockItems: number;
  totalCustomers: number;
}

export interface RevenueTrend {
  date: string;
  sales: number;
  service: number;
  total: number;
}

export interface SalesByCategory {
  category: string;
  amount: number;
  percentage: number;
}

export interface TopProduct {
  rank: number;
  productName: string;
  quantitySold: number;
  revenue: number;
}

export interface BranchPerformance {
  branchName: string;
  revenue: number;
  transactionCount: number;
  averageTicketSize: number;
}

export interface RecentTransaction {
  id: string;
  time: string;
  customer: string;
  amount: number;
  status: string;
}

export interface PendingApproval {
  id: string;
  type: 'expense' | 'transfer' | 'return';
  requester: string;
  amount: number;
}

export const dashboardService = {
  async getKPIs(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<DashboardKPIs> {
    try {
      const params = new URLSearchParams();
      if (dateRange?.startDate) params.append('startDate', dateRange.startDate);
      if (dateRange?.endDate) params.append('endDate', dateRange.endDate);
      if (dateRange?.branchId) params.append('branchId', dateRange.branchId);
      const query = params.toString();
      const response = await api.get(`/dashboard/kpis${query ? `?${query}` : ''}`);
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, {
        todayRevenue: 0,
        yesterdayRevenue: 0,
        totalTransactions: 0,
        yesterdayTransactions: 0,
        activeServices: 0,
        pendingServices: 0,
        overdueServices: 0,
        lowStockItems: 0,
        outOfStockItems: 0,
        totalCustomers: 0,
      });
    }
  },

  async getRevenueTrend(
    days: number = 30,
    branchId?: string,
  ): Promise<RevenueTrend[]> {
    try {
      const params = new URLSearchParams();
      params.append('days', days.toString());
      if (branchId) params.append('branchId', branchId);
      const response = await api.get(`/dashboard/revenue-trend?${params}`);
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getSalesByCategory(
    paramsInput?: { startDate: string; endDate: string; branchId?: string },
    limit: number = 5,
  ): Promise<SalesByCategory[]> {
    try {
      const params = new URLSearchParams();
      params.append('limit', limit.toString());
      if (paramsInput?.startDate) params.append('startDate', paramsInput.startDate);
      if (paramsInput?.endDate) params.append('endDate', paramsInput.endDate);
      if (paramsInput?.branchId) params.append('branchId', paramsInput.branchId);
      const response = await api.get(`/dashboard/sales-by-category?${params.toString()}`);
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getTopProducts(
    days: number = 30,
    limit: number = 10,
    branchId?: string,
  ): Promise<TopProduct[]> {
    try {
      const params = new URLSearchParams();
      params.append('days', days.toString());
      params.append('limit', limit.toString());
      if (branchId) params.append('branchId', branchId);
      const response = await api.get(`/dashboard/top-products?${params.toString()}`);
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getBranchPerformance(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<BranchPerformance[]> {
    try {
      const params = new URLSearchParams();
      if (dateRange?.startDate) params.append('startDate', dateRange.startDate);
      if (dateRange?.endDate) params.append('endDate', dateRange.endDate);
      if (dateRange?.branchId) params.append('branchId', dateRange.branchId);
      const query = params.toString();
      const response = await api.get(
        `/dashboard/branch-performance${query ? `?${query}` : ''}`,
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getRecentTransactions(
    limit: number = 10,
    branchId?: string,
  ): Promise<RecentTransaction[]> {
    try {
      const params = new URLSearchParams();
      params.append('limit', limit.toString());
      if (branchId) params.append('branchId', branchId);
      const response = await api.get(`/dashboard/recent-transactions?${params.toString()}`);
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getPendingApprovals(branchId?: string): Promise<PendingApproval[]> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/pending-approvals', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  // ============================================
  // SALES DASHBOARD
  // ============================================

  async getSalesKPIs(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<{
    totalSales: number;
    totalOrders: number;
    averageOrderValue: number;
    conversionRate: number;
  }> {
    try {
      const params = withBranchParam('/dashboard/sales/kpis', {
        startDate: dateRange?.startDate,
        endDate: dateRange?.endDate,
        branchId: dateRange?.branchId,
      });
      const response = await api.get(params);
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, {
        totalSales: 0,
        totalOrders: 0,
        averageOrderValue: 0,
        conversionRate: 0,
      });
    }
  },

  async getHourlySales(
    date?: string,
    branchId?: string,
  ): Promise<Array<{ hour: string; sales: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/sales/hourly', { date, branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getDailySales(
    days: number = 30,
    branchId?: string,
  ): Promise<Array<{ date: string; sales: number; lastMonth: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/sales/daily', { days, branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getSalesByPaymentMethod(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<Array<{ name: string; value: number; amount: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/sales/payment-method', {
          startDate: dateRange?.startDate,
          endDate: dateRange?.endDate,
          branchId: dateRange?.branchId,
        }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getSalesByCustomerType(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<Array<{ type: string; count: number; value: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/sales/customer-type', {
          startDate: dateRange?.startDate,
          endDate: dateRange?.endDate,
          branchId: dateRange?.branchId,
        }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getTopCustomers(limit: number = 10, branchId?: string): Promise<
    Array<{
      name: string;
      tier: string;
      orders: number;
      totalSpent: number;
      lifetimeValue: number;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/sales/top-customers', { limit, branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getSalesByCashier(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<
    Array<{
      name: string;
      transactions: number;
      totalSales: number;
      averageTicket: number;
      rank: number;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/sales/cashier', {
          startDate: dateRange?.startDate,
          endDate: dateRange?.endDate,
          branchId: dateRange?.branchId,
        }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  // ============================================
  // INVENTORY DASHBOARD
  // ============================================

  async getInventoryKPIs(branchId?: string): Promise<{
    totalSKUs: number;
    totalStockValue: number;
    lowStockItems: number;
    outOfStockItems: number;
  }> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/kpis', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, {
        totalSKUs: 0,
        totalStockValue: 0,
        lowStockItems: 0,
        outOfStockItems: 0,
      });
    }
  },

  async getStockStatusByBranch(branchId?: string): Promise<
    Array<{ name: string; available: number; reserved: number; damaged: number }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/stock-by-branch', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getStockMovement(
    days: number = 30,
    branchId?: string,
  ): Promise<Array<{ date: string; in: number; out: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/movement', { days, branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getTopMovingProducts(
    days: number = 30,
    limit: number = 10,
    branchId?: string,
  ): Promise<
    Array<{
      product: string;
      category: string;
      qtyIn: number;
      qtyOut: number;
      netChange: number;
      turnover: number;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/top-moving', {
          days,
          limit,
          branchId,
        }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getLowStockAlerts(branchId?: string): Promise<
    Array<{
      product: string;
      currentQty: number;
      minStock: number;
      lastOrderDate: string;
      suggestedQty: number;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/low-stock', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getPendingTransfers(branchId?: string): Promise<
    Array<{ id: string; from: string; to: string; items: number; status: string }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/pending-transfers', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getSlowMovingItems(
    days: number = 90,
    branchId?: string,
  ): Promise<Array<{ product: string; daysNoMovement: number; stockValue: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/inventory/slow-moving', { days, branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  // ============================================
  // SERVICE DASHBOARD
  // ============================================

  async getServiceKPIs(branchId?: string): Promise<{
    activeServices: number;
    completedToday: number;
    averageTAT: number;
    customerRating: number;
  }> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/kpis', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, {
        activeServices: 0,
        completedToday: 0,
        averageTAT: 0,
        customerRating: 0,
      });
    }
  },

  async getServicePipeline(
    branchId?: string,
  ): Promise<Array<{ stage: string; count: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/pipeline', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getServiceTypesDistribution(
    dateRange?: { startDate: string; endDate: string; branchId?: string },
  ): Promise<Array<{ type: string; count: number; revenue: number }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/types', {
          startDate: dateRange?.startDate,
          endDate: dateRange?.endDate,
          branchId: dateRange?.branchId,
        }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getWorkloadByTechnician(branchId?: string): Promise<
    Array<{
      name: string;
      active: number;
      completedToday: number;
      completedWeek: number;
      capacity: number;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/workload', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getPerformanceMetrics(
    days: number = 30,
    branchId?: string,
  ): Promise<
    Array<{
      name: string;
      completed: number;
      averageTAT: number;
      rating: number;
      rank: number;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/performance', { days, branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getOverdueServices(branchId?: string): Promise<
    Array<{
      serviceNumber: string;
      customer: string;
      device: string;
      daysOverdue: number;
      assignedTo: string;
      priority: string;
    }>
  > {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/overdue', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getMostUsedParts(
    days: number = 30,
    limit: number = 10,
    branchId?: string,
  ): Promise<Array<{ part: string; qtyUsed: number; stockStatus: string }>> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/most-used-parts', {
          days,
          limit,
          branchId,
        }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, []);
    }
  },

  async getSLACompliance(branchId?: string): Promise<number> {
    try {
      const response = await api.get(
        withBranchParam('/dashboard/service/sla-compliance', { branchId }),
      );
      return response.data;
    } catch (error: any) {
      return handleDashboardError(error, 0);
    }
  },

};

