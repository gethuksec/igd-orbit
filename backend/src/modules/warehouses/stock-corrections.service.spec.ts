import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { StockCorrectionsService } from './stock-corrections.service';

/**
 * Per-avalon stock corrections with approval (IGDERP-339).
 */
describe('StockCorrectionsService (IGDERP-339)', () => {
  let service: StockCorrectionsService;
  let prisma: any;
  let racks: Record<string, any>;
  let stocks: Record<string, any>;
  let pstocks: Record<string, any>;
  let corrections: Record<string, any>;

  const central = { id: 'wh-good', type: 'GOOD', scope: 'SYSTEM', outletId: null, isActive: true };
  const badWh = { id: 'wh-bad', type: 'BAD', scope: 'SYSTEM', outletId: null, isActive: true };
  const avalon = (over: any = {}) => ({
    id: 'rA',
    code: 'ACCA00001',
    warehouseId: 'wh-good',
    prefix: 'ACCA',
    seq: 1,
    capacity: 30,
    quantity: new Decimal(10),
    categoryId: 'c1',
    productGradeId: 'g1',
    ...over,
  });
  const prod = { id: 'p1', name: 'Accu', categoryId: 'c1', grade: 'A', gradeId: 'g1' };

  beforeEach(async () => {
    racks = {};
    stocks = {};
    pstocks = {};
    corrections = {};
    let corrSeq = 0;
    prisma = {
      warehouse: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) =>
          where.id === 'wh-good' ? { ...central } : where.id === 'wh-bad' ? { ...badWh } : null,
        ),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          const ids: string[] = where?.id?.in ?? [];
          return ids.map((id) =>
            id === 'wh-good'
              ? { id, name: 'Central Good' }
              : id === 'wh-bad'
                ? { id, name: 'Central Bad' }
                : { id, name: id },
          );
        }),
        findFirst: jest.fn().mockImplementation(async ({ where, orderBy }: any) => {
          if (orderBy && where?.type === 'BAD') return { ...badWh };
          return null;
        }),
      },
      rack: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) =>
          racks[where.id] && racks[where.id].warehouseId === where.warehouseId ? { ...racks[where.id] } : null,
        ),
        findMany: jest.fn().mockImplementation(async () => Object.values(racks).map((r: any) => ({ ...r }))),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `r-${data.code}`, ...data };
          racks[row.id] = row;
          return { ...row };
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          Object.assign(racks[where.id], data.quantity !== undefined ? { quantity: data.quantity } : data);
          return { ...racks[where.id] };
        }),
      },
      rackStock: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = `${where.rackId_productId.rackId}:${where.rackId_productId.productId}`;
          return stocks[key] ? { ...stocks[key] } : null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `rs-${data.rackId}-${data.productId}`, ...data };
          stocks[`${data.rackId}:${data.productId}`] = row;
          return { ...row };
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = Object.values(stocks).find((s: any) => s.id === where.id) as any;
          Object.assign(row, data);
          return { ...row };
        }),
        delete: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = Object.keys(stocks).find((k) => (stocks[k] as any).id === where.id)!;
          delete stocks[key];
          return { id: where.id };
        }),
      },
      rackSetting: {
        upsert: jest.fn().mockResolvedValue({ id: 'global', defaultCapacity: 30, correctionThreshold: 5 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'global', defaultCapacity: 30, correctionThreshold: 5 }),
      },
      productStock: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = `${where.productId_warehouseId.productId}:${where.productId_warehouseId.warehouseId}`;
          return pstocks[key] ? { ...pstocks[key] } : null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `ps-${data.productId}-${data.warehouseId}`, ...data };
          pstocks[`${data.productId}:${data.warehouseId}`] = row;
          return { ...row };
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = Object.values(pstocks).find((s: any) => s.id === where.id) as any;
          Object.assign(row, data);
          return { ...row };
        }),
      },
      stockMovement: { create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'm1', ...data })) },
      stockCorrection: {
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          corrSeq += 1;
          const row = { id: `corr-${corrSeq}`, createdAt: new Date(), updatedAt: new Date(), ...data };
          corrections[row.id] = row;
          return { ...row };
        }),
        findUnique: jest.fn().mockImplementation(async ({ where }: any) =>
          corrections[where.id] ? { ...corrections[where.id] } : null,
        ),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          Object.assign(corrections[where.id], data);
          return { ...corrections[where.id] };
        }),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      product: {
        findUnique: jest.fn().mockResolvedValue({ ...prod }),
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', name: 'Accu' }]),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }) },
      productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }) },
      physicalRack: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: `pr-${data.code}`, ...data })),
        update: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(prisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [StockCorrectionsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<StockCorrectionsService>(StockCorrectionsService);
  });

  function seedAvalon(qty = 10) {
    racks['rA'] = avalon({ quantity: new Decimal(qty) });
    stocks['rA:p1'] = { id: 's1', rackId: 'rA', productId: 'p1', quantity: new Decimal(qty) };
    pstocks['p1:wh-good'] = {
      id: 'ps1',
      productId: 'p1',
      warehouseId: 'wh-good',
      quantityAvailable: new Decimal(100),
      quantityReserved: new Decimal(0),
      quantityDamaged: new Decimal(0),
    };
  }

  const req = (over: any = {}) => ({
    productId: 'p1',
    newQuantity: 12,
    kind: 'MISCOUNT' as const,
    reason: 'Salah hitung awal',
    ...over,
  });

  it('auto-applies a miscount within threshold and writes the roll-up', async () => {
    seedAvalon(10);
    const out: any = await service.requestCorrection('wh-good', 'rA', req({ newQuantity: 12 }), 'u1');
    expect(out.status).toBe('APPROVED');
    expect(out.approvalThreshold).toBe(5);
    expect(Number(stocks['rA:p1'].quantity)).toBe(12);
    expect(Number(racks['rA'].quantity)).toBe(12);
    expect(Number(pstocks['p1:wh-good'].quantityAvailable)).toBe(102);
    expect(prisma.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: 'ADJUSTMENT',
          referenceType: 'CORRECTION',
          quantityBefore: new Decimal(10),
          quantityAfter: new Decimal(12),
        }),
      }),
    );
  });

  it('leaves above-threshold corrections PENDING without touching stock', async () => {
    seedAvalon(10);
    const out: any = await service.requestCorrection('wh-good', 'rA', req({ newQuantity: 30 }), 'u1');
    expect(out.status).toBe('PENDING');
    expect(Number(stocks['rA:p1'].quantity)).toBe(10);
    expect(Number(pstocks['p1:wh-good'].quantityAvailable)).toBe(100);
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });

  it('approve applies the pending effect, reject leaves stock alone', async () => {
    seedAvalon(10);
    const pending: any = await service.requestCorrection('wh-good', 'rA', req({ newQuantity: 30 }), 'u1');
    const approved: any = await service.approveCorrection(pending.id, 'mgr1');
    expect(approved.status).toBe('APPROVED');
    expect(Number(stocks['rA:p1'].quantity)).toBe(30);
    expect(Number(pstocks['p1:wh-good'].quantityAvailable)).toBe(120);

    racks['rA'] = avalon({ id: 'rA', quantity: new Decimal(30) });
    stocks['rA:p1'] = { id: 's1', rackId: 'rA', productId: 'p1', quantity: new Decimal(30) };
    const pending2: any = await service.requestCorrection('wh-good', 'rA', req({ newQuantity: 50 }), 'u1');
    const rejected: any = await service.rejectCorrection(pending2.id, 'mgr1', 'cek ulang besok');
    expect(rejected.status).toBe('REJECTED');
    expect(Number(stocks['rA:p1'].quantity)).toBe(30);
  });

  it('DAMAGE_FOUND evacuates damaged units to central-bad -B racks', async () => {
    seedAvalon(10);
    const out: any = await service.requestCorrection(
      'wh-good',
      'rA',
      req({ newQuantity: 6, kind: 'DAMAGE_FOUND', reason: 'Barang rusak ditemukan' }),
      'u1',
    );
    expect(out.status).toBe('APPROVED');
    expect(Number(stocks['rA:p1'].quantity)).toBe(6);
    expect(Number(racks['rA'].quantity)).toBe(6);
    expect(Number(pstocks['p1:wh-good'].quantityAvailable)).toBe(96);
    expect(Number(pstocks['p1:wh-bad'].quantityAvailable)).toBe(4);
    const badRows = Object.values(racks).filter((r: any) => String(r.code).endsWith('-B'));
    expect(badRows.map((r: any) => r.code)).toEqual(['ACCA00001-B']);
  });

  it('rejects invalid requests (outlet scope, unknown targets, zero delta, damage increase, Lainnya)', async () => {
    seedAvalon(10);
    prisma.warehouse.findUnique.mockResolvedValueOnce({ ...central, scope: 'OUTLET' });
    await expect(service.requestCorrection('wh-good', 'rA', req(), 'u1')).rejects.toThrow(BadRequestException);

    racks = {};
    await expect(service.requestCorrection('wh-good', 'nope', req(), 'u1')).rejects.toThrow(NotFoundException);

    seedAvalon(10);
    prisma.product.findUnique.mockResolvedValueOnce(null);
    await expect(service.requestCorrection('wh-good', 'rA', req(), 'u1')).rejects.toThrow(NotFoundException);

    await expect(service.requestCorrection('wh-good', 'rA', req({ newQuantity: 10 }), 'u1')).rejects.toThrow(
      'No change',
    );
    await expect(
      service.requestCorrection('wh-good', 'rA', req({ newQuantity: 14, kind: 'DAMAGE_FOUND' }), 'u1'),
    ).rejects.toThrow('only reduce');
    await expect(service.requestCorrection('wh-good', 'rA', req({ reason: 'Lainnya' }), 'u1')).rejects.toThrow(
      'notes are required',
    );
    await expect(service.requestCorrection('wh-good', 'rA', req({ reason: 'Alasan bebas' }), 'u1')).rejects.toThrow(
      'allowed values',
    );
  });

  it('lists history and the filtered log with enrichment', async () => {
    seedAvalon(10);
    await service.requestCorrection('wh-good', 'rA', req({ newQuantity: 12 }), 'u1');
    prisma.stockCorrection.findMany.mockImplementation(async () => Object.values(corrections));
    prisma.stockCorrection.count.mockResolvedValue(1);
    prisma.rack.findMany.mockResolvedValue([{ id: 'rA', code: 'ACCA00001' }]);
    prisma.warehouse.findMany = jest.fn().mockResolvedValue([{ id: 'wh-good', name: 'Central Good' }]);

    const history: any = await service.listByRack('wh-good', 'rA');
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ productName: 'Accu', rackCode: 'ACCA00001', warehouseName: 'Central Good' });

    const log: any = await service.listCorrections({ status: 'APPROVED' } as any);
    expect(log.meta.total).toBe(1);
    expect(log.data[0].status).toBe('APPROVED');
  });

  it('exports the filtered log as xlsx', async () => {
    seedAvalon(10);
    await service.requestCorrection('wh-good', 'rA', req({ newQuantity: 12 }), 'u1');
    prisma.stockCorrection.findMany.mockResolvedValue(Object.values(corrections));
    const buf: Buffer = await service.exportCorrectionsXlsx({} as any);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.subarray(0, 2).toString()).toBe('PK');
  });
});
