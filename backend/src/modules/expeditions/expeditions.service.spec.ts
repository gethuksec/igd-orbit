import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { ExpeditionsService } from './expeditions.service';

const CODE_RE = /^[A-Z0-9]{10}$/;

/**
 * IGDERP-312 — expedition codes are 10-char alphanumeric (A-Z, 0-9),
 * add-modal carries a kode field, and keterangan (description) persists.
 */
describe('ExpeditionsService code + description (IGDERP-312)', () => {
  let service: ExpeditionsService;
  let prisma: {
    expedition: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      expedition: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExpeditionsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<ExpeditionsService>(ExpeditionsService);
  });

  describe('generateCode', () => {
    it('produces a 10-char alphanumeric code', async () => {
      prisma.expedition.findFirst.mockResolvedValue(null);
      const code = await service.generateCode();
      expect(code).toMatch(CODE_RE);
    });

    it('retries when the code already exists', async () => {
      prisma.expedition.findFirst
        .mockResolvedValueOnce({ id: 'taken' })
        .mockResolvedValue(null);
      const code = await service.generateCode();
      expect(code).toMatch(CODE_RE);
      expect(prisma.expedition.findFirst).toHaveBeenCalledTimes(2);
    });

    it('throws after 10 consecutive collisions', async () => {
      prisma.expedition.findFirst.mockResolvedValue({ id: 'taken' });
      await expect(service.generateCode()).rejects.toThrow(BadRequestException);
      expect(prisma.expedition.findFirst).toHaveBeenCalledTimes(10);
    });
  });

  describe('findAll', () => {
    it("status='inactive' enforces deletedAt null and isActive false", async () => {
      await service.findAll({ status: 'inactive' } as any);
      expect(prisma.expedition.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null, isActive: false }),
        }),
      );
    });
  });

  describe('soft-delete guards', () => {
    it('returns 404 for soft-deleted rows on read/update/delete', async () => {
      prisma.expedition.findFirst.mockResolvedValue(null);

      await expect(service.findById('gone')).rejects.toThrow(NotFoundException);
      await expect(
        service.update('gone', { name: 'X' } as any),
      ).rejects.toThrow(NotFoundException);
      await expect(service.delete('gone')).rejects.toThrow(NotFoundException);
      expect(prisma.expedition.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'gone', deletedAt: null } }),
      );
    });
  });

  describe('create', () => {
    beforeEach(() => {
      prisma.expedition.findFirst.mockResolvedValue(null); // code + name free
      prisma.expedition.create.mockImplementation(async ({ data }: any) => ({
        id: 'exp-1',
        ...data,
      }));
    });

    it('auto-generates a 10-char code when none is provided', async () => {
      const result = await service.create({ name: 'JNE' } as any);
      expect(result.code).toMatch(CODE_RE);
      expect(prisma.expedition.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ name: 'JNE', isActive: true }),
      });
    });

    it('persists keterangan (description)', async () => {
      const result = await service.create({
        name: 'JNE',
        description: 'Reguler darat',
      } as any);
      expect(result.description).toBe('Reguler darat');
    });

    it('stores null description when omitted', async () => {
      const result = await service.create({ name: 'JNE' } as any);
      expect(result.description).toBeNull();
    });
  });

  describe('update', () => {
    it('persists keterangan (description) changes', async () => {
      const current = { id: 'exp-1', code: 'ABC123DEFG', name: 'JNE' };
      prisma.expedition.findFirst.mockResolvedValue(current);
      prisma.expedition.update.mockImplementation(async ({ data }: any) => ({
        ...current,
        ...data,
      }));

      const result = await service.update('exp-1', {
        description: 'Kargo udara',
      } as any);
      expect(result.description).toBe('Kargo udara');
      expect(prisma.expedition.update).toHaveBeenCalledWith({
        where: { id: 'exp-1' },
        data: expect.objectContaining({ description: 'Kargo udara' }),
      });
    });
  });
});
