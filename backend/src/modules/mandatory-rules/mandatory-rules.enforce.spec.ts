import { BadRequestException } from '@nestjs/common';
import { MandatoryRulesService } from './mandatory-rules.service';

/**
 * IGDERP-334 — enforcement unit tests (mocked Prisma).
 * Capabilities model: ON + missing → 400 naming the field;
 * OFF + non-default sent → 400 (diskon, catatan, non-Tunai);
 * zero rows → not configured (legacy, hook skipped by caller).
 */
describe('MandatoryRules enforcement (IGDERP-334)', () => {
  let prisma: any;
  let service: MandatoryRulesService;

  const fullPayload = () => ({
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    paymentTermId: 'term-1',
    customerId: 'cust-1',
    salesPersonId: 'sp-1',
    customerTypeId: 'ct-1',
    items: [{ quantity: 2, unitPrice: 10000, discountAmount: 0 }],
    discountAmount: 0,
    discountPercentage: 0,
    internalNotes: undefined,
    receiptNotes: undefined,
    payment: { method: 'cash', amount: 20000 },
    invoiceDate: '2026-12-02',
    dueDate: '2026-12-09',
  });

  beforeEach(() => {
    prisma = {
      role: { findMany: jest.fn(), findUnique: jest.fn() },
      mandatoryRule: { findMany: jest.fn(), upsert: jest.fn() },
      $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
    };
    service = new MandatoryRulesService(prisma);
  });

  it('SUPERADMIN resolves to legacy (no capability checks)', async () => {
    const res = await service.resolveForRequest(['SUPERADMIN'], 'pos');
    expect(res.legacy).toBe(true);
    expect(res.configured).toBe(false);
  });

  it('unknown menu resolves to not-configured', async () => {
    const res = await service.resolveForRequest(['CR'], 'nope');
    expect(res.configured).toBe(false);
    expect(Object.values(res.caps)).toEqual([]);
  });

  it('role with zero rows resolves to not-configured', async () => {
    prisma.role.findMany.mockResolvedValue([{ id: 'role-x' }]);
    prisma.mandatoryRule.findMany.mockResolvedValue([]);
    const res = await service.resolveForRequest(['XX'], 'pos');
    expect(res.configured).toBe(false);
    expect(res.legacy).toBe(false);
    expect(res.caps.pelanggan).toBe(false);
  });

  it('rows merge to caps with configured=true', async () => {
    prisma.role.findMany.mockResolvedValue([{ id: 'role-cr' }]);
    prisma.mandatoryRule.findMany.mockResolvedValue([
      { fieldKey: 'pelanggan', isRequired: true },
      { fieldKey: 'diskon', isRequired: false },
    ]);
    const res = await service.resolveForRequest(['CR'], 'pos');
    expect(res.configured).toBe(true);
    expect(res.caps.pelanggan).toBe(true);
    expect(res.caps.diskon).toBe(false);
    expect(Object.keys(res.caps)).toHaveLength(28);
  });

  it('service resolve exposes tanggal_terima capability from role rows', async () => {
    prisma.role.findMany.mockResolvedValue([{ id: 'role-cs' }]);
    prisma.mandatoryRule.findMany.mockResolvedValue([
      { fieldKey: 'tanggal_terima', isRequired: false },
    ]);
    const locked = await service.resolveForRequest(['CS'], 'service');
    expect(locked.configured).toBe(true);
    expect(locked.caps.tanggal_terima).toBe(false);

    prisma.mandatoryRule.findMany.mockResolvedValue([
      { fieldKey: 'tanggal_terima', isRequired: true },
    ]);
    const unlocked = await service.resolveForRequest(['CS'], 'service');
    expect(unlocked.caps.tanggal_terima).toBe(true);
  });

  it('ON + missing field → 400 naming the field', () => {
    const caps = { pelanggan: true, gudang: true, jumlah: true };
    const dto: any = { ...fullPayload(), customerId: undefined, warehouseId: undefined };
    expect(() => service.assertPosCapabilities(dto, caps)).toThrow(BadRequestException);
    expect(() => service.assertPosCapabilities(dto, caps)).toThrow(/Gudang|Pelanggan/);
    const fixed = { ...dto, warehouseId: 'wh-1' };
    expect(() => service.assertPosCapabilities(fixed, caps)).toThrow(/Pelanggan/);
  });

  it('ON jumlah rejects zero quantity', () => {
    const dto: any = { ...fullPayload(), items: [{ quantity: 0, unitPrice: 10000 }] };
    expect(() => service.assertPosCapabilities(dto, { jumlah: true })).toThrow(/Jumlah/);
  });

  it('OFF diskon/catatan/non-Tunai sent → 400', () => {
    const caps = {};
    expect(() =>
      service.assertPosCapabilities({ ...fullPayload(), discountAmount: 500 } as any, caps),
    ).toThrow(/Diskon/);
    expect(() =>
      service.assertPosCapabilities({ ...fullPayload(), receiptNotes: 'x' } as any, caps),
    ).toThrow(/Catatan struk/);
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), payment: { method: 'transfer', amount: 1 } } as any,
        caps,
        { completed: true },
      ),
    ).toThrow(/Tunai/);
  });

  it('OFF fields are ignored when at defaults (full payload passes)', () => {
    expect(() => service.assertPosCapabilities(fullPayload() as any, {})).not.toThrow();
  });

  it('non-completed sales skip the Tunai lock', () => {
    const dto: any = {
      ...fullPayload(),
      payment: { method: 'transfer', amount: 1 },
    };
    expect(() => service.assertPosCapabilities(dto, {}, { completed: false })).not.toThrow();
  });

  it('OFF pengiriman rejects shipping fields', () => {
    const caps = {};
    const shippedPayloads: Array<Record<string, unknown>> = [
      { isShipped: true },
      { expeditionId: 'exp-1' },
      { shippingCost: 15000 },
      { trackingNumber: 'JNE-123' },
      { shippingAddress: 'Jl. Contoh 1' },
    ];
    for (const patch of shippedPayloads) {
      expect(() =>
        service.assertPosCapabilities({ ...fullPayload(), ...patch } as any, caps),
      ).toThrow(/Pengiriman tidak diizinkan/);
    }
  });

  it('OFF pengiriman rejects shippingBearer and ON pengiriman allows it', () => {
    for (const shippingBearer of ['BUYER', 'NONE']) {
      expect(() =>
        service.assertPosCapabilities({ ...fullPayload(), shippingBearer } as any, {}),
      ).toThrow(/Pengiriman tidak diizinkan/);
      expect(() =>
        service.assertPosCapabilities(
          { ...fullPayload(), shippingBearer } as any,
          { pengiriman: true },
        ),
      ).not.toThrow();
    }
  });

  it('ON pengiriman allows shipped and non-shipped payloads', () => {
    const caps = { pengiriman: true };
    expect(() =>
      service.assertPosCapabilities(
        {
          ...fullPayload(),
          isShipped: true,
          expeditionId: 'exp-1',
          shippingCost: 15000,
          trackingNumber: 'JNE-123',
          shippingAddress: 'Jl. Contoh 1',
        } as any,
        caps,
      ),
    ).not.toThrow();
    expect(() => service.assertPosCapabilities(fullPayload() as any, caps)).not.toThrow();
  });

  it('OFF transfer_outlet rejects isTransferOutlet and targetWarehouseId', () => {
    const caps = {};
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), isTransferOutlet: true } as any,
        caps,
      ),
    ).toThrow(/Transfer Outlet tidak diizinkan/);
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), targetWarehouseId: 'wh-target' } as any,
        caps,
      ),
    ).toThrow(/Transfer Outlet tidak diizinkan/);
  });

  it('ON transfer_outlet allows isTransferOutlet and targetWarehouseId', () => {
    const caps = { transfer_outlet: true };
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), isTransferOutlet: true } as any,
        caps,
      ),
    ).not.toThrow();
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), targetWarehouseId: 'wh-target' } as any,
        caps,
      ),
    ).not.toThrow();
    expect(() =>
      service.assertPosCapabilities(
        {
          ...fullPayload(),
          isTransferOutlet: true,
          targetWarehouseId: 'wh-target',
        } as any,
        caps,
      ),
    ).not.toThrow();
  });

  it('assertTransferOutletCapability rejects unconfigured non-SUPERADMIN role', () => {
    const resolved = {
      legacy: false,
      caps: { transfer_outlet: false },
    };
    expect(() =>
      service.assertTransferOutletCapability(
        { isTransferOutlet: true },
        resolved,
        ['CR'],
      ),
    ).toThrow(/Transfer Outlet tidak diizinkan/);
    expect(() =>
      service.assertTransferOutletCapability(
        { targetWarehouseId: 'wh-target' },
        resolved,
        ['CR'],
      ),
    ).toThrow(/Transfer Outlet tidak diizinkan/);
  });

  it('assertTransferOutletCapability allows SUPERADMIN, legacy, and opted-in role', () => {
    const denied = { legacy: false, caps: { transfer_outlet: false } };
    const legacy = { legacy: true, caps: { transfer_outlet: false } };
    const optedIn = { legacy: false, caps: { transfer_outlet: true } };

    expect(() =>
      service.assertTransferOutletCapability(
        { isTransferOutlet: true, targetWarehouseId: 'wh-target' },
        denied,
        ['SUPERADMIN'],
      ),
    ).not.toThrow();
    expect(() =>
      service.assertTransferOutletCapability(
        { isTransferOutlet: true, targetWarehouseId: 'wh-target' },
        legacy,
        ['CR'],
      ),
    ).not.toThrow();
    expect(() =>
      service.assertTransferOutletCapability(
        { isTransferOutlet: true, targetWarehouseId: 'wh-target' },
        optedIn,
        ['CR'],
      ),
    ).not.toThrow();
    expect(() =>
      service.assertTransferOutletCapability({}, denied, ['CR']),
    ).not.toThrow();
  });

  it('OFF draf rejects status draft and ON draf allows it', () => {
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), status: 'draft' } as any,
        {},
      ),
    ).toThrow(/Simpan draf tidak diizinkan/);
    expect(() =>
      service.assertPosCapabilities(
        { ...fullPayload(), status: 'draft' } as any,
        { draf: true },
      ),
    ).not.toThrow();
  });
});
