import { BadRequestException, NotFoundException } from '@nestjs/common';
import { MandatoryRulesService } from './mandatory-rules.service';
import {
  POS_MANDATORY_FIELDS,
  SERVICE_MANDATORY_FIELDS,
} from './mandatory-fields.catalog';

/**
 * IGDERP-329/330 — MandatoryRulesService unit tests (mocked Prisma).
 */
describe('MandatoryRulesService (IGDERP-329/330)', () => {
  const ROLE_ID = 'role-cr';
  let prisma: any;
  let service: MandatoryRulesService;

  beforeEach(() => {
    prisma = {
      role: { findUnique: jest.fn() },
      mandatoryRule: {
        findMany: jest.fn(),
        upsert: jest.fn(),
      },
      $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
    };
    service = new MandatoryRulesService(prisma);
  });

  it('exposes the 28-row POS catalog', () => {
    expect(POS_MANDATORY_FIELDS).toHaveLength(28);
    expect(POS_MANDATORY_FIELDS.map((f) => f.key)).toContain('pelanggan');
  });

  it('exposes tanggal_terima in the service catalog', () => {
    expect(SERVICE_MANDATORY_FIELDS).toContainEqual({
      key: 'tanggal_terima',
      label: 'Boleh pilih tanggal terima (OFF = terkunci hari ini)',
    });
  });

  it('getRules merges catalog with stored overrides and counts required', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: ROLE_ID, code: 'CR' });
    prisma.mandatoryRule.findMany.mockResolvedValue([
      { fieldKey: 'pelanggan', isRequired: true },
      { fieldKey: 'metode_bayar', isRequired: true },
    ]);
    const res = await service.getRules(ROLE_ID, 'pos');
    expect(res.total).toBe(28);
    expect(res.requiredCount).toBe(2);
    expect(res.items).toHaveLength(28);
    expect(res.items[0]).toEqual({
      fieldKey: 'outlet',
      label: 'Outlet transaksi berjalan terisi otomatis',
      sortOrder: 0,
      isRequired: false,
    });
    const pelanggan = res.items.find((i) => i.fieldKey === 'pelanggan');
    expect(pelanggan?.isRequired).toBe(true);
  });

  it('getRules rejects unknown role', async () => {
    prisma.role.findUnique.mockResolvedValue(null);
    await expect(service.getRules('nope', 'pos')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.role.findUnique).toHaveBeenCalledWith({
      where: { id: 'nope', deletedAt: null },
    });
  });

  it('getRules rejects soft-deleted role', async () => {
    prisma.role.findUnique.mockResolvedValue(null);
    await expect(service.getRules('deleted', 'pos')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.role.findUnique).toHaveBeenCalledWith({
      where: { id: 'deleted', deletedAt: null },
    });
  });

  it('getRules rejects unknown menu', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: ROLE_ID });
    await expect(service.getRules(ROLE_ID, 'hr')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('toggle upserts a single switch flip', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: ROLE_ID });
    prisma.mandatoryRule.upsert.mockResolvedValue({ id: 'm1', isRequired: true });
    const row = await service.toggle({
      roleId: ROLE_ID,
      menuKey: 'pos',
      fieldKey: 'pelanggan',
      isRequired: true,
    });
    expect(row.isRequired).toBe(true);
    expect(prisma.mandatoryRule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          roleId_menuKey_fieldKey: { roleId: ROLE_ID, menuKey: 'pos', fieldKey: 'pelanggan' },
        },
      }),
    );
  });

  it('toggle rejects unknown field key', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: ROLE_ID });
    await expect(
      service.toggle({ roleId: ROLE_ID, menuKey: 'pos', fieldKey: 'gaji', isRequired: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.mandatoryRule.upsert).not.toHaveBeenCalled();
  });

  it('bulkUpdate upserts every item in one transaction', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: ROLE_ID });
    prisma.mandatoryRule.upsert.mockImplementation(({ create }: any) => Promise.resolve(create));
    await service.bulkUpdate({
      roleId: ROLE_ID,
      menuKey: 'pos',
      items: [
        { fieldKey: 'pelanggan', isRequired: true },
        { fieldKey: 'outlet', isRequired: false },
      ],
    });
    expect(prisma.mandatoryRule.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
