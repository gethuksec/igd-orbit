import { ForbiddenException } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { PERMISSIONS_KEY, ROLES_KEY } from '../../shared/decorators';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RolesGuard,
} from '../../shared/guards';

describe('DashboardController permissions and branch scoping', () => {
  let controller: DashboardController;
  let service: Record<string, jest.Mock>;

  const serviceMethodNames = [
    'getKPIs',
    'getRevenueTrend',
    'getSalesByCategory',
    'getTopProducts',
    'getBranchPerformance',
    'getRecentTransactions',
    'getPendingApprovals',
    'getSalesKPIs',
    'getHourlySales',
    'getDailySales',
    'getSalesByPaymentMethod',
    'getSalesByCustomerType',
    'getTopCustomers',
    'getSalesByCashier',
    'getInventoryKPIs',
    'getStockStatusByBranch',
    'getStockMovement',
    'getTopMovingProducts',
    'getLowStockAlerts',
    'getPendingTransfers',
    'getSlowMovingItems',
    'getServiceKPIs',
    'getServicePipeline',
    'getServiceTypesDistribution',
    'getWorkloadByTechnician',
    'getPerformanceMetrics',
    'getOverdueServices',
    'getMostUsedParts',
    'getSLACompliance',
    'createCustomGraph',
    'getCustomGraphData',
    'deleteCustomGraph',
  ];

  const executiveMethods = [
    'getKPIs',
    'getRevenueTrend',
    'getSalesByCategory',
    'getTopProducts',
    'getBranchPerformance',
    'getRecentTransactions',
    'getPendingApprovals',
    'createCustomGraph',
    'getCustomGraphData',
    'deleteCustomGraph',
  ];

  const salesMethods = [
    'getSalesKPIs',
    'getHourlySales',
    'getDailySales',
    'getSalesByPaymentMethod',
    'getSalesByCustomerType',
    'getTopCustomers',
    'getSalesByCashier',
  ];

  const inventoryMethods = [
    'getInventoryKPIs',
    'getStockStatusByBranch',
    'getStockMovement',
    'getTopMovingProducts',
    'getLowStockAlerts',
    'getPendingTransfers',
    'getSlowMovingItems',
  ];

  const serviceMethods = [
    'getServiceKPIs',
    'getServicePipeline',
    'getServiceTypesDistribution',
    'getWorkloadByTechnician',
    'getPerformanceMetrics',
    'getOverdueServices',
    'getMostUsedParts',
    'getSLACompliance',
  ];

  const staffUser = {
    id: 'user-1',
    roles: ['MGR'],
    branchIds: ['b1'],
    permissions: ['dashboard.view'],
  };
  const makeReq = (user: any = staffUser) => ({ user }) as any;

  beforeEach(() => {
    service = {};
    serviceMethodNames.forEach((name) => {
      service[name] = jest.fn().mockResolvedValue([]);
    });
    controller = new DashboardController(
      service as unknown as DashboardService,
    );
  });

  describe('guard and permission metadata', () => {
    it('uses PermissionsGuard instead of RolesGuard', () => {
      const guards = Reflect.getMetadata(
        '__guards__',
        DashboardController,
      ) as unknown[];
      expect(guards).toEqual(
        expect.arrayContaining([JwtAuthGuard, PermissionsGuard]),
      );
      expect(guards).not.toContain(RolesGuard);
    });

    it.each(executiveMethods)(
      'sets executive permissions and zero roles on %s',
      (method) => {
        const handler = (controller as any)[method];
        expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([
          'dashboard.view',
          'dashboard.*.view',
        ]);
        expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
      },
    );

    it.each(salesMethods)(
      'sets sales permissions and zero roles on %s',
      (method) => {
        const handler = (controller as any)[method];
        expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([
          'dashboard.sales.view',
          'dashboard.view',
          'dashboard.*.view',
        ]);
        expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
      },
    );

    it.each(inventoryMethods)(
      'sets inventory permissions and zero roles on %s',
      (method) => {
        const handler = (controller as any)[method];
        expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([
          'dashboard.inventory.view',
          'dashboard.view',
          'dashboard.*.view',
        ]);
        expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
      },
    );

    it.each(serviceMethods)(
      'sets service permissions and zero roles on %s',
      (method) => {
        const handler = (controller as any)[method];
        expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([
          'dashboard.service.view',
          'dashboard.view',
          'dashboard.*.view',
        ]);
        expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
      },
    );
  });

  describe('branch scoping', () => {
    it('passes branchIds filter to executive service methods when branchId is omitted', async () => {
      await controller.getKPIs(makeReq());
      expect(service.getKPIs).toHaveBeenCalledWith(undefined, undefined, {
        branchIds: ['b1'],
        all: false,
      });
    });

    it('passes branchIds filter to sales service methods when branchId is omitted', async () => {
      await controller.getSalesKPIs(makeReq());
      expect(service.getSalesKPIs).toHaveBeenCalledWith(undefined, undefined, {
        branchIds: ['b1'],
        all: false,
      });
    });

    it('passes branchIds filter to inventory service methods when branchId is omitted', async () => {
      await controller.getInventoryKPIs(makeReq());
      expect(service.getInventoryKPIs).toHaveBeenCalledWith({
        branchIds: ['b1'],
        all: false,
      });
    });

    it('passes branchIds filter to service dashboard methods when branchId is omitted', async () => {
      await controller.getServiceKPIs(makeReq());
      expect(service.getServiceKPIs).toHaveBeenCalledWith({
        branchIds: ['b1'],
        all: false,
      });
    });

    it('passes branchIds filter to custom graph data when branchId is omitted', async () => {
      await controller.getCustomGraphData(
        makeReq(),
        'sales_transactions',
        'total',
      );
      expect(service.getCustomGraphData).toHaveBeenCalledWith(
        'sales_transactions',
        'total',
        undefined,
        { branchIds: ['b1'], all: false },
      );
    });

    it('throws ForbiddenException when requesting a branch outside the active contract', async () => {
      await expect(
        controller.getKPIs(makeReq(), undefined, undefined, 'b2'),
      ).rejects.toThrow(ForbiddenException);
      expect(service.getKPIs).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when a non-global user has empty branchIds', async () => {
      await expect(
        controller.getKPIs(makeReq({ ...staffUser, branchIds: [] })),
      ).rejects.toThrow(ForbiddenException);
      expect(service.getKPIs).not.toHaveBeenCalled();
    });
  });
});
