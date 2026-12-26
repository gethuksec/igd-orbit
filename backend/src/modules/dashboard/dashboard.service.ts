import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import { toPrismaBranchWhere } from '../../common/branch-access.util';
import type { BranchFilter } from '../../common/branch-access.util';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeBranchFilter(
    branchFilter?: BranchFilter | string,
  ): BranchFilter {
    if (typeof branchFilter === 'string') {
      return { branchId: branchFilter, all: false };
    }
    return branchFilter ?? { all: true };
  }

  /**
   * Get Dashboard KPIs
   * If branchId is provided, all metrics are filtered to that branch.
   * Otherwise, metrics are calculated across all branches.
   */
  async getKPIs(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const start = startDate ? new Date(startDate) : today;
    const end = endDate ? new Date(endDate) : today;
    end.setHours(23, 59, 59, 999);

    let branchWarehouseIds: string[] | undefined;
    if (branchWhere !== undefined) {
      const branchWarehouses = await this.prisma.warehouse.findMany({
        where: { outletId: branchWhere },
        select: { id: true },
      });
      branchWarehouseIds = branchWarehouses.map((warehouse) => warehouse.id);
    }

    const baseSalesWhere: any = {
      status: 'completed',
      createdAt: {
        gte: today,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const baseServiceWhere: any = {
      status: { in: ['done'] },
      createdAt: {
        gte: today,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    // Today's revenue (sales + service) - filtered by branch if provided
    const todaySales = await this.prisma.salesTransaction.aggregate({
      where: baseSalesWhere,
      _sum: {
        total: true,
      },
    });

    const todayService = await this.prisma.serviceOrder.aggregate({
      where: baseServiceWhere,
      _sum: {
        totalPrice: true,
      },
    });

    const todayRevenue =
      (todaySales._sum.total?.toNumber() || 0) +
      (todayService._sum.totalPrice?.toNumber() || 0);

    // Yesterday's revenue
    const yesterdaySalesWhere: any = {
      status: 'completed',
      createdAt: {
        gte: yesterday,
        lt: today,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const yesterdayServiceWhere: any = {
      status: { in: ['completed', 'delivered'] },
      createdAt: {
        gte: yesterday,
        lt: today,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const yesterdaySales = await this.prisma.salesTransaction.aggregate({
      where: yesterdaySalesWhere,
      _sum: {
        total: true,
      },
    });

    const yesterdayService = await this.prisma.serviceOrder.aggregate({
      where: yesterdayServiceWhere,
      _sum: {
        totalPrice: true,
      },
    });

    const yesterdayRevenue =
      (yesterdaySales._sum.total?.toNumber() || 0) +
      (yesterdayService._sum.totalPrice?.toNumber() || 0);

    // Total transactions (sales) in selected period
    const totalTransactionsWhere: any = {
      status: 'completed',
      createdAt: {
        gte: start,
        lte: end,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const totalTransactions = await this.prisma.salesTransaction.count({
      where: totalTransactionsWhere,
    });

    const yesterdayTransactionsWhere: any = {
      status: 'completed',
      createdAt: {
        gte: yesterday,
        lt: today,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const yesterdayTransactions = await this.prisma.salesTransaction.count({
      where: yesterdayTransactionsWhere,
    });

    // Active services (optionally filtered by branch)
    const baseActiveServiceWhere: any = {
      status: { in: ['pending', 'in_progress', 'ready'] },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const basePendingServiceWhere: any = {
      status: 'pending',
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const baseOverdueServiceWhere: any = {
      status: { in: ['pending', 'in_progress'] },
      slaDueDate: {
        lt: new Date(),
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const activeServices = await this.prisma.serviceOrder.count({
      where: baseActiveServiceWhere,
    });

    const pendingServices = await this.prisma.serviceOrder.count({
      where: basePendingServiceWhere,
    });

    const overdueServices = await this.prisma.serviceOrder.count({
      where: baseOverdueServiceWhere,
    });

    // Stock alerts - filter by branch if provided
    const stockWhere: any = {
      quantityAvailable: {
        gt: 0,
      },
    };

    if (branchWhere !== undefined) {
      stockWhere.warehouseId = { in: branchWarehouseIds || [] };
    }

    const allStocks = await this.prisma.productStock.findMany({
      where: stockWhere,
      select: {
        quantityAvailable: true,
        product: {
          select: {
            minStock: true,
          },
        },
      },
    });

    const lowStockItems = allStocks.filter((stock) => {
      const qty = stock.quantityAvailable.toNumber();
      const minStock = stock.product?.minStock?.toNumber() || 0;
      return qty > 0 && minStock > 0 && qty <= minStock;
    }).length;

    const outOfStockWhere: any = {
      quantityAvailable: {
        lte: 0,
      },
    };

    if (branchWhere !== undefined) {
      outOfStockWhere.warehouseId = { in: branchWarehouseIds || [] };
    }

    const outOfStockItems = await this.prisma.productStock.count({
      where: outOfStockWhere,
    });

    // Total customers (scoped to branch-relevant customers for branch users)
    const totalCustomersWhere: any = {
      deletedAt: null,
      isActive: true,
    };
    if (branchWhere !== undefined) {
      totalCustomersWhere.OR = [
        { preferredBranchId: branchWhere },
        { linkedBranchId: branchWhere },
        { transactions: { some: { branchId: branchWhere } } },
        { serviceOrders: { some: { branchId: branchWhere } } },
      ];
    }
    const totalCustomers = await this.prisma.customer.count({
      where: totalCustomersWhere,
    });

    return {
      todayRevenue,
      yesterdayRevenue,
      totalTransactions,
      yesterdayTransactions,
      activeServices,
      pendingServices,
      overdueServices,
      lowStockItems,
      outOfStockItems,
      totalCustomers,
    };
  }

  /**
   * Get Revenue Trend
   */
  async getRevenueTrend(
    days: number = 30,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const whereClause: any = {
      status: 'completed',
      createdAt: {
        gte: startDate,
        lte: endDate,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    // Get sales transactions grouped by date
    const salesTransactions = await this.prisma.salesTransaction.findMany({
      where: whereClause,
      select: {
        createdAt: true,
        total: true,
      },
    });

    // Get service orders grouped by date
    const serviceWhereClause: any = {
      status: { in: ['completed', 'delivered'] },
      createdAt: {
        gte: startDate,
        lte: endDate,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const serviceOrders = await this.prisma.serviceOrder.findMany({
      where: serviceWhereClause,
      select: {
        createdAt: true,
        totalPrice: true,
      },
    });

    // Group by date
    const revenueMap = new Map<string, { sales: number; service: number }>();

    salesTransactions.forEach((txn) => {
      const dateKey = txn.createdAt.toISOString().split('T')[0];
      const existing = revenueMap.get(dateKey) || { sales: 0, service: 0 };
      existing.sales += txn.total.toNumber();
      revenueMap.set(dateKey, existing);
    });

    serviceOrders.forEach((order) => {
      const dateKey = order.createdAt.toISOString().split('T')[0];
      const existing = revenueMap.get(dateKey) || { sales: 0, service: 0 };
      existing.service += order.totalPrice?.toNumber() || 0;
      revenueMap.set(dateKey, existing);
    });

    // Convert to array and sort by date
    const result = Array.from(revenueMap.entries())
      .map(([date, data]) => ({
        date,
        sales: data.sales,
        service: data.service,
        total: data.sales + data.service,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return result;
  }

  /**
   * Get Sales by Category
   */
  async getSalesByCategory(
    startDate?: string,
    endDate?: string,
    limit: number = 5,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const salesWhere: any = {
      status: 'completed',
      createdAt: {
        gte: start,
        lte: end,
      },
      ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
    };

    const transactions = await this.prisma.salesTransaction.findMany({
      where: salesWhere,
      include: {
        items: {
          include: {
            product: {
              include: {
                category: true,
              },
            },
          },
        },
      },
    });

    // Aggregate by category
    const categoryMap = new Map<string, number>();

    transactions.forEach((txn) => {
      txn.items.forEach((item) => {
        const categoryName =
          item.product.category?.name || 'Uncategorized';
        const amount =
          item.unitPrice.toNumber() * item.quantity.toNumber();
        categoryMap.set(
          categoryName,
          (categoryMap.get(categoryName) || 0) + amount,
        );
      });
    });

    const total = Array.from(categoryMap.values()).reduce(
      (sum, val) => sum + val,
      0,
    );

    const result = Array.from(categoryMap.entries())
      .map(([category, amount]) => ({
        category,
        amount,
        percentage: total > 0 ? (amount / total) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, limit);

    return result;
  }

  /**
   * Get Top Products
   */
  async getTopProducts(
    days: number = 30,
    limit: number = 10,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const items = await this.prisma.salesTransactionItem.groupBy({
      by: ['productId'],
      where: {
        transaction: {
          status: 'completed',
          createdAt: {
            gte: startDate,
          },
          ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
        },
      },
      _sum: {
        quantity: true,
        unitPrice: true,
      },
      _count: {
        productId: true,
      },
    });

    // Get product details
    const productIds = items.map((item) => item.productId);
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
      },
      select: {
        id: true,
        name: true,
      },
    });

    const productMap = new Map(products.map((p) => [p.id, p.name]));

    // Calculate data for each product
    const productData = items.map((item) => {
      const quantitySold = item._sum.quantity?.toNumber() || 0;
      const revenue =
        (item._sum.unitPrice?.toNumber() || 0) * quantitySold;
      return {
        productId: item.productId,
        productName: productMap.get(item.productId) || 'Unknown',
        quantitySold,
        revenue,
      };
    });

    // Sort by quantity sold (descending) - produk paling banyak terjual
    const sorted = productData.sort((a, b) => b.quantitySold - a.quantitySold);

    // Assign rank after sorting and limit
    const result = sorted.slice(0, limit).map((item, index) => ({
      rank: index + 1,
      productName: item.productName,
      quantitySold: item.quantitySold,
      revenue: item.revenue,
    }));

    return result;
  }

  /**
   * Get Branch Performance
   */
  async getBranchPerformance(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const branches = await this.prisma.branch.findMany({
      where:
        branchWhere !== undefined
          ? outletOnlyWhere({ id: branchWhere })
          : outletOnlyWhere(),
      include: {
        salesTransactions: {
          where: {
            status: 'completed',
            createdAt: {
              gte: start,
              lte: end,
            },
          },
        },
      },
    });

    const result = branches.map((branch) => {
      const transactions = branch.salesTransactions;
      const revenue = transactions.reduce(
        (sum, txn) => sum + txn.total.toNumber(),
        0,
      );
      const transactionCount = transactions.length;
      const averageTicketSize =
        transactionCount > 0 ? revenue / transactionCount : 0;

      return {
        branchName: branch.name,
        revenue,
        transactionCount,
        averageTicketSize,
      };
    });

    return result.sort((a, b) => b.revenue - a.revenue);
  }

  /**
   * Get Recent Transactions
   */
  async getRecentTransactions(
    limit: number = 10,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const transactions = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'completed',
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        customer: {
          select: {
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: limit,
    });

    return transactions.map((txn) => ({
      id: txn.id,
      time: txn.createdAt.toISOString(),
      customer: txn.customer?.name || 'Walk-in',
      amount: txn.total.toNumber(),
      status: txn.status,
    }));
  }

  /**
   * Get Pending Approvals
   */
  async getPendingApprovals(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const expenses = await this.prisma.expense.findMany({
      where: {
        status: 'pending',
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      select: {
        id: true,
        amount: true,
        requestedBy: true,
      },
      take: 10,
    });

    const transfers = await this.prisma.stockTransfer.findMany({
      where: {
        status: 'pending',
        ...(branchWhere !== undefined
          ? {
              OR: [
                { fromWarehouse: { outletId: branchWhere } },
                { toWarehouse: { outletId: branchWhere } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        requestedBy: true,
      },
      take: 10,
    });

    // Get user details for expenses
    const expenseUserIds = expenses.map((e) => e.requestedBy);
    const expenseUsers = await this.prisma.user.findMany({
      where: {
        id: { in: expenseUserIds },
      },
      select: {
        id: true,
        fullName: true,
      },
    });
    const expenseUserMap = new Map(
      expenseUsers.map((u) => [u.id, u.fullName || 'Unknown']),
    );

    // Get user details for transfers
    const transferUserIds = transfers.map((t) => t.requestedBy);
    const transferUsers = await this.prisma.user.findMany({
      where: {
        id: { in: transferUserIds },
      },
      select: {
        id: true,
        fullName: true,
      },
    });
    const transferUserMap = new Map(
      transferUsers.map((u) => [u.id, u.fullName || 'Unknown']),
    );

    const result: Array<{
      id: string;
      type: 'expense' | 'transfer' | 'return';
      requester: string;
      amount: number;
    }> = [];

    expenses.forEach((exp) => {
      result.push({
        id: exp.id,
        type: 'expense',
        requester: expenseUserMap.get(exp.requestedBy) || 'Unknown',
        amount: exp.amount.toNumber(),
      });
    });

    transfers.forEach((transfer) => {
      result.push({
        id: transfer.id,
        type: 'transfer',
        requester: transferUserMap.get(transfer.requestedBy) || 'Unknown',
        amount: 0, // Transfers don't have amounts
      });
    });

    return result.slice(0, 10);
  }

  /**
   * Get Sales Dashboard KPIs
   */
  async getSalesKPIs(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const transactions = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'completed',
        createdAt: {
          gte: start,
          lte: end,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        payments: true,
      },
    });

    const totalSales = transactions.reduce(
      (sum, txn) => sum + txn.total.toNumber(),
      0,
    );
    const totalOrders = transactions.length;
    const averageOrderValue =
      totalOrders > 0 ? totalSales / totalOrders : 0;

    // Calculate conversion rate (would need visitor data, using placeholder)
    const conversionRate = 3.2; // Placeholder

    return {
      totalSales,
      totalOrders,
      averageOrderValue,
      conversionRate,
    };
  }

  /**
   * Get Hourly Sales Pattern
   */
  async getHourlySales(
    date?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const targetDate = date ? new Date(date) : new Date();
    const start = new Date(targetDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(targetDate);
    end.setHours(23, 59, 59, 999);

    const transactions = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'completed',
        createdAt: {
          gte: start,
          lte: end,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      select: {
        createdAt: true,
        total: true,
      },
    });

    const hourlyMap = new Map<number, number>();
    for (let i = 0; i < 24; i++) {
      hourlyMap.set(i, 0);
    }

    transactions.forEach((txn) => {
      const hour = txn.createdAt.getHours();
      const current = hourlyMap.get(hour) || 0;
      hourlyMap.set(hour, current + txn.total.toNumber());
    });

    return Array.from(hourlyMap.entries())
      .map(([hour, sales]) => ({
        hour: `${hour}:00`,
        sales,
      }))
      .sort((a, b) => parseInt(a.hour) - parseInt(b.hour));
  }

  /**
   * Get Daily Sales Comparison
   */
  async getDailySales(
    days: number = 30,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const lastMonthStart = new Date(startDate);
    lastMonthStart.setMonth(lastMonthStart.getMonth() - 1);
    const lastMonthEnd = new Date(startDate);

    const currentPeriod = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'completed',
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      select: {
        createdAt: true,
        total: true,
      },
    });

    const lastPeriod = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'completed',
        createdAt: {
          gte: lastMonthStart,
          lt: lastMonthEnd,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      select: {
        createdAt: true,
        total: true,
      },
    });

    const currentMap = new Map<string, number>();
    const lastMap = new Map<string, number>();

    currentPeriod.forEach((txn) => {
      const dateKey = txn.createdAt.toISOString().split('T')[0];
      currentMap.set(
        dateKey,
        (currentMap.get(dateKey) || 0) + txn.total.toNumber(),
      );
    });

    lastPeriod.forEach((txn) => {
      const dateKey = txn.createdAt.toISOString().split('T')[0];
      lastMap.set(
        dateKey,
        (lastMap.get(dateKey) || 0) + txn.total.toNumber(),
      );
    });

    const result: Array<{ date: string; sales: number; lastMonth: number }> =
      [];
    for (let i = 0; i < days; i++) {
      const date = new Date(startDate);
      date.setDate(date.getDate() + i);
      const dateKey = date.toISOString().split('T')[0];
      result.push({
        date: dateKey,
        sales: currentMap.get(dateKey) || 0,
        lastMonth: lastMap.get(dateKey) || 0,
      });
    }

    return result;
  }

  /**
   * Get Sales by Payment Method
   */
  async getSalesByPaymentMethod(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const payments = await this.prisma.payment.findMany({
      where: {
        transaction: {
          status: 'completed',
          createdAt: {
            gte: start,
            lte: end,
          },
          ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
        },
      },
      select: {
        paymentMethod: true,
        amount: true,
      },
    });

    const methodMap = new Map<string, number>();
    payments.forEach((payment) => {
      const method = payment.paymentMethod;
      methodMap.set(
        method,
        (methodMap.get(method) || 0) + payment.amount.toNumber(),
      );
    });

    const total = Array.from(methodMap.values()).reduce(
      (sum, val) => sum + val,
      0,
    );

    const methodNames: Record<string, string> = {
      cash: 'Tunai',
      card: 'Kartu',
      transfer: 'Transfer',
      'e-wallet': 'E-wallet',
      credit: 'Kredit',
    };

    return Array.from(methodMap.entries())
      .map(([method, amount]) => ({
        name: methodNames[method] || method,
        value: total > 0 ? (amount / total) * 100 : 0,
        amount,
      }))
      .sort((a, b) => b.amount - a.amount);
  }

  /**
   * Get Sales by Customer Type
   */
  async getSalesByCustomerType(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const transactions = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'completed',
        createdAt: {
          gte: start,
          lte: end,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        customer: {
          include: {
            tier: true,
          },
        },
      },
    });

    const typeMap = new Map<string, { count: number; value: number }>();
    transactions.forEach((txn) => {
      const type = txn.customer?.tier?.name || 'Walk-in';
      const existing = typeMap.get(type) || { count: 0, value: 0 };
      existing.count += 1;
      existing.value += txn.total.toNumber();
      typeMap.set(type, existing);
    });

    return Array.from(typeMap.entries()).map(([type, data]) => ({
      type,
      count: data.count,
      value: data.value,
    }));
  }

  /**
   * Get Top Customers
   */
  async getTopCustomers(
    limit: number = 10,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const transactions = await this.prisma.salesTransaction.groupBy({
      by: ['customerId'],
      where: {
        status: 'completed',
        customerId: { not: null },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      _sum: {
        total: true,
      },
      _count: {
        customerId: true,
      },
    });

    const customerIds = transactions
      .map((t) => t.customerId)
      .filter((id): id is string => id !== null);
    const customers = await this.prisma.customer.findMany({
      where: {
        id: { in: customerIds },
      },
      include: {
        tier: true,
      },
    });

    const customerMap = new Map(
      customers.map((c) => [c.id, { name: c.name, tier: c.tier?.name || 'N/A' }]),
    );

    const result = transactions
      .map((txn) => {
        const customer = customerMap.get(txn.customerId || '');
        if (!customer) return null;
        return {
          name: customer.name,
          tier: customer.tier,
          orders: txn._count.customerId,
          totalSpent: txn._sum.total?.toNumber() || 0,
          lifetimeValue: txn._sum.total?.toNumber() || 0, // Simplified
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, limit);

    return result;
  }

  /**
   * Get Sales by Cashier
   */
  async getSalesByCashier(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const transactions = await this.prisma.salesTransaction.groupBy({
      by: ['cashierId'],
      where: {
        status: 'completed',
        createdAt: {
          gte: start,
          lte: end,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      _sum: {
        total: true,
      },
      _count: {
        id: true,
      },
    });

    const cashierIds = transactions.map((t) => t.cashierId);
    const cashiers = await this.prisma.user.findMany({
      where: {
        id: { in: cashierIds },
      },
      select: {
        id: true,
        fullName: true,
      },
    });

    const cashierMap = new Map(
      cashiers.map((c) => [c.id, c.fullName || 'Unknown']),
    );

    const result = transactions
      .map((txn) => {
        const totalSales = txn._sum.total?.toNumber() || 0;
        const transactionCount = txn._count.id;
        return {
          name: cashierMap.get(txn.cashierId) || 'Unknown',
          transactions: transactionCount,
          totalSales,
          averageTicket: transactionCount > 0 ? totalSales / transactionCount : 0,
          rank: 0, // Will be set after sorting
        };
      })
      .sort((a, b) => b.totalSales - a.totalSales)
      .map((item, index) => ({ ...item, rank: index + 1 }));

    return result;
  }

  /**
   * Get Inventory KPIs
   */
  async getInventoryKPIs(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const totalSKUsWhere: any = {
      isActive: true,
      deletedAt: null,
    };
    if (branchWhere !== undefined) {
      totalSKUsWhere.productStocks = {
        some: { warehouse: { outletId: branchWhere } },
      };
    }
    const totalSKUs = await this.prisma.product.count({
      where: totalSKUsWhere,
    });

    const stocksWhere: any = {};
    if (branchWhere !== undefined) {
      stocksWhere.warehouse = { outletId: branchWhere };
    }
    const stocks = await this.prisma.productStock.findMany({
      where: stocksWhere,
      include: {
        product: true,
      },
    });

    const totalStockValue = stocks.reduce((sum, stock) => {
      const qty = stock.quantityAvailable.toNumber();
      const cost = stock.product.costPrice.toNumber();
      return sum + qty * cost;
    }, 0);

    const lowStockItems = stocks.filter((stock) => {
      const qty = stock.quantityAvailable.toNumber();
      const minStock = stock.product?.minStock?.toNumber() || 0;
      return qty > 0 && minStock > 0 && qty <= minStock;
    }).length;

    const outOfStockItems = stocks.filter(
      (stock) => stock.quantityAvailable.toNumber() <= 0,
    ).length;

    return {
      totalSKUs,
      totalStockValue,
      lowStockItems,
      outOfStockItems,
    };
  }

  /**
   * Get Stock Status by Branch
   */
  async getStockStatusByBranch(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const stocks = await this.prisma.productStock.findMany({
      where:
        branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : undefined,
      include: {
        warehouse: {
          include: {
            outlet: true,
          },
        },
      },
    });

    const branchMap = new Map<
      string,
      { name: string; available: number; reserved: number; damaged: number }
    >();

    stocks.forEach((stock) => {
      const branchId = stock.warehouse?.outletId;
      const branchObj = stock.warehouse?.outlet;
      if (!branchId || !branchObj) {
        return;
      }

      const existing = branchMap.get(branchId) || {
        name: branchObj.name,
        available: 0,
        reserved: 0,
        damaged: 0,
      };
      existing.available += stock.quantityAvailable.toNumber();
      existing.reserved += stock.quantityReserved.toNumber();
      existing.damaged += stock.quantityDamaged.toNumber();
      branchMap.set(branchId, existing);
    });

    return Array.from(branchMap.values());
  }

  /**
   * Get Stock Movement
   */
  async getStockMovement(
    days: number = 30,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const movements = await this.prisma.stockMovement.findMany({
      where: {
        createdAt: {
          gte: startDate,
        },
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      select: {
        createdAt: true,
        movementType: true,
        quantityChange: true,
      },
    });

    const dateMap = new Map<string, { in: number; out: number }>();

    movements.forEach((movement) => {
      const dateKey = movement.createdAt.toISOString().split('T')[0];
      const existing = dateMap.get(dateKey) || { in: 0, out: 0 };
      const qty = Math.abs(movement.quantityChange.toNumber());
      if (movement.movementType === 'IN') {
        existing.in += qty;
      } else if (movement.movementType === 'OUT') {
        existing.out += qty;
      }
      dateMap.set(dateKey, existing);
    });

    const result: Array<{ date: string; in: number; out: number }> = [];
    for (let i = 0; i < days; i++) {
      const date = new Date(startDate);
      date.setDate(date.getDate() + i);
      const dateKey = date.toISOString().split('T')[0];
      const data = dateMap.get(dateKey) || { in: 0, out: 0 };
      result.push({
        date: dateKey,
        in: data.in,
        out: data.out,
      });
    }

    return result;
  }

  /**
   * Get Top Moving Products
   */
  async getTopMovingProducts(
    days: number = 30,
    limit: number = 10,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const movements = await this.prisma.stockMovement.groupBy({
      by: ['productId', 'movementType'],
      where: {
        createdAt: {
          gte: startDate,
        },
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      _sum: {
        quantityChange: true,
      },
    });

    const productMap = new Map<
      string,
      { in: number; out: number; productName: string; category: string }
    >();

    movements.forEach((movement) => {
      const existing = productMap.get(movement.productId) || {
        in: 0,
        out: 0,
        productName: '',
        category: '',
      };
      const qty = Math.abs(movement._sum.quantityChange?.toNumber() || 0);
      if (movement.movementType === 'IN') {
        existing.in += qty;
      } else if (movement.movementType === 'OUT') {
        existing.out += qty;
      }
      productMap.set(movement.productId, existing);
    });

    const productIds = Array.from(productMap.keys());
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
      },
      include: {
        category: true,
      },
    });

    products.forEach((product) => {
      const data = productMap.get(product.id);
      if (data) {
        data.productName = product.name;
        data.category = product.category?.name || 'Uncategorized';
      }
    });

    return Array.from(productMap.values())
      .map((data) => ({
        product: data.productName,
        category: data.category,
        qtyIn: data.in,
        qtyOut: data.out,
        netChange: data.in - data.out,
        turnover: data.out > 0 ? data.in / data.out : 0,
      }))
      .sort((a, b) => b.qtyOut - a.qtyOut)
      .slice(0, limit);
  }

  /**
   * Get Low Stock Alerts
   */
  async getLowStockAlerts(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const stocks = await this.prisma.productStock.findMany({
      where: {
        quantityAvailable: {
          gt: 0,
        },
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      include: {
        product: true,
      },
    });

    const alerts = stocks
      .filter((stock) => {
        const qty = stock.quantityAvailable.toNumber();
        const minStock = stock.product?.minStock?.toNumber() || 0;
        return qty > 0 && minStock > 0 && qty <= minStock;
      })
      .map((stock) => ({
        product: stock.product.name,
        currentQty: stock.quantityAvailable.toNumber(),
        minStock: stock.product?.minStock?.toNumber() || 0,
        lastOrderDate: stock.updatedAt.toISOString().split('T')[0],
        suggestedQty: (stock.product?.minStock?.toNumber() || 0) * 4, // 4x minStock
      }));

    return alerts;
  }

  /**
   * Get Pending Transfers
   */
  async getPendingTransfers(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const transfers = await this.prisma.stockTransfer.findMany({
      where: {
        status: { in: ['pending', 'approved'] },
        ...(branchWhere !== undefined
          ? {
              OR: [
                { fromWarehouse: { outletId: branchWhere } },
                { toWarehouse: { outletId: branchWhere } },
              ],
            }
          : {}),
      },
      include: {
        fromWarehouse: {
          include: {
            outlet: true,
          },
        },
        toWarehouse: {
          include: {
            outlet: true,
          },
        },
        items: true,
      },
      take: 10,
    });

    return transfers.map((transfer) => ({
      id: transfer.transferNumber,
      from:
        transfer.fromWarehouse?.outlet?.name ??
        transfer.fromWarehouse?.name ??
        transfer.fromWarehouseId,
      to:
        transfer.toWarehouse?.outlet?.name ??
        transfer.toWarehouse?.name ??
        transfer.toWarehouseId,
      items: transfer.items.length,
      status: transfer.status,
    }));
  }

  /**
   * Get Slow Moving Items
   */
  async getSlowMovingItems(
    daysThreshold: number = 90,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const thresholdDate = new Date();
    thresholdDate.setDate(thresholdDate.getDate() - daysThreshold);

    const stocks = await this.prisma.productStock.findMany({
      where: {
        quantityAvailable: {
          gt: 0,
        },
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      include: {
        product: true,
      },
    });

    // Get products with recent OUT movements
    const recentMovements = await this.prisma.stockMovement.findMany({
      where: {
        movementType: 'OUT',
        createdAt: {
          gte: thresholdDate,
        },
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      select: {
        productId: true,
      },
      distinct: ['productId'],
    });

    const recentProductIds = new Set(
      recentMovements.map((m) => m.productId),
    );

    const slowMoving = stocks
      .filter((stock) => !recentProductIds.has(stock.productId))
      .map((stock) => ({
        product: stock.product.name,
        daysNoMovement: daysThreshold,
        stockValue:
          stock.quantityAvailable.toNumber() *
          stock.product.costPrice.toNumber(),
      }));

    return slowMoving;
  }

  /**
   * Get Service KPIs
   */
  async getServiceKPIs(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const activeServices = await this.prisma.serviceOrder.count({
      where: {
        status: { in: ['pending', 'in_progress', 'ready'] },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const completedToday = await this.prisma.serviceOrder.count({
      where: {
        status: { in: ['completed', 'delivered'] },
        completedAt: {
          gte: today,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
    });

    // Calculate average TAT (simplified)
    const completedServices = await this.prisma.serviceOrder.findMany({
      where: {
        status: { in: ['completed', 'delivered'] },
        completedAt: { not: null },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      select: {
        createdAt: true,
        completedAt: true,
      },
      take: 100,
    });

    const totalDays = completedServices.reduce((sum, service) => {
      if (service.completedAt && service.createdAt) {
        const days =
          (service.completedAt.getTime() - service.createdAt.getTime()) /
          (1000 * 60 * 60 * 24);
        return sum + days;
      }
      return sum;
    }, 0);

    const averageTAT =
      completedServices.length > 0 ? totalDays / completedServices.length : 0;

    // Customer rating (placeholder - would need rating system)
    const customerRating = 4.6;

    return {
      activeServices,
      completedToday,
      averageTAT,
      customerRating,
    };
  }

  /**
   * Get Service Pipeline
   */
  async getServicePipeline(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const statusCounts = await this.prisma.serviceOrder.groupBy({
      by: ['status'],
      where:
        branchWhere !== undefined ? { branchId: branchWhere } : undefined,
      _count: {
        id: true,
      },
    });

    const statusMap: Record<string, string> = {
      pending: 'Pending',
      diagnosed: 'Diagnosed',
      in_progress: 'In Progress',
      qc: 'QC',
      completed: 'Completed',
      delivered: 'Delivered',
    };

    return statusCounts.map((item) => ({
      stage: statusMap[item.status] || item.status,
      count: item._count.id,
    }));
  }

  /**
   * Get Service Types Distribution
   */
  async getServiceTypesDistribution(
    startDate?: string,
    endDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const start = startDate ? new Date(startDate) : new Date();
    start.setDate(start.getDate() - 30);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const services = await this.prisma.serviceOrder.findMany({
      where: {
        status: { in: ['completed', 'delivered'] },
        createdAt: {
          gte: start,
          lte: end,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        serviceType: true,
      },
    });

    const typeMap = new Map<string, { count: number; revenue: number }>();
    services.forEach((service) => {
      const typeName = service.serviceType?.name || 'Other';
      const existing = typeMap.get(typeName) || { count: 0, revenue: 0 };
      existing.count += 1;
      existing.revenue += service.totalPrice?.toNumber() || 0;
      typeMap.set(typeName, existing);
    });

    return Array.from(typeMap.entries()).map(([type, data]) => ({
      type,
      count: data.count,
      revenue: data.revenue,
    }));
  }

  /**
   * Get Workload by Technician
   */
  async getWorkloadByTechnician(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const services = await this.prisma.serviceOrder.groupBy({
      by: ['assignedTechnicianId'],
      where: {
        status: { in: ['pending', 'in_progress', 'ready'] },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      _count: {
        id: true,
      },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - 7);

    const technicianIds = services
      .map((s) => s.assignedTechnicianId)
      .filter((id): id is string => id !== null);

    const technicians = await this.prisma.user.findMany({
      where: {
        id: { in: technicianIds },
      },
      select: {
        id: true,
        fullName: true,
      },
    });

    const technicianMap = new Map(
      technicians.map((t) => [t.id, t.fullName || 'Unknown']),
    );

    const result = await Promise.all(
      services.map(async (service) => {
        const active = service._count.id;
        const completedToday = await this.prisma.serviceOrder.count({
          where: {
            assignedTechnicianId: service.assignedTechnicianId,
            status: { in: ['completed', 'delivered'] },
            completedAt: {
              gte: today,
            },
            ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
          },
        });
        const completedWeek = await this.prisma.serviceOrder.count({
          where: {
            assignedTechnicianId: service.assignedTechnicianId,
            status: { in: ['completed', 'delivered'] },
            completedAt: {
              gte: weekStart,
            },
            ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
          },
        });
        const capacity = Math.min(100, (active / 10) * 100); // Simplified

        return {
          name: technicianMap.get(service.assignedTechnicianId || '') || 'Unknown',
          active,
          completedToday,
          completedWeek,
          capacity,
        };
      }),
    );

    return result;
  }

  /**
   * Get Performance Metrics
   */
  async getPerformanceMetrics(
    days: number = 30,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const services = await this.prisma.serviceOrder.groupBy({
      by: ['assignedTechnicianId'],
      where: {
        status: { in: ['completed', 'delivered'] },
        completedAt: {
          gte: startDate,
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      _count: {
        id: true,
      },
    });

    const technicianIds = services
      .map((s) => s.assignedTechnicianId)
      .filter((id): id is string => id !== null);

    const technicians = await this.prisma.user.findMany({
      where: {
        id: { in: technicianIds },
      },
      select: {
        id: true,
        fullName: true,
      },
    });

    const technicianMap = new Map(
      technicians.map((t) => [t.id, t.fullName || 'Unknown']),
    );

    const result = await Promise.all(
      services.map(async (service) => {
        const completed = service._count.id;
        // Calculate average TAT
        const completedServices = await this.prisma.serviceOrder.findMany({
          where: {
            assignedTechnicianId: service.assignedTechnicianId,
            status: { in: ['completed', 'delivered'] },
            completedAt: {
              gte: startDate,
            },
            ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
          },
          select: {
            createdAt: true,
            completedAt: true,
          },
        });

        const totalDays = completedServices.reduce((sum, s) => {
          if (s.completedAt && s.createdAt) {
            return (
              sum +
              (s.completedAt.getTime() - s.createdAt.getTime()) /
                (1000 * 60 * 60 * 24)
            );
          }
          return sum;
        }, 0);

        const averageTAT =
          completedServices.length > 0 ? totalDays / completedServices.length : 0;

        // Rating placeholder
        const rating = 4.5;

        return {
          name: technicianMap.get(service.assignedTechnicianId || '') || 'Unknown',
          completed,
          averageTAT,
          rating,
          rank: 0, // Will be set after sorting
        };
      }),
    );

    return result
      .sort((a, b) => b.completed - a.completed)
      .map((item, index) => ({ ...item, rank: index + 1 }));
  }

  /**
   * Get Overdue Services
   */
  async getOverdueServices(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const services = await this.prisma.serviceOrder.findMany({
      where: {
        status: { in: ['pending', 'in_progress'] },
        slaDueDate: {
          lt: new Date(),
        },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        assignedTechnician: {
          select: {
            fullName: true,
          },
        },
      },
      take: 10,
    });

    return services.map((service) => {
      const daysOverdue = service.slaDueDate
        ? Math.floor(
            (new Date().getTime() - service.slaDueDate.getTime()) /
              (1000 * 60 * 60 * 24),
          )
        : 0;

      return {
        serviceNumber: service.serviceNumber,
        customer: service.customerName,
        device: service.deviceUnit,
        daysOverdue,
        assignedTo: service.assignedTechnician?.fullName || 'Unassigned',
        priority: daysOverdue > 3 ? 'high' : daysOverdue > 1 ? 'medium' : 'low',
      };
    });
  }

  /**
   * Get Most Used Parts
   */
  async getMostUsedParts(
    days: number = 30,
    limit: number = 10,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const partsUsed = await this.prisma.servicePartsUsed.groupBy({
      by: ['productId'],
      where: {
        createdAt: {
          gte: startDate,
        },
        ...(branchWhere !== undefined
          ? { serviceOrder: { branchId: branchWhere } }
          : {}),
      },
      _sum: {
        quantity: true,
      },
    });

    const productIds = partsUsed.map((p) => p.productId);
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
      },
    });

    const productMap = new Map(products.map((p) => [p.id, p.name]));

    const stocks = await this.prisma.productStock.findMany({
      where: {
        productId: { in: productIds },
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      select: {
        productId: true,
        quantityAvailable: true,
        product: {
          select: {
            minStock: true,
          },
        },
      },
    });

    const stockMap = new Map(
      stocks.map((s) => [
        s.productId,
        {
          qty: s.quantityAvailable.toNumber(),
          minStock: s.product?.minStock?.toNumber() || 0,
        },
      ]),
    );

    return partsUsed
      .map((part) => {
        const qty = part._sum.quantity?.toNumber() || 0;
        const stock = stockMap.get(part.productId);
        let stockStatus = 'in-stock';
        if (stock) {
          if (stock.qty <= 0) {
            stockStatus = 'out-of-stock';
          } else if (stock.minStock > 0 && stock.qty <= stock.minStock) {
            stockStatus = 'low';
          }
        }

        return {
          part: productMap.get(part.productId) || 'Unknown',
          qtyUsed: qty,
          stockStatus,
        };
      })
      .sort((a, b) => b.qtyUsed - a.qtyUsed)
      .slice(0, limit);
  }

  /**
   * Get SLA Compliance
   */
  async getSLACompliance(branchFilter?: BranchFilter | string) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const totalServices = await this.prisma.serviceOrder.count({
      where: {
        status: { in: ['completed', 'delivered'] },
        slaDueDate: { not: null },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
    });

    // Get all completed services with SLA dates
    const allCompleted = await this.prisma.serviceOrder.findMany({
      where: {
        status: { in: ['completed', 'delivered'] },
        slaDueDate: { not: null },
        completedAt: { not: null },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      select: {
        completedAt: true,
        slaDueDate: true,
      },
    });

    const onTimeServices = allCompleted.filter((service) => {
      if (!service.completedAt || !service.slaDueDate) return false;
      return service.completedAt <= service.slaDueDate;
    }).length;

    const compliance =
      totalServices > 0 ? (onTimeServices / totalServices) * 100 : 0;

    return compliance;
  }

  /**
   * Create Custom Graph (stores graph config, not data)
   */
  async createCustomGraph(data: {
    title: string;
    chartType: string;
    tableName: string;
    dataFields: string[];
    groupBy?: string;
  }) {
    // For now, just return the graph config with an ID
    // In a full implementation, you'd store this in a database
    return {
      id: `graph_${Date.now()}`,
      ...data,
      createdAt: new Date(),
    };
  }

  /**
   * Get Custom Graph Data
   * Dynamically queries the database based on user-selected fields
   */
  async getCustomGraphData(
    tableName: string,
    dataFields: string,
    groupBy?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const bf = this.normalizeBranchFilter(branchFilter);
    const branchWhere = toPrismaBranchWhere(bf);
    const fields = dataFields.split(',').filter((f) => f.trim());
    if (fields.length === 0) {
      throw new Error('At least one data field is required');
    }
    // Map table names to Prisma models
    const tableMap: Record<string, any> = {
      sales_transactions: this.prisma.salesTransaction,
      service_orders: this.prisma.serviceOrder,
      products: this.prisma.product,
      customers: this.prisma.customer,
    };

    const model = tableMap[tableName];
    if (!model) {
      throw new Error(`Unknown table: ${tableName}`);
    }

    // Build where clause
    const where: any = {};
    if (
      branchWhere !== undefined &&
      (tableName === 'sales_transactions' || tableName === 'service_orders')
    ) {
      where.branchId = branchWhere;
    }
    if (!bf.all) {
      if (tableName === 'products') {
        where.productStocks = {
          some: { warehouse: { outletId: branchWhere } },
        };
      }
      if (tableName === 'customers') {
        where.OR = [
          { preferredBranchId: branchWhere },
          { linkedBranchId: branchWhere },
          { transactions: { some: { branchId: branchWhere } } },
          { serviceOrders: { some: { branchId: branchWhere } } },
        ];
      }
    }

    // Get raw data
    const records = await model.findMany({
      where,
      take: 1000, // Limit to prevent performance issues
    });

    // Separate number and string/date fields
    const numberFields: string[] = [];
    const stringFields: string[] = [];

    // We need to check field types - for now, assume fields ending with _price, _cost, _amount, _total are numbers
    // and fields ending with _at, _date, or containing 'type', 'status', 'name' are strings
    fields.forEach((field) => {
      if (
        field.includes('price') ||
        field.includes('cost') ||
        field.includes('amount') ||
        field.includes('total') ||
        field.includes('quantity') ||
        field.includes('qty')
      ) {
        numberFields.push(field);
      } else {
        stringFields.push(field);
      }
    });

    // Transform data based on groupBy
    if (groupBy) {
      const grouped = new Map<string, Record<string, number>>();

      records.forEach((record: any) => {
        const key = record[groupBy] || 'Unknown';
        const groupData = grouped.get(key) || {};

        numberFields.forEach((field) => {
          const value = record[field];
          const numValue =
            typeof value === 'object' && value?.toNumber
              ? value.toNumber()
              : typeof value === 'number'
                ? value
                : 0;
          groupData[field] = (groupData[field] || 0) + numValue;
        });

        grouped.set(key, groupData);
      });

      return Array.from(grouped.entries()).map(([key, values]) => ({
        [groupBy]: key,
        ...values,
      }));
    } else {
      // Aggregate by first string/date field, or create label
      const labelField = stringFields[0] || 'label';
      const aggregated = new Map<string, Record<string, number>>();

      records.forEach((record: any) => {
        let key: string;
        if (labelField === 'label') {
          // Create a label from first available string field or use index
          key = stringFields.length > 0
            ? String(record[stringFields[0]] || 'Unknown')
            : `Item ${aggregated.size + 1}`;
        } else {
          // For date fields, group by date
          if (labelField.includes('_at') || labelField.includes('date')) {
            key = record[labelField]
              ? new Date(record[labelField]).toISOString().split('T')[0]
              : 'Unknown';
          } else {
            key = String(record[labelField] || 'Unknown');
          }
        }

        const groupData = aggregated.get(key) || {};

        numberFields.forEach((field) => {
          const value = record[field];
          const numValue =
            typeof value === 'object' && value?.toNumber
              ? value.toNumber()
              : typeof value === 'number'
                ? value
                : 0;
          groupData[field] = (groupData[field] || 0) + numValue;
        });

        aggregated.set(key, groupData);
      });

      return Array.from(aggregated.entries())
        .map(([key, values]) => ({
          [labelField]: key,
          ...values,
        }))
        .sort((a, b) => {
          // Try to sort by date if possible
          const aDate = new Date(a[labelField]);
          const bDate = new Date(b[labelField]);
          if (!isNaN(aDate.getTime()) && !isNaN(bDate.getTime())) {
            return aDate.getTime() - bDate.getTime();
          }
          return String(a[labelField]).localeCompare(String(b[labelField]));
        });
    }
  }

  /**
   * Delete Custom Graph
   */
  async deleteCustomGraph(id: string) {
    // In a full implementation, you'd delete from database
    return { success: true, id };
  }
}

