import { Decimal } from '@prisma/client/runtime/library';
import {
  ensurePhysicalRackSlot,
  maxPhysicalRackSequence,
  PHYSICAL_RACK_SLOTS,
  physicalRackCodeForSequence,
  physicalRackLetter,
  placeIntoRacks,
} from './rack-codegen';

/**
 * Physical-rack codegen (IGDERP-342): RAK-G/B/M rows with 7 avalon slots.
 */
describe('rack-codegen physical racks (IGDERP-342)', () => {
  describe('physicalRackLetter', () => {
    it('returns G for good warehouses by default', () => {
      expect(physicalRackLetter({ type: 'GOOD' })).toBe('G');
      expect(physicalRackLetter(null)).toBe('G');
      expect(physicalRackLetter(undefined)).toBe('G');
    });
    it('returns B for bad-stock warehouses', () => {
      expect(physicalRackLetter({ type: 'BAD' })).toBe('B');
      expect(physicalRackLetter({ type: 'bad' })).toBe('B');
    });
    it('returns M for marketplace warehouses (beats type)', () => {
      expect(physicalRackLetter({ type: 'GOOD', isMarketplace: true })).toBe('M');
      expect(physicalRackLetter({ type: 'BAD', isMarketplace: true })).toBe('M');
    });
  });

  describe('physicalRackCodeForSequence', () => {
    it('formats RAK-{letter}+4-digit (RAK-G0001)', () => {
      expect(physicalRackCodeForSequence('G', 1)).toBe('RAK-G0001');
      expect(physicalRackCodeForSequence('B', 42)).toBe('RAK-B0042');
      expect(physicalRackCodeForSequence('M', 1)).toBe('RAK-M0001');
    });
    it('grows naturally past 9999 (no cap)', () => {
      expect(physicalRackCodeForSequence('G', 10000)).toBe('RAK-G10000');
    });
  });

  describe('maxPhysicalRackSequence', () => {
    it('reads the highest seq, ignoring non-RAK codes', () => {
      expect(maxPhysicalRackSequence(['RAK-G0001', 'RAK-G0003', 'ACCA00001'])).toBe(3);
    });
    it('filters by letter', () => {
      expect(maxPhysicalRackSequence(['RAK-G0005', 'RAK-B0002'], 'B')).toBe(2);
      expect(maxPhysicalRackSequence(['RAK-G0005'], 'B')).toBe(0);
    });
  });

  describe('ensurePhysicalRackSlot', () => {
    function txWithPhysical(rows: any[] = []) {
      const prs = [...rows];
      return {
        physicalRack: {
          findMany: jest.fn().mockImplementation(async () => [...prs].sort((a, b) => a.seq - b.seq)),
          create: jest.fn().mockImplementation(async ({ data }: any) => {
            const row = { id: `pr-${data.code}`, ...data };
            prs.push(row);
            return row;
          }),
          update: jest.fn().mockImplementation(async ({ where, data }: any) => {
            const row = prs.find((r) => r.id === where.id)!;
            if (data?.slotUsed?.increment) row.slotUsed = Number(row.slotUsed ?? 0) + data.slotUsed.increment;
            else Object.assign(row, data);
            return row;
          }),
        },
      } as any;
    }

    it('returns null without the delegate (legacy degrade)', async () => {
      expect(await ensurePhysicalRackSlot({} as any, 'w1', 'G')).toBeNull();
    });

    it('reuses the earliest open rack', async () => {
      const t = txWithPhysical([
        { id: 'pr-1', code: 'RAK-G0001', seq: 1, slotUsed: 7, slotCapacity: 7 },
        { id: 'pr-2', code: 'RAK-G0002', seq: 2, slotUsed: 3, slotCapacity: 7 },
      ]);
      await expect(ensurePhysicalRackSlot(t, 'w1', 'G')).resolves.toBe('pr-2');
      expect(t.physicalRack.create).not.toHaveBeenCalled();
    });

    it('auto-creates RAK-G0001 when none exist', async () => {
      const t = txWithPhysical([]);
      const id = await ensurePhysicalRackSlot(t, 'w1', 'G');
      expect(id).toBe('pr-RAK-G0001');
      expect(t.physicalRack.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ code: 'RAK-G0001', letter: 'G', seq: 1, slotCapacity: PHYSICAL_RACK_SLOTS }),
        }),
      );
    });

    it('auto-creates the next seq per letter (RAK-G0002)', async () => {
      const t = txWithPhysical([{ id: 'pr-1', code: 'RAK-G0001', seq: 1, slotUsed: 7, slotCapacity: 7 }]);
      const id = await ensurePhysicalRackSlot(t, 'w1', 'G');
      expect(id).toBe('pr-RAK-G0002');
    });
  });

  describe('placeIntoRacks with physical slots', () => {
    function mockTx(existing: any[] = [], stocks: Record<string, any> = {}, physical: any[] = []) {
      const racks = [...existing];
      const prs = [...physical];
      return {
        racks,
        physicalRows: prs,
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
        },
        physicalRack: {
          findMany: jest.fn().mockImplementation(async (args: any) => {
            const letter = args?.where?.letter;
            return [...prs]
              .filter((r) => (letter ? r.letter === letter : true))
              .sort((a, b) => a.seq - b.seq);
          }),
          create: jest.fn().mockImplementation(async ({ data }: any) => {
            const row = { id: `pr-${data.code}`, ...data };
            prs.push(row);
            return row;
          }),
          update: jest.fn().mockImplementation(async ({ where, data }: any) => {
            const row = prs.find((r) => r.id === where.id)!;
            if (data?.slotUsed?.increment) row.slotUsed = Number(row.slotUsed ?? 0) + data.slotUsed.increment;
            else Object.assign(row, data);
            return row;
          }),
        },
        category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }) },
        productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }) },
      } as any;
    }

    const prod = { productId: 'p1', categoryId: 'c1', gradeText: 'A', gradeId: null };

    it('links new avalons into RAK-G0001 and bumps slotUsed', async () => {
      const t = mockTx([], {}, []);
      await placeIntoRacks(t, {
        warehouseId: 'w1',
        product: prod,
        warehouse: { type: 'GOOD' },
        quantity: 65,
        capacity: 30,
      });
      expect(t.physicalRows.map((r: any) => r.code)).toEqual(['RAK-G0001']);
      expect(t.physicalRows[0].slotUsed).toBe(3);
      expect(t.racks).toHaveLength(3);
      for (const r of t.racks) expect(r.physicalRackId).toBe('pr-RAK-G0001');
    });

    it('rolls to RAK-G0002 once 7 avalon slots are used', async () => {
      const existing = Array.from({ length: 7 }, (_, i) => ({
        id: `r-old-${i}`,
        code: `ACCA0000${i + 1}`,
        warehouseId: 'w1',
        prefix: 'ACCA',
        seq: i + 1,
        capacity: 30,
        quantity: new Decimal(30),
        physicalRackId: 'pr-1',
      }));
      const t = mockTx(existing, {}, [{ id: 'pr-1', code: 'RAK-G0001', warehouseId: 'w1', letter: 'G', seq: 1, slotUsed: 7, slotCapacity: 7 }]);
      await placeIntoRacks(t, {
        warehouseId: 'w1',
        product: prod,
        warehouse: { type: 'GOOD' },
        quantity: 10,
        capacity: 30,
      });
      expect(t.physicalRows.map((r: any) => r.code).sort()).toEqual(['RAK-G0001', 'RAK-G0002']);
      const fresh = t.racks.filter((r: any) => String(r.id).startsWith('r-ACCA'));
      expect(fresh).toHaveLength(1);
      expect(fresh[0].physicalRackId).toBe('pr-RAK-G0002');
    });

    it('skips tandai-penuh avalons during fill', async () => {
      const t = mockTx(
        [
          { id: 'r1', code: 'ACCA00001', warehouseId: 'w1', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(10), isMarkedFull: true },
          { id: 'r2', code: 'ACCA00002', warehouseId: 'w1', prefix: 'ACCA', seq: 2, capacity: 30, quantity: new Decimal(10) },
        ],
        {},
        [],
      );
      await placeIntoRacks(t, {
        warehouseId: 'w1',
        product: prod,
        warehouse: { type: 'GOOD' },
        quantity: 5,
        capacity: 30,
      });
      expect(Number(t.racks.find((r: any) => r.id === 'r1').quantity)).toBe(10);
      expect(Number(t.racks.find((r: any) => r.id === 'r2').quantity)).toBe(15);
    });

    it('places link-less when the delegate is missing (legacy specs)', async () => {
      const t = mockTx([], {}, []);
      delete (t as any).physicalRack;
      await placeIntoRacks(t, { warehouseId: 'w1', product: prod, quantity: 10, capacity: 30 });
      expect(t.racks).toHaveLength(1);
      expect(t.racks[0].physicalRackId).toBeUndefined();
    });
  });
});
