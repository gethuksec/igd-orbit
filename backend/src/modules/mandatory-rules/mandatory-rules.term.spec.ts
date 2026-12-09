import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { MandatoryRulesService } from './mandatory-rules.service';

/**
 * IGDERP-387 — term choice gate: system Tunai always allowed; non-Tunai needs
 * the role in the term's allow-list. The term master is the single source
 * of truth (no per-menu switch).
 */
describe('MandatoryRulesService.assertTermChoice (IGDERP-387)', () => {
  let service: MandatoryRulesService;
  let prisma: any;

  const term = (overrides: any = {}) => ({
    id: 't30',
    code: 'PYM-30',
    name: '30 Hari',
    days: 30,
    isSystem: false,
    ...overrides,
  });

  beforeEach(async () => {
    prisma = {
      paymentTerm: { findFirst: jest.fn() },
      role: { findMany: jest.fn().mockResolvedValue([{ id: 'role-as-se' }]) },
      paymentTermRole: { count: jest.fn().mockResolvedValue(1) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MandatoryRulesService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<MandatoryRulesService>(MandatoryRulesService);
  });

  it('returns null when no term is chosen', async () => {
    await expect(service.assertTermChoice(undefined, ['CS'])).resolves.toBeNull();
    expect(prisma.paymentTerm.findFirst).not.toHaveBeenCalled();
  });

  it('rejects an unknown term id', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(null);
    await expect(service.assertTermChoice('nope', ['CS'])).rejects.toThrow(
      new BadRequestException('Termin tidak ditemukan'),
    );
  });

  it('always allows the system Tunai term', async () => {
    const tunai = term({ id: 'tunai', code: 'TUNAI', name: 'Tunai', days: 0, isSystem: true });
    prisma.paymentTerm.findFirst.mockResolvedValue(tunai);

    await expect(service.assertTermChoice('tunai', ['CS'])).resolves.toEqual(tunai);
    expect(prisma.paymentTermRole.count).not.toHaveBeenCalled();
  });

  it('allows a non-Tunai term listed for the caller role', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(term());

    await expect(
      service.assertTermChoice('t30', ['AS-SE']),
    ).resolves.toEqual(term());
    expect(prisma.paymentTermRole.count).toHaveBeenCalledWith({
      where: { paymentTermId: 't30', roleId: { in: ['role-as-se'] } },
    });
  });

  it('rejects a non-Tunai term when the role is not in the allow-list', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(term());
    prisma.paymentTermRole.count.mockResolvedValue(0);

    await expect(service.assertTermChoice('t30', ['CS'])).rejects.toThrow(
      new BadRequestException('Termin 30 Hari tidak tersedia untuk peran ini'),
    );
  });

  it('bypasses the allow-list for SUPERADMIN', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(term());

    await expect(
      service.assertTermChoice('t30', ['SUPERADMIN']),
    ).resolves.toEqual(term());
    expect(prisma.paymentTermRole.count).not.toHaveBeenCalled();
  });

  it('bypasses the allow-list for OWNER', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(term());

    await expect(
      service.assertTermChoice('t30', ['OWNER']),
    ).resolves.toEqual(term());
    expect(prisma.paymentTermRole.count).not.toHaveBeenCalled();
  });
});
