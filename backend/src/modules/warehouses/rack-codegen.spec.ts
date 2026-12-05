import { Decimal } from '@prisma/client/runtime/library';
import {
  DEFAULT_RACK_CAPACITY,
  codeMatchesSide,
  gradeLetter,
  maxSequenceForPrefix,
  placeIntoRacks,
  prefixFromCategoryName,
  rackCodeForSequence,
  rackPrefix,
  rackSideOfCode,
  reconcileImportPlacement,
  removeFromRacks,
  resolveRackProduct,
  suggestRackPrefix,
} from './rack-codegen';

describe('rack-codegen (IGDERP-324 R1)', () => {
  describe('prefixFromCategoryName', () => {
    it('takes first-3 alpha uppercased (Accessories → ACC)', () => {
      expect(prefixFromCategoryName('Accessories')).toBe('ACC');
    });
    it('pads short names with X (HP → HPX)', () => {
      expect(prefixFromCategoryName('HP')).toBe('HPX');
    });
    it('strips non-alpha and uppercases (Spare-Part → SPA)', () => {
      expect(prefixFromCategoryName('Spare-Part')).toBe('SPA');
    });
    it('degrades empty to XXX', () => {
      expect(prefixFromCategoryName(null)).toBe('XXX');
      expect(prefixFromCategoryName('')).toBe('XXX');
    });
  });

  describe('suggestRackPrefix', () => {
    it('returns primary when free', () => {
      expect(suggestRackPrefix('Accessories', new Set())).toBe('ACC');
    });
    it('falls back scanning name order (ACC taken → ACE)', () => {
      // ACCESSORIES: primary ACC taken → A+C+E = ACE
      expect(suggestRackPrefix('Accessories', new Set(['ACC']))).toBe('ACE');
    });
    it('handles true collisions in name order (Aksesoris HP vs Aksesoris Laptop)', () => {
      // Both normalize to AKS primary; second one scans to AKE.
      expect(suggestRackPrefix('Aksesoris Laptop', new Set(['AKS']))).toBe('AKE');
    });
    it('keeps frozen prefix stable regardless of later renames (caller responsibility)', () => {
      // Suggest is create-time only; update path never recomputes.
      expect(suggestRackPrefix('LCD Panel', new Set())).toBe('LCD');
    });
  });

  describe('gradeLetter', () => {
    it('takes first alphanum uppercased (A)', () => {
      expect(gradeLetter('A')).toBe('A');
    });
    it('falls back to X when empty', () => {
      expect(gradeLetter(null)).toBe('X');
      expect(gradeLetter('')).toBe('X');
    });
  });

  describe('codegen format', () => {
    it('formats KAT(3)+GRADE(1)+5-digit (ACCA00001)', () => {
      expect(rackCodeForSequence(rackPrefix('ACC', 'A'), 1)).toBe('ACCA00001');
    });
    it('appends -B for bad-stock racks (ACCA00001-B)', () => {
      expect(rackCodeForSequence(rackPrefix('ACC', 'A'), 1, true)).toBe('ACCA00001-B');
    });
    it('grows naturally past 99999 (no cap)', () => {
      expect(rackCodeForSequence('ACCA', 100000)).toBe('ACCA100000');
    });
    it('maxSequenceForPrefix ignores other prefixes', () => {
      expect(maxSequenceForPrefix(['ACCA00001', 'ACCA00002', 'HANB00009'], 'ACCA')).toBe(2);
    });
    it('maxSequenceForPrefix separates good and bad sides', () => {
      const codes = ['ACCA00001', 'ACCA00002', 'ACCA00001-B'];
      expect(maxSequenceForPrefix(codes, 'ACCA', false)).toBe(2);
      expect(maxSequenceForPrefix(codes, 'ACCA', true)).toBe(1);
    });
    it('bad suffix still matches sequence digits', () => {
      expect(maxSequenceForPrefix(['ACCA00007-B'], 'ACCA', true)).toBe(7);
    });
  });

  describe('capacity default', () => {
    it('defaults to 30 pcs for new racks', () => {
      expect(DEFAULT_RACK_CAPACITY).toBe(30);
    });
  });

  describe('resolveRackProduct', () => {
    const tx = (overrides: any = {}) =>
      ({
        category: { findUnique: jest.fn().mockResolvedValue(null) },
        productGrade: { findUnique: jest.fn().mockResolvedValue(null) },
        rack: { findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
        rackStock: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
        ...overrides,
      }) as any;

    it('prefers free-text grade over the linked ProductGrade', async () => {
      const t = tx({
        category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }) },
        productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'B', code: 'B' }) },
      });
      const r = await resolveRackProduct(
        t,
        { productId: 'p1', categoryId: 'c1', gradeText: 'A', gradeId: 'g1' },
        new Map(),
      );
      expect(r.gradeDisplay).toBe('A');
      expect(r.prefix3).toBe('ACC');
    });

    it('falls back to ProductGrade.name when free text is empty (GRADE(1) source)', async () => {
      const t = tx({
        category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'HAN', name: 'Handphone' }) },
        productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'B', code: 'B' }) },
      });
      const r = await resolveRackProduct(
        t,
        { productId: 'p1', categoryId: 'c1', gradeText: null, gradeId: 'g1' },
        new Map(),
      );
      expect(r.gradeDisplay).toBe('B');
      expect(rackPrefix(r.prefix3, r.gradeDisplay)).toBe('HANB');
    });

    it('derives prefix from category name when rackPrefix is missing (pre-backfill)', async () => {
      const t = tx({
        category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: null, name: 'Laptop' }) },
      });
      const r = await resolveRackProduct(
        t,
        { productId: 'p1', categoryId: 'c1', gradeText: 'A', gradeId: null },
        new Map(),
      );
      expect(r.prefix3).toBe('LAP');
    });

    it('never throws — degrades to XXX/X', async () => {
      const t = tx({
        category: { findUnique: jest.fn().mockRejectedValue(new Error('db down')) },
      });
      const r = await resolveRackProduct(
        t,
        { productId: 'p1', categoryId: 'c1', gradeText: null, gradeId: null },
        new Map(),
      );
      expect(rackPrefix(r.prefix3, r.gradeDisplay)).toBe('XXXX');
    });
  });

  describe('placeIntoRacks (FIFO + auto-create)', () => {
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
        category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }) },
        productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }) },
      } as any;
    }

    const prod = { productId: 'p1', categoryId: 'c1', gradeText: 'A', gradeId: null };

    it('fills the oldest rack with free space first (FIFO)', async () => {
      const t = mockTx([
        { id: 'r1', code: 'ACCA00001', warehouseId: 'w1', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(20) },
        { id: 'r2', code: 'ACCA00002', warehouseId: 'w1', prefix: 'ACCA', seq: 2, capacity: 30, quantity: new Decimal(0) },
      ]);
      await placeIntoRacks(t, { warehouseId: 'w1', product: prod, quantity: 15, capacity: 30 });
      const r1 = t.racks.find((r: any) => r.id === 'r1');
      const r2 = t.racks.find((r: any) => r.id === 'r2');
      // r1 takes 10 to fill 30/30, r2 takes the remaining 5 — no new rack.
      expect(Number(r1.quantity)).toBe(30);
      expect(Number(r2.quantity)).toBe(5);
      expect(t.racks).toHaveLength(2);
    });

    it('auto-creates new racks at capacity with KAT+GRADE+seq codes', async () => {
      const t = mockTx([]);
      await placeIntoRacks(t, { warehouseId: 'w1', product: prod, quantity: 65, capacity: 30 });
      const codes = t.racks.map((r: any) => r.code).sort();
      expect(codes).toEqual(['ACCA00001', 'ACCA00002', 'ACCA00003']);
      expect(t.racks.map((r: any) => Number(r.quantity))).toEqual([30, 30, 5]);
      for (const r of t.racks) {
        expect(r.prefix).toBe('ACCA');
        expect(r.capacity).toBe(30);
      }
    });

    it('upserts the same product into an existing rack row', async () => {
      const t = mockTx(
        [{ id: 'r1', code: 'ACCA00001', warehouseId: 'w1', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(10) }],
        { 'r1:p1': { id: 'rs1', rackId: 'r1', productId: 'p1', quantity: new Decimal(10) } },
      );
      await placeIntoRacks(t, { warehouseId: 'w1', product: prod, quantity: 5, capacity: 30 });
      expect(t.rackStock.update).toHaveBeenCalled();
      expect(t.rackStock.create).not.toHaveBeenCalled();
    });

    it('does nothing for zero quantity', async () => {
      const t = mockTx([]);
      await placeIntoRacks(t, { warehouseId: 'w1', product: prod, quantity: 0, capacity: 30 });
      expect(t.rack.create).not.toHaveBeenCalled();
    });

    it('creates -B racks on the bad side without touching good codes', async () => {
      const t = mockTx([
        { id: 'r1', code: 'ACCA00001', warehouseId: 'wb', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(30) },
      ]);
      await placeIntoRacks(t, { warehouseId: 'wb', product: prod, quantity: 10, capacity: 30, isBad: true });
      const bad = t.racks.filter((r: any) => r.code.endsWith('-B'));
      expect(bad.map((r: any) => r.code)).toEqual(['ACCA00001-B']);
      // Good side untouched — same number reused on the bad side (independent counters).
      expect(t.racks.map((r: any) => r.code).sort()).toEqual(['ACCA00001', 'ACCA00001-B']);
    });

    it('fills existing -B racks before creating new ones', async () => {
      const t = mockTx(
        [{ id: 'r1', code: 'ACCA00001-B', warehouseId: 'wb', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(25) }],
      );
      await placeIntoRacks(t, { warehouseId: 'wb', product: prod, quantity: 10, capacity: 30, isBad: true });
      expect(t.racks).toHaveLength(2);
      expect(Number(t.racks.find((r: any) => r.id === 'r1').quantity)).toBe(30);
    });
  });

  describe('removeFromRacks (FIFO issue)', () => {
    function mockTxRacks(racks: any[], stocks: Record<string, any>) {
      return {
        rack: {
          findMany: jest.fn().mockResolvedValue(racks),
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
          create: jest.fn(),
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
      } as any;
    }

    it('takes from the oldest rack first and deletes emptied rows', async () => {
      const racks = [
        { id: 'r1', code: 'ACCA00001', quantity: new Decimal(30) },
        { id: 'r2', code: 'ACCA00002', quantity: new Decimal(30) },
      ];
      const stocks = {
        'r1:p1': { id: 's1', rackId: 'r1', productId: 'p1', quantity: new Decimal(30) },
        'r2:p1': { id: 's2', rackId: 'r2', productId: 'p1', quantity: new Decimal(30) },
      };
      const t = mockTxRacks(racks, stocks);
      const { taken } = await removeFromRacks(t, { warehouseId: 'w1', productId: 'p1', quantity: 40 });
      expect(taken).toBe(40);
      expect(Number(racks[0].quantity)).toBe(0);
      expect(Number(racks[1].quantity)).toBe(20);
      expect(t.rackStock.delete).toHaveBeenCalledWith({ where: { id: 's1' } });
      expect(Number(stocks['r2:p1'].quantity)).toBe(20);
    });

    it('only touches the requested side (good vs -B)', async () => {
      const racks = [
        { id: 'r1', code: 'ACCA00001', quantity: new Decimal(30) },
        { id: 'rb', code: 'ACCA00001-B', quantity: new Decimal(30) },
      ];
      const stocks = {
        'r1:p1': { id: 's1', rackId: 'r1', productId: 'p1', quantity: new Decimal(30) },
        'rb:p1': { id: 'sb', rackId: 'rb', productId: 'p1', quantity: new Decimal(30) },
      };
      const t = mockTxRacks(racks, stocks);
      await removeFromRacks(t, { warehouseId: 'w1', productId: 'p1', quantity: 10, isBad: true });
      expect(Number(racks[0].quantity)).toBe(30);
      expect(Number(racks[1].quantity)).toBe(20);
    });

    it('leaves shortfall in place when racks hold less than asked', async () => {
      const racks = [{ id: 'r1', code: 'ACCA00001', quantity: new Decimal(5) }];
      const stocks = { 'r1:p1': { id: 's1', rackId: 'r1', productId: 'p1', quantity: new Decimal(5) } };
      const t = mockTxRacks(racks, stocks);
      const { taken } = await removeFromRacks(t, { warehouseId: 'w1', productId: 'p1', quantity: 10 });
      expect(taken).toBe(5);
    });

    it('does nothing for zero quantity', async () => {
      const t = mockTxRacks([], {});
      const { taken } = await removeFromRacks(t, { warehouseId: 'w1', productId: 'p1', quantity: 0 });
      expect(taken).toBe(0);
      expect(t.rack.findMany).not.toHaveBeenCalled();
    });
  });

  describe('reconcileImportPlacement (import delta)', () => {
    function mockTxImport(existing: any[] = [], stocks: Record<string, any> = {}) {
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

    const prod = { productId: 'p1', categoryId: 'c1', gradeText: 'A', gradeId: null };
    const goodWh = { id: 'w1', scope: 'SYSTEM', type: 'GOOD' };
    const badWh = { id: 'wb', scope: 'SYSTEM', type: 'BAD' };
    const outletWh = { id: 'wo', scope: 'OUTLET', type: 'GOOD' };

    it('places delta on increase (new − old)', async () => {
      const t = mockTxImport([]);
      const r = await reconcileImportPlacement(t, {
        warehouse: goodWh,
        product: prod,
        oldQuantity: 0,
        newQuantity: 25,
        capacity: 30,
      });
      expect(r).toEqual({ delta: 25, action: 'placed', quantity: 25 });
      expect(t.racks).toHaveLength(1);
      expect(Number(t.racks[0].quantity)).toBe(25);
    });

    it('removes delta on decrease (absolute overwrite shrink)', async () => {
      const t = mockTxImport(
        [{ id: 'r1', code: 'ACCA00001', warehouseId: 'w1', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(30) }],
        { 'r1:p1': { id: 's1', rackId: 'r1', productId: 'p1', quantity: new Decimal(30) } },
      );
      const r = await reconcileImportPlacement(t, {
        warehouse: goodWh,
        product: prod,
        oldQuantity: 30,
        newQuantity: 10,
        capacity: 30,
      });
      expect(r).toEqual({ delta: -20, action: 'removed', quantity: 20 });
      expect(Number(t.racks[0].quantity)).toBe(10);
    });

    it('skips outlet warehouses (no racks)', async () => {
      const t = mockTxImport([]);
      const r = await reconcileImportPlacement(t, {
        warehouse: outletWh,
        product: prod,
        oldQuantity: 0,
        newQuantity: 25,
        capacity: 30,
      });
      expect(r.action).toBe('skipped');
      expect(t.racks).toHaveLength(0);
      expect(t.rack.findMany).not.toHaveBeenCalled();
    });

    it('maps BAD type to the -B side', async () => {
      const t = mockTxImport([]);
      await reconcileImportPlacement(t, {
        warehouse: badWh,
        product: prod,
        oldQuantity: 0,
        newQuantity: 10,
        capacity: 30,
      });
      expect(t.racks.map((r: any) => r.code)).toEqual(['ACCA00001-B']);
    });

    it('skips zero delta', async () => {
      const t = mockTxImport([]);
      const r = await reconcileImportPlacement(t, {
        warehouse: goodWh,
        product: prod,
        oldQuantity: 10,
        newQuantity: 10,
        capacity: 30,
      });
      expect(r.action).toBe('skipped');
      expect(t.rack.findMany).not.toHaveBeenCalled();
    });
  });

  describe('marketplace side (IGDERP-340)', () => {
    const prod = { productId: 'p1', categoryId: 'c1', gradeText: 'A', gradeId: null };
    const mpWh = { type: 'GOOD', isMarketplace: true };
    const mockTxMp = (racks: any[] = [], stocks: Record<string, any> = {}) =>
      ({
        racks,
        rack: {
          findMany: jest.fn().mockImplementation(async () => racks.filter((r: any) => r !== undefined)),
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
          delete: jest.fn().mockImplementation(async ({ where }: any) => {
            const key = Object.keys(stocks).find((k) => stocks[k].id === where.id)!;
            delete stocks[key];
            return { id: where.id };
          }),
        },
        category: { findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }) },
        productGrade: { findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }) },
      }) as any;

    it('formats -M suffix for the marketplace side (ACCA00001-M)', () => {
      expect(rackCodeForSequence(rackPrefix('ACC', 'A'), 1, false, 'marketplace')).toBe('ACCA00001-M');
    });

    it('classifies codes by suffix (plain → good, -B → bad, -M → marketplace)', () => {
      expect(rackSideOfCode('ACCA00001')).toBe('good');
      expect(rackSideOfCode('ACCA00001-B')).toBe('bad');
      expect(rackSideOfCode('ACCA00001-M')).toBe('marketplace');
    });

    it('marketplace matches -M plus legacy plain rows, never -B', () => {
      expect(codeMatchesSide('ACCA00001-M', 'marketplace', true)).toBe(true);
      expect(codeMatchesSide('ACCA00001', 'marketplace', true)).toBe(true);
      expect(codeMatchesSide('ACCA00001-B', 'marketplace', true)).toBe(false);
      expect(codeMatchesSide('ACCA00001', 'good', false)).toBe(true);
      expect(codeMatchesSide('ACCA00001', 'good', true)).toBe(false);
    });

    it('marketplace counter spans plain + -M (shared unique space)', () => {
      const codes = ['ACCA00001', 'ACCA00002', 'ACCA00001-M', 'ACCA00003-M', 'ACCA00001-B'];
      expect(maxSequenceForPrefix(codes, 'ACCA', undefined, 'marketplace')).toBe(3);
      expect(maxSequenceForPrefix(codes, 'ACCA', true)).toBe(1);
      expect(maxSequenceForPrefix(codes, 'ACCA', false)).toBe(2);
    });

    it('mints -M codes on an empty marketplace warehouse', async () => {
      const t = mockTxMp([]);
      await placeIntoRacks(t, { warehouseId: 'wm', product: prod, warehouse: mpWh, quantity: 65, capacity: 30 });
      expect(t.racks.map((r: any) => r.code).sort()).toEqual(['ACCA00001-M', 'ACCA00002-M', 'ACCA00003-M']);
    });

    it('fills legacy plain rows first, then mints -M past the plain max', async () => {
      const t = mockTxMp([
        { id: 'r1', code: 'ACCA00001', warehouseId: 'wm', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(20) },
        { id: 'rb', code: 'ACCA00001-B', warehouseId: 'wm', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(30) },
      ]);
      await placeIntoRacks(t, { warehouseId: 'wm', product: prod, warehouse: mpWh, quantity: 15, capacity: 30 });
      const r1 = t.racks.find((r: any) => r.id === 'r1');
      expect(Number(r1.quantity)).toBe(30);
      // -B row untouched; new row is -M with seq past the plain max (1 → 2).
      expect(t.racks.find((r: any) => r.id === 'rb').quantity).toEqual(new Decimal(30));
      const fresh = t.racks.filter((r: any) => !['r1', 'rb'].includes(r.id));
      expect(fresh.map((r: any) => r.code)).toEqual(['ACCA00002-M']);
    });

    it('marketplace removal drains -M plus plain rows, skips -B', async () => {
      const t = mockTxMp(
        [
          { id: 'r1', code: 'ACCA00001', warehouseId: 'wm', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(10) },
          { id: 'r2', code: 'ACCA00002-M', warehouseId: 'wm', prefix: 'ACCA', seq: 2, capacity: 30, quantity: new Decimal(30) },
          { id: 'rb', code: 'ACCA00001-B', warehouseId: 'wm', prefix: 'ACCA', seq: 1, capacity: 30, quantity: new Decimal(30) },
        ],
        {
          'r1:p1': { id: 's1', rackId: 'r1', productId: 'p1', quantity: new Decimal(10) },
          'r2:p1': { id: 's2', rackId: 'r2', productId: 'p1', quantity: new Decimal(30) },
          'rb:p1': { id: 'sb', rackId: 'rb', productId: 'p1', quantity: new Decimal(30) },
        },
      );
      const { taken } = await removeFromRacks(t, { warehouseId: 'wm', productId: 'p1', quantity: 25, isMarketplace: true });
      expect(taken).toBe(25);
      expect(Number(t.racks.find((r: any) => r.id === 'rb').quantity)).toBe(30);
    });

    it('import reconcile into a marketplace warehouse places -M', async () => {
      const t = mockTxMp([]);
      await reconcileImportPlacement(t, {
        warehouse: { id: 'wm', scope: 'SYSTEM', type: 'GOOD', isMarketplace: true },
        product: prod,
        oldQuantity: 0,
        newQuantity: 10,
        capacity: 30,
      });
      expect(t.racks.map((r: any) => r.code)).toEqual(['ACCA00001-M']);
    });
  });
});
