import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { StockInController } from './stock-in.controller';
import { StockInService } from './stock-in.service';

describe('StockInController', () => {
  let controller: StockInController;
  let service: { create: jest.Mock; findAll: jest.Mock; findById: jest.Mock; findGoodWarehouses: jest.Mock; searchProducts: jest.Mock; getTiers: jest.Mock };
  const req = { user: { id: 'user-42', roles: ['OWNER'] } };

  beforeEach(async () => {
    service = {
      create: jest.fn().mockResolvedValue({ id: 'stockin-1' }),
      findAll: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      findById: jest.fn().mockResolvedValue({ id: 'stockin-1' }),
      findGoodWarehouses: jest.fn().mockResolvedValue([]),
      searchProducts: jest.fn().mockResolvedValue([]),
      getTiers: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StockInController],
      providers: [
        { provide: StockInService, useValue: service },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<StockInController>(StockInController);
  });

  it('passes req.user.id to the service on create', async () => {
    const dto = {
      outletId: 'outlet-1',
      warehouseId: 'wh-1',
      reason: 'Stok awal',
      items: [{ productId: 'prod-1', quantity: 2 }],
    };
    await controller.create(dto as any, req);
    expect(service.create).toHaveBeenCalledWith(dto, 'user-42', req);
  });

  it('forwards pagination/filter queries to findAll', async () => {
    await controller.findAll({
      page: '2',
      limit: '10',
      outletId: 'outlet-1',
      startDate: '2026-08-01',
    }, req);
    expect(service.findAll).toHaveBeenCalledWith({
      page: 2,
      limit: 10,
      outletId: 'outlet-1',
      branchIds: undefined,
      warehouseId: undefined,
      supplierId: undefined,
      operator: undefined,
      startDate: '2026-08-01',
      endDate: undefined,
    }, req);
  });

  it('forwards operator query to findAll', async () => {
    await controller.findAll({ operator: 'budi' }, req);
    expect(service.findAll).toHaveBeenCalledWith(expect.objectContaining({ operator: 'budi' }), req);
  });

  it('forwards outletId to findGoodWarehouses and q/limit to searchProducts', async () => {
    await controller.warehouses('outlet-1', req);
    expect(service.findGoodWarehouses).toHaveBeenCalledWith('outlet-1', req);

    await controller.products('iphone', '20', req);
    expect(service.searchProducts).toHaveBeenCalledWith('iphone', 20);
  });

  it('forwards id to findById and calls getTiers', async () => {
    await controller.findById('stockin-1', req);
    expect(service.findById).toHaveBeenCalledWith('stockin-1', req);

    await controller.tiers(req);
    expect(service.getTiers).toHaveBeenCalled();
  });
});
