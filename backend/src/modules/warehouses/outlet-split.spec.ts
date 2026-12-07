import { SalesTransactionsService } from '../sales/sales-transactions.service';
import { ServiceOrdersService } from '../service/service-orders.service';

/**
 * Fixed warehouse seeder — 05 Dec S13 locked outlet 3 gudang
 * (sparepart -SPR, sales -SLS, bad). New code prefers the split
 * warehouse and falls back to the legacy -GOOD row so DBs seeded
 * before the split keep working. Explicit warehouseId always wins
 * (validated by the caller, untouched by this change).
 */
describe('Outlet warehouse split resolution (05 Dec S13)', () => {
  const mkPrisma = (firstImpl: jest.Mock) => ({
    warehouse: { findFirst: firstImpl, findUnique: jest.fn() },
  });

  describe('SalesTransactionsService.resolveOutletWarehouse', () => {
    it('prefers the -SLS sales warehouse when present', async () => {
      const findFirst = jest
        .fn()
        .mockResolvedValueOnce({ id: 'wh-sls', code: 'WH-JBR-SLS', type: 'GOOD' });
      const service = new SalesTransactionsService(mkPrisma(findFirst) as any, {} as any, {} as any, {} as any);
      const out = await (service as any).resolveOutletWarehouse('br-1', 'SLS');
      expect(out.id).toBe('wh-sls');
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ code: { endsWith: '-SLS' } }),
        }),
      );
    });

    it('falls back to the legacy -GOOD warehouse when no -SLS row exists', async () => {
      const findFirst = jest
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce({ id: 'wh-good', code: 'WH-JBR-GOOD', type: 'GOOD' });
      const service = new SalesTransactionsService(mkPrisma(findFirst) as any, {} as any, {} as any, {} as any);
      const out = await (service as any).resolveOutletWarehouse('br-1', 'SLS');
      expect(out.id).toBe('wh-good');
      expect(findFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe('ServiceOrdersService.resolveServiceWarehouse', () => {
    it('prefers the -SPR sparepart warehouse when present', async () => {
      const findFirst = jest
        .fn()
        .mockResolvedValueOnce({ id: 'wh-spr', code: 'WH-JBR-SPR', type: 'GOOD' });
      const service = new ServiceOrdersService(mkPrisma(findFirst) as any, {} as any, {} as any);
      const out = await (service as any).resolveServiceWarehouse('br-1');
      expect(out.id).toBe('wh-spr');
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ code: { endsWith: '-SPR' } }),
        }),
      );
    });

    it('falls back to the legacy -GOOD warehouse when no -SPR row exists', async () => {
      const findFirst = jest
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce({ id: 'wh-good', code: 'WH-JBR-GOOD', type: 'GOOD' });
      const service = new ServiceOrdersService(mkPrisma(findFirst) as any, {} as any, {} as any);
      const out = await (service as any).resolveServiceWarehouse('br-1');
      expect(out.id).toBe('wh-good');
      expect(findFirst).toHaveBeenCalledTimes(2);
    });
  });
});
