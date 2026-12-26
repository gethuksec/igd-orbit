import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { TransferStockController } from './transfer-stock.controller';
import { TransferStockService } from './transfer-stock.service';

describe('TransferStockController', () => {
  let controller: TransferStockController;
  let service: {
    create: jest.Mock;
    findAll: jest.Mock;
    findById: jest.Mock;
    findWarehouses: jest.Mock;
    searchProducts: jest.Mock;
  };
  const req = { user: { id: 'user-42', roles: ['OWNER'] } };

  beforeEach(async () => {
    service = {
      create: jest.fn().mockResolvedValue({ id: 'transfer-1' }),
      findAll: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      findById: jest.fn().mockResolvedValue({ id: 'transfer-1' }),
      findWarehouses: jest.fn().mockResolvedValue([]),
      searchProducts: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TransferStockController],
      providers: [
        { provide: TransferStockService, useValue: service },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<TransferStockController>(TransferStockController);
  });

  it('passes req.user.id to the service on create', async () => {
    const dto = {
      outletId: 'outlet-a',
      warehouseId: 'wh-a',
      toWarehouseId: 'wh-a2',
      items: [{ productId: 'prod-1', quantity: 2 }],
    };
    await controller.create(dto as any, req);
    expect(service.create).toHaveBeenCalledWith(dto, 'user-42', req);
  });

  it('forwards pagination/filter queries to findAll', async () => {
    await controller.findAll({
      page: '2',
      limit: '10',
      outletId: 'outlet-a',
      transferType: 'mutasi',
    }, req);
    expect(service.findAll).toHaveBeenCalledWith({
      page: 2,
      limit: 10,
      outletId: 'outlet-a',
      branchIds: undefined,
      warehouseId: undefined,
      transferType: 'mutasi',
    }, req);
  });

  it('forwards outletId to findWarehouses', async () => {
    await controller.warehouses('outlet-a', req);
    expect(service.findWarehouses).toHaveBeenCalledWith('outlet-a', req);
  });

  it('forwards q/limit/warehouseId to searchProducts', async () => {
    await controller.products('iphone', '20', 'wh-a', req);
    expect(service.searchProducts).toHaveBeenCalledWith('iphone', 20, 'wh-a', req);
  });

  it('forwards id to findById', async () => {
    await controller.findById('transfer-1', req);
    expect(service.findById).toHaveBeenCalledWith('transfer-1', req);
  });
});
