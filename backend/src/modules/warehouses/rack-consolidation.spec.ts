import { Decimal } from '@prisma/client/runtime/library';
import { placeIntoRacks } from './rack-codegen';

/**
 * Same-SKU consolidation on inbound intake (IGDERP-343).
 * Locked example: avalon A = sku1-20 + sku2-10 (full 30); inbound sku2-5 →
 * sku2 moves out of A into new avalon B (15), A keeps sku1-20.
 */
describe('placeIntoRacks same-SKU consolidation (IGDERP-343)', () => {
  function mockTx(existing: any[] = [], stocks: Record<string, any> = {}) {
    const racks = [...existing];
    return {
      racks,
      rack: {
        findMany: jest.fn().mockImplementation(async () => [...racks].sort((a, b) => (a.code < b.code ? -1 : 1))),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `r-${data.code}`, ...data };
          racks.push(row);
          return row;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = racks.find((r) => r.id === where.id)!;
          Object.assign(row, { quantity: data.quantity });
          return row;
        }),
      },
      rackStock: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          const ids: string[] = where?.rackId?.in ?? [];
          return Object.entries(stocks)
            .filter(([k, v]) => ids.includes(k.split(':')[0]) && Number((v as any).quantity ?? 0) > 0)
            .map(([, v]) => v);
        }),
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
          Object.assign(row, { quantity: data.quantity });
          return row;
        }),
        delete: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = Object.keys(stocks).find((k) => stocks[k].id === where.id)!;
          delete stocks[key];
          return { id: where.id };
        }),
      },
      category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }) },
      productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }) },
    } as any;
  }

  const sku2 = { productId: 'sku2', categoryId: 'c1', gradeText: 'A', gradeId: null };

  function mixedA(extra: any = {}) {
    return {
      id: 'rA',
      code: 'ACCA00001',
      warehouseId: 'w1',
      prefix: 'ACCA',
      seq: 1,
      capacity: 30,
      quantity: new Decimal(30),
      ...extra,
    };
  }

  it('locked example: evacuates sku2 out of mixed A into new B (15), A keeps sku1-20', async () => {
    const t = mockTx([mixedA()], {
      'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
      'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) },
    });
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 5, capacity: 30 });
    const a = t.racks.find((r: any) => r.id === 'rA');
    expect(Number(a.quantity)).toBe(20);
    const b = t.racks.find((r: any) => r.id !== 'rA');
    expect(b.code).toBe('ACCA00002');
    expect(Number(b.quantity)).toBe(15);
    expect(t.rackStock.delete).toHaveBeenCalledWith({ where: { id: 's2' } });
  });

  it('fills pure-X avalons first with no evacuation when absorbed', async () => {
    const t = mockTx(
      [
        mixedA(),
        { id: 'rB', code: 'ACCA00002', warehouseId: 'w1', prefix: 'ACCA', seq: 2, capacity: 30, quantity: new Decimal(10) },
      ],
      {
        'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
        'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) },
        'rB:sku2': { id: 's3', rackId: 'rB', productId: 'sku2', quantity: new Decimal(10) },
      },
    );
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 5, capacity: 30 });
    expect(Number(t.racks.find((r: any) => r.id === 'rB').quantity)).toBe(15);
    expect(Number(t.racks.find((r: any) => r.id === 'rA').quantity)).toBe(30);
    expect(t.racks).toHaveLength(2);
    expect(t.rackStock.delete).not.toHaveBeenCalled();
  });

  it('never fills a mixed avalon even when it has free space', async () => {
    const t = mockTx(
      [{ ...mixedA(), quantity: new Decimal(25) }],
      {
        'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
        'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(5) },
      },
    );
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 10, capacity: 30 });
    const a = t.racks.find((r: any) => r.id === 'rA');
    expect(Number(a.quantity)).toBe(20);
    const b = t.racks.find((r: any) => r.id !== 'rA');
    expect(Number(b.quantity)).toBe(15);
  });

  it('overflows into a second new avalon when evacuated + inbound exceed capacity', async () => {
    const t = mockTx([mixedA()], {
      'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
      'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) },
    });
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 25, capacity: 30 });
    const fresh = t.racks.filter((r: any) => r.id !== 'rA').map((r: any) => Number(r.quantity)).sort((x: number, y: number) => y - x);
    expect(fresh).toEqual([30, 5]);
    expect(Number(t.racks.find((r: any) => r.id === 'rA').quantity)).toBe(20);
  });

  it('preserves marked-full mixed avalons (no auto-touch)', async () => {
    const t = mockTx([mixedA({ isMarkedFull: true })], {
      'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
      'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) },
    });
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 5, capacity: 30 });
    expect(Number(t.racks.find((r: any) => r.id === 'rA').quantity)).toBe(30);
    const b = t.racks.find((r: any) => r.id !== 'rA');
    expect(Number(b.quantity)).toBe(5);
    expect(t.rackStock.delete).not.toHaveBeenCalled();
  });

  it('legacy degrade: fills mixed avalons when the stock delegate is missing', async () => {
    const t = mockTx([mixedA()], {
      'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
      'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(5) },
    });
    // Force space + remove the findMany delegate → legacy fill-all path.
    t.racks.find((r: any) => r.id === 'rA').quantity = new Decimal(25);
    delete (t as any).rackStock.findMany;
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 5, capacity: 30 });
    expect(Number(t.racks.find((r: any) => r.id === 'rA').quantity)).toBe(30);
    expect(t.racks).toHaveLength(1);
  });

  it('stays on the requested side (bad avalons untouched on good intake)', async () => {
    const t = mockTx(
      [
        mixedA(),
        { id: 'rB', code: 'ACCA00001-B', warehouseId: 'w1', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(10) },
      ],
      {
        'rA:sku1': { id: 's1', rackId: 'rA', productId: 'sku1', quantity: new Decimal(20) },
        'rA:sku2': { id: 's2', rackId: 'rA', productId: 'sku2', quantity: new Decimal(10) },
        'rB:sku2': { id: 's3', rackId: 'rB', productId: 'sku2', quantity: new Decimal(10) },
      },
    );
    await placeIntoRacks(t, { warehouseId: 'w1', product: sku2, quantity: 5, capacity: 30 });
    expect(Number(t.racks.find((r: any) => r.id === 'rB').quantity)).toBe(10);
    expect(Number(t.racks.find((r: any) => r.id === 'rA').quantity)).toBe(20);
  });
});
