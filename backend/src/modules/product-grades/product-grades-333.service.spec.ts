import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { ProductGradesService } from './product-grades.service';
import { MASTER_CODE_PATTERN } from '../../common/master-code.util';

/**
 * IGDERP-333 — ProductGrade global CRUD + guards (mocked-Prisma unit spec).
 * Grades are globally unique by name (case-insensitive); codes are
 * global-unique 10-char [A-Z0-9].
 */
describe('ProductGradesService (IGDERP-333)', () => {
  let service: ProductGradesService;
  let prisma: any;

  const gradeRow = {
    id: 'grade-1',
    code: 'AAAAAAAAAA',
    name: 'ORI',
    isActive: true,
  };

  beforeEach(async () => {
    prisma = {
      productGrade: {
        findMany: jest.fn().mockResolvedValue([gradeRow]),
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async (args: any) => ({ id: 'grade-new', ...args.data })),
        update: jest.fn().mockImplementation(async (args: any) => ({ ...gradeRow, ...args.data })),
        count: jest.fn().mockResolvedValue(1),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductGradesService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<ProductGradesService>(ProductGradesService);
  });

  it('listGrades returns global grades ordered by name', async () => {
    await expect(service.listGrades()).resolves.toEqual([gradeRow]);
    expect(prisma.productGrade.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { name: 'asc' } }),
    );
  });

  it('listGrades supports activeOnly + search filters', async () => {
    await service.listGrades(true, 'ori');
    expect(prisma.productGrade.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true }),
        orderBy: { name: 'asc' },
      }),
    );
  });

  it('createGrade auto-generates a 10-char code when omitted', async () => {
    const created = await service.createGrade({ name: 'KW' });
    expect(created.code).toMatch(MASTER_CODE_PATTERN);
    expect(prisma.productGrade.create).toHaveBeenCalledWith({
      data: { name: 'KW', code: expect.stringMatching(MASTER_CODE_PATTERN) },
    });
  });

  it('createGrade accepts an explicit valid code', async () => {
    const created = await service.createGrade({ name: 'KW', code: 'BBBBBBBBBB' });
    expect(created.code).toBe('BBBBBBBBBB');
  });

  it('createGrade rejects globally-duplicate names (case-insensitive)', async () => {
    prisma.productGrade.findFirst.mockResolvedValue({ id: 'grade-1' });
    await expect(service.createGrade({ name: 'ori' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('createGrade rejects duplicate codes', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({ id: 'other' });
    await expect(service.createGrade({ name: 'KW', code: 'AAAAAAAAAA' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('createGrade requires a name', async () => {
    await expect(service.createGrade({ name: '  ' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('updateGrade renames and recodes', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({ ...gradeRow });
    const updated = await service.updateGrade('grade-1', { name: 'Premium', code: 'CCCCCCCCCC' });
    expect(updated).toMatchObject({ name: 'Premium', code: 'CCCCCCCCCC' });
  });

  it('updateGrade 404s unknown grades', async () => {
    prisma.productGrade.findUnique.mockResolvedValue(null);
    await expect(service.updateGrade('nope', { name: 'X' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updateGrade rejects a rename that collides globally (case-insensitive)', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({ ...gradeRow });
    prisma.productGrade.findFirst.mockResolvedValue({ id: 'grade-2' });
    await expect(service.updateGrade('grade-1', { name: 'kw' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('updateGrade blocks deactivating a grade linked to products', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({ ...gradeRow });
    prisma.product.count.mockResolvedValue(3);
    await expect(service.updateGrade('grade-1', { isActive: false })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('updateGrade allows deactivating an unlinked grade', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({ ...gradeRow });
    const updated = await service.updateGrade('grade-1', { isActive: false });
    expect(updated.isActive).toBe(false);
  });

  it('deleteGrade soft-deletes; blocked while products reference it', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({ ...gradeRow });
    await service.deleteGrade('grade-1');
    expect(prisma.productGrade.update).toHaveBeenCalledWith({
      where: { id: 'grade-1' },
      data: { isActive: false },
    });

    prisma.product.count.mockResolvedValue(1);
    await expect(service.deleteGrade('grade-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('generateGradeCode returns 10-char codes', async () => {
    await expect(service.generateGradeCode()).resolves.toMatch(MASTER_CODE_PATTERN);
  });
});
