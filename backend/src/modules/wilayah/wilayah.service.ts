import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../shared/services';

/**
 * Nasional wilayah read API (IGDERP-376).
 * Source: provinces/regencies/districts seeded from ibnux/data-indonesia
 * Kemendagri codes (see backend/prisma/seeds/wilayah.seed.ts).
 * No pagination — full child lists are small (514 regencies max,
 * districts per regency ~dozens); FE caches per parent.
 */
@Injectable()
export class WilayahService {
  constructor(private readonly prisma: PrismaService) {}

  async listProvinces() {
    return this.prisma.province.findMany({ orderBy: { name: 'asc' } });
  }

  async listRegencies(provinceCode: string, search?: string) {
    return this.prisma.regency.findMany({
      where: {
        provinceId: provinceCode,
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      orderBy: { name: 'asc' },
    });
  }

  async listDistricts(regencyCode: string, search?: string) {
    return this.prisma.district.findMany({
      where: {
        regencyId: regencyCode,
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      orderBy: { name: 'asc' },
    });
  }
}
