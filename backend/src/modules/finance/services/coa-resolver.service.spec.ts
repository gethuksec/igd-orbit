import { BadRequestException } from '@nestjs/common';
import { CoaResolverService } from './coa-resolver.service';

describe('CoaResolverService', () => {
  const accounts = new Map<string, any>([
    [
      'coa-ar',
      { id: 'coa-ar', code: '1103-001', name: 'Piutang Usaha', accountType: 'ASSET', isHeader: false, isActive: true },
    ],
    [
      'coa-cash-spp',
      { id: 'coa-cash-spp', code: '1101-002', name: 'Kas SPP', accountType: 'ASSET', isHeader: false, isActive: true },
    ],
    [
      'coa-cash-srv',
      { id: 'coa-cash-srv', code: '1101-005', name: 'Kas SRV', accountType: 'ASSET', isHeader: false, isActive: true },
    ],
    [
      'coa-bank-spp',
      { id: 'coa-bank-spp', code: '1102-002', name: 'Bank SPP', accountType: 'ASSET', isHeader: false, isActive: true },
    ],
    [
      'coa-bank-srv',
      { id: 'coa-bank-srv', code: '1102-005', name: 'Bank SRV', accountType: 'ASSET', isHeader: false, isActive: true },
    ],
    [
      'coa-deposit-spp',
      { id: 'coa-deposit-spp', code: '2100-002', name: 'Deposit SPP', accountType: 'LIABILITY', isHeader: false, isActive: true },
    ],
    [
      'coa-deposit-srv',
      { id: 'coa-deposit-srv', code: '2100-003', name: 'Deposit SRV', accountType: 'LIABILITY', isHeader: false, isActive: true },
    ],
    [
      'coa-global',
      { id: 'coa-global', code: '4100-001', name: 'Global Revenue', accountType: 'REVENUE', isHeader: false, isActive: true },
    ],
    [
      'coa-branch',
      { id: 'coa-branch', code: '4100-003', name: 'Branch Service Revenue', accountType: 'REVENUE', isHeader: false, isActive: true },
    ],
    [
      'coa-header',
      { id: 'coa-header', code: '1100', name: 'Kas/Bank', accountType: 'ASSET', isHeader: true, isActive: true },
    ],
    [
      'coa-inactive',
      { id: 'coa-inactive', code: '1101-001', name: 'Inactive', accountType: 'ASSET', isHeader: false, isActive: false },
    ],
  ]);

  let mappings: any[];
  let tx: any;
  let service: CoaResolverService;

  beforeEach(() => {
    mappings = [
      { mappingKey: 'SALES_REVENUE_SPP', scopeKey: 'GLOBAL', coaId: 'coa-global' },
      { mappingKey: 'SALES_REVENUE_SPP', scopeKey: 'br-1', coaId: 'coa-branch' },
      { mappingKey: 'AR', scopeKey: 'GLOBAL', coaId: 'coa-ar' },
      { mappingKey: 'DEPOSIT_SPP', scopeKey: 'GLOBAL', coaId: 'coa-deposit-spp' },
      { mappingKey: 'DEPOSIT_SRV', scopeKey: 'GLOBAL', coaId: 'coa-deposit-srv' },
      { mappingKey: 'CASH_SPP', scopeKey: 'br-1', coaId: 'coa-cash-spp' },
      { mappingKey: 'CASH_SRV', scopeKey: 'br-1', coaId: 'coa-cash-srv' },
      { mappingKey: 'BANK_SPP', scopeKey: 'br-1', coaId: 'coa-bank-spp' },
      { mappingKey: 'BANK_SRV', scopeKey: 'br-1', coaId: 'coa-bank-srv' },
    ];
    tx = {
      coaMapping: {
        findFirst: jest.fn(async ({ where }: any) =>
          mappings.find(
            (m) =>
              m.mappingKey === where.mappingKey && m.scopeKey === where.scopeKey,
          ) ?? null,
        ),
      },
      chartOfAccount: {
        findFirst: jest.fn(async ({ where }: any) => {
          for (const a of accounts.values()) {
            if (where.id !== undefined && a.id !== where.id) continue;
            if (where.code !== undefined && a.code !== where.code) continue;
            if (where.isActive !== undefined && a.isActive !== where.isActive) continue;
            if (where.isHeader !== undefined && a.isHeader !== where.isHeader) continue;
            return a;
          }
          return null;
        }),
      },
    };
    service = new CoaResolverService();
  });

  it('prefers explicitCoaId over branch/global mappings', async () => {
    const result = await service.resolve(tx, 'SALES_REVENUE_SPP', {
      branchId: 'br-1',
      explicitCoaId: 'coa-global',
    });
    expect(result.id).toBe('coa-global');
  });

  it('rejects invalid explicitCoaId with Indonesian message', async () => {
    await expect(
      service.resolve(tx, 'SALES_REVENUE_SPP', { explicitCoaId: 'coa-header' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.resolve(tx, 'SALES_REVENUE_SPP', { explicitCoaId: 'coa-inactive' }),
    ).rejects.toThrow(/tidak ditemukan|tidak aktif/);
  });

  it('resolves branch mapping first, then global, then throws', async () => {
    expect((await service.resolve(tx, 'SALES_REVENUE_SPP', { branchId: 'br-1' })).id).toBe('coa-branch');
    expect((await service.resolve(tx, 'SALES_REVENUE_SPP', { branchId: 'br-2' })).id).toBe('coa-global');
    expect((await service.resolve(tx, 'SALES_REVENUE_SPP')).id).toBe('coa-global');
    await expect(service.resolve(tx, 'MISSING_KEY')).rejects.toThrow(/belum dikonfigurasi/);
  });

  it('resolves settlement accounts by payment method and line', async () => {
    expect(
      (await service.resolveSettlementAccount(tx, { branchId: 'br-1', line: 'SPP', paymentMethod: 'cash' })).id,
    ).toBe('coa-cash-spp');
    expect(
      (await service.resolveSettlementAccount(tx, { branchId: 'br-1', line: 'SRV', paymentMethod: 'cash' })).id,
    ).toBe('coa-cash-srv');
    for (const method of ['transfer', 'e-wallet', 'card', 'check']) {
      expect(
        (await service.resolveSettlementAccount(tx, { branchId: 'br-1', line: 'SPP', paymentMethod: method })).id,
      ).toBe('coa-bank-spp');
      expect(
        (await service.resolveSettlementAccount(tx, { branchId: 'br-1', line: 'SRV', paymentMethod: method })).id,
      ).toBe('coa-bank-srv');
    }
    expect(
      (await service.resolveSettlementAccount(tx, { line: 'SPP', paymentMethod: 'credit' })).id,
    ).toBe('coa-ar');
    expect(
      (await service.resolveSettlementAccount(tx, { line: 'SRV', paymentMethod: 'cash', isCreditTerm: true })).id,
    ).toBe('coa-ar');
    expect(
      (await service.resolveSettlementAccount(tx, { line: 'SPP', paymentMethod: 'deposit' })).id,
    ).toBe('coa-deposit-spp');
    expect(
      (await service.resolveSettlementAccount(tx, { line: 'SRV', paymentMethod: 'deposit' })).id,
    ).toBe('coa-deposit-srv');
    expect(
      (await service.resolveSettlementAccount(tx, {
        branchId: 'br-1',
        line: 'SPP',
        paymentMethod: 'cash',
        explicitCoaId: 'coa-global',
      })).id,
    ).toBe('coa-global');
    await expect(
      service.resolveSettlementAccount(tx, { branchId: 'br-1', line: 'SPP', paymentMethod: 'voucher' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('resolves by code only for active non-header leaves', async () => {
    expect((await service.resolveByCode(tx, '1103-001')).id).toBe('coa-ar');
    await expect(service.resolveByCode(tx, '1100')).rejects.toThrow(BadRequestException);
    await expect(service.resolveByCode(tx, '1101-001')).rejects.toThrow(/tidak ditemukan atau tidak aktif/);
    await expect(service.resolveByCode(tx, '9999-999')).rejects.toThrow(BadRequestException);
  });
});
