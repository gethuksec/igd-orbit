import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { WarehousesService } from './warehouses.service';

/**
 * Avalon transfer + per-avalon capacity (IGDERP-344).
 */
describe('WarehousesService — avalon transfer + capacity (IGDERP-344)', () => {
  let service: WarehousesService;
  let prisma: any;

  const centralGood = { id: 'wh-good', type: 'GOOD', scope: 'SYSTEM', isActive: true };
  const outletWh = { id: 'wh-out', type: 'GOOD', scope: 'OUTLET', outletId: 'br-1', isActive: true };

  const srcAvalon = (over: any = {}) => ({
    id: 'rA',
    code: 'ACCA00001',
    warehouseId: 'wh-good',
    prefix: 'ACCA',
    seq: 1,
    capacity: 30,
    quantity: new Decimal(10),
    categoryId: 'c1',
    productGradeId: 'g1',
    isMarkedFull: false,
    ...over,
  });
  const dstAvalon = (over: any = {}) => ({
    id: 'rB',
    code: 'ACCA00002',
    warehouseId: 'wh-good',
    prefix: 'ACCA',
    seq: 2,
    capacity: 30,
    quantity: new Decimal(5),
    categoryId: 'c1',
    productGradeId: 'g1',
    isMarkedFull: false,
    ...over,
  });

  beforeEach(async () => {
    const stocks: Record<string, any> = {};
    const racks: Record<string, any> = {};
    prisma = {
      stocks,
      racks,
      warehouse: { findUnique: jest.fn().mockResolvedValue(centralGood), findFirst: jest.fn() },
      rack: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => (racks[where.id] ? { ...racks[where.id] } : null)),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `r-${data.code}`, ...data };
          racks[row.id] = row;
          return { ...row };
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          Object.assign(racks[where.id], data);
          return { ...racks[where.id] };
        }),
      },
      rackStock: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = `${where.rackId_productId.rackId}:${where.rackId_productId.productId}`;
          return stocks[key] ?? null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `rs-${data.rackId}-${data.productId}`, ...data };
          stocks[`${data.rackId}:${data.productId}`] = row;
          return row;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = Object.values(stocks).find((s: any) => s.id === where.id) as any;
          Object.assign(row, data);
          return row;
        }),
        delete: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = Object.keys(stocks).find((k) => stocks[k].id === where.id)!;
          delete stocks[key];
          return { id: where.id };
        }),
      },
      rackSetting: { findUnique: jest.fn().mockResolvedValue({ defaultCapacity: 30 }) },
      physicalRack: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: `pr-${data.code}`, ...data })),
        update: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(prisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [WarehousesService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(WarehousesService);
  });

  function seedTransfer() {
    prisma.racks['rA'] = srcAvalon();
    prisma.racks['rB'] = dstAvalon();
    prisma.stocks['rA:sku2'] = { id: 's1', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) };
    prisma.stocks['rB:sku2'] = { id: 's2', rackId: 'rB', productId: 'sku2', quantity: new Decimal(5) };
  }

  it('moves stock between same kategori+grade avalons', async () => {
    seedTransfer();
    const out = await service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 4, destRackId: 'rB' });
    expect(out).toMatchObject({ productId: 'sku2', quantity: 4 });
    expect(out.source).toMatchObject({ id: 'rA', filled: 6 });
    expect(out.dest).toMatchObject({ id: 'rB', filled: 9 });
    expect(Number(prisma.stocks['rA:sku2'].quantity)).toBe(6);
    expect(Number(prisma.stocks['rB:sku2'].quantity)).toBe(9);
  });

  it('deletes the emptied source row on full move', async () => {
    seedTransfer();
    await service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 10, destRackId: 'rB' });
    expect(prisma.stocks['rA:sku2']).toBeUndefined();
    expect(prisma.rackStock.delete).toHaveBeenCalledWith({ where: { id: 's1' } });
  });

  it('rejects different kategori+grade destinations', async () => {
    seedTransfer();
    prisma.racks['rB'] = dstAvalon({ categoryId: 'c2' });
    await expect(
      service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 2, destRackId: 'rB' }),
    ).rejects.toThrow('kategori+grade yang sama');
  });

  it('rejects insufficient source stock', async () => {
    seedTransfer();
    await expect(
      service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 99, destRackId: 'rB' }),
    ).rejects.toThrow('tidak mencukupi');
  });

  it('rejects marked-full and over-capacity destinations', async () => {
    seedTransfer();
    prisma.racks['rB'] = dstAvalon({ isMarkedFull: true });
    await expect(
      service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 2, destRackId: 'rB' }),
    ).rejects.toThrow('ditandai penuh');

    prisma.racks['rB'] = dstAvalon({ quantity: new Decimal(28) });
    prisma.stocks['rB:sku2'] = { id: 's2', rackId: 'rB', productId: 'sku2', quantity: new Decimal(28) };
    await expect(
      service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 5, destRackId: 'rB' }),
    ).rejects.toThrow('melebihi kapasitas');
  });

  it('rejects same source/dest and unknown avalons', async () => {
    seedTransfer();
    await expect(
      service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 1, destRackId: 'rA' }),
    ).rejects.toThrow('harus berbeda');
    await expect(
      service.transferAvalonStock('wh-good', 'nope', { productId: 'sku2', quantity: 1, destRackId: 'rB' }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 1, destRackId: 'nope' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects outlet warehouses', async () => {
    prisma.warehouse.findUnique.mockResolvedValue(outletWh);
    await expect(
      service.transferAvalonStock('wh-out', 'rA', { productId: 'sku2', quantity: 1, destRackId: 'rB' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates a fresh avalon on createNew (same prefix/side, linked slot)', async () => {
    seedTransfer();
    prisma.rack.findMany.mockResolvedValue([{ code: 'ACCA00001' }]);
    const out = await service.transferAvalonStock('wh-good', 'rA', { productId: 'sku2', quantity: 4, createNew: true });
    expect(out.dest.code).toBe('ACCA00002');
    expect(out.dest.filled).toBe(4);
    expect(out.source.filled).toBe(6);
    expect(prisma.rack.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ prefix: 'ACCA', categoryId: 'c1', productGradeId: 'g1', physicalRackId: 'pr-RAK-G0001' }),
      }),
    );
    expect(prisma.physicalRack.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ code: 'RAK-G0001' }) }),
    );
  });

  it('creates a fresh -M avalon on createNew inside a marketplace warehouse (IGDERP-340)', async () => {
    prisma.warehouse.findUnique.mockResolvedValue({ ...centralGood, id: 'wh-m', isMarketplace: true });
    prisma.racks['rA'] = srcAvalon({ id: 'rA', warehouseId: 'wh-m' });
    prisma.stocks['rA:sku2'] = { id: 's1', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) };
    prisma.rack.findMany.mockResolvedValue([{ code: 'ACCA00001' }]);
    const out = await service.transferAvalonStock('wh-m', 'rA', { productId: 'sku2', quantity: 4, createNew: true });
    expect(out.dest.code).toBe('ACCA00002-M');
    expect(out.dest.filled).toBe(4);
    expect(prisma.physicalRack.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ code: 'RAK-M0001' }) }),
    );
  });

  it('edits per-avalon capacity within 1..30 and never below fill', async () => {
    prisma.rack.findFirst.mockResolvedValue(srcAvalon());
    prisma.rack.update.mockImplementation(async ({ data }: any) => ({ ...srcAvalon(), ...data }));
    await expect(service.setAvalonCapacity('wh-good', 'rA', 25)).resolves.toMatchObject({ capacity: 25 });
    await expect(service.setAvalonCapacity('wh-good', 'rA', 31)).rejects.toThrow(BadRequestException);
    await expect(service.setAvalonCapacity('wh-good', 'rA', 5)).rejects.toThrow('di bawah isi');
  });

  it('404s capacity edit for unknown avalons', async () => {
    prisma.rack.findFirst.mockResolvedValue(null);
    await expect(service.setAvalonCapacity('wh-good', 'nope', 20)).rejects.toThrow(NotFoundException);
  });
});
