import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { WilayahService } from './wilayah.service';

/**
 * IGDERP-376 — nasional wilayah cascade reads.
 */
describe('WilayahService', () => {
  let service: WilayahService;
  let prisma: { province: any; regency: any; district: any };

  beforeEach(async () => {
    prisma = {
      province: { findMany: jest.fn() },
      regency: { findMany: jest.fn() },
      district: { findMany: jest.fn() },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [WilayahService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<WilayahService>(WilayahService);
  });

  afterEach(() => jest.clearAllMocks());

  it('lists provinces ordered by name', async () => {
    prisma.province.findMany.mockResolvedValue([{ code: '35', name: 'Jawa Timur' }]);
    const res = await service.listProvinces();
    expect(prisma.province.findMany).toHaveBeenCalledWith({ orderBy: { name: 'asc' } });
    expect(res).toHaveLength(1);
  });

  it('filters regencies by province + search', async () => {
    prisma.regency.findMany.mockResolvedValue([{ code: '3509', name: 'Kabupaten Jember' }]);
    await service.listRegencies('35', 'jem');
    expect(prisma.regency.findMany).toHaveBeenCalledWith({
      where: {
        provinceId: '35',
        OR: [{ name: { contains: 'jem', mode: 'insensitive' } }],
      },
      orderBy: { name: 'asc' },
    });
  });

  it('filters districts by regency without search', async () => {
    prisma.district.findMany.mockResolvedValue([]);
    await service.listDistricts('3509');
    expect(prisma.district.findMany).toHaveBeenCalledWith({
      where: { regencyId: '3509' },
      orderBy: { name: 'asc' },
    });
  });

  it('searches districts nasional with regency context', async () => {
    prisma.district.findMany.mockResolvedValue([
      {
        code: '3509010',
        name: 'Sukorambi',
        regency: { code: '3509', name: 'Kabupaten Jember', province: { name: 'Jawa Timur' } },
      },
    ]);
    const res = await service.searchDistricts('suko');
    expect(prisma.district.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { name: { contains: 'suko', mode: 'insensitive' } },
          { regency: { name: { contains: 'suko', mode: 'insensitive' } } },
          {
            regency: {
              province: { name: { contains: 'suko', mode: 'insensitive' } },
            },
          },
        ],
      },
      include: { regency: { include: { province: true } } },
      orderBy: { name: 'asc' },
      take: 20,
    });
    expect(res).toEqual([
      {
        code: '3509010',
        name: 'Sukorambi',
        regencyCode: '3509',
        regencyName: 'Kabupaten Jember',
        provinceName: 'Jawa Timur',
      },
    ]);
  });

  it('matches per-word across district, regency, and province', async () => {
    prisma.district.findMany.mockResolvedValue([
      {
        code: '3509040',
        name: 'Patrang',
        regency: { code: '3509', name: 'Kabupaten Jember', province: { name: 'Jawa Timur' } },
      },
    ]);
    const res = await service.searchDistricts('jember patrang');
    const wordFilter = (word: string) => ({
      OR: [
        { name: { contains: word, mode: 'insensitive' } },
        { regency: { name: { contains: word, mode: 'insensitive' } } },
        {
          regency: {
            province: { name: { contains: word, mode: 'insensitive' } },
          },
        },
      ],
    });
    expect(prisma.district.findMany).toHaveBeenCalledWith({
      where: { AND: [wordFilter('jember'), wordFilter('patrang')] },
      include: { regency: { include: { province: true } } },
      orderBy: { name: 'asc' },
      take: 20,
    });
    expect(res).toEqual([
      {
        code: '3509040',
        name: 'Patrang',
        regencyCode: '3509',
        regencyName: 'Kabupaten Jember',
        provinceName: 'Jawa Timur',
      },
    ]);
  });

  it('returns empty for short search queries', async () => {
    await expect(service.searchDistricts('a')).resolves.toEqual([]);
    expect(prisma.district.findMany).not.toHaveBeenCalled();
  });
});
