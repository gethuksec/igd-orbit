import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import {
  buildPerWordOrSearch,
  buildPerWordSearch,
  rankByPhrase,
} from '../../shared/services/search.utils';

/**
 * Nasional wilayah read API (IGDERP-376).
 * Source: provinces/regencies/districts seeded from ibnux/data-indonesia
 * Kemendagri codes (see backend/prisma/seeds/wilayah.seed.ts).
 * No pagination on cascade lists — full child lists are small (514 regencies
 * max, districts per regency ~dozens); FE caches per parent.
 */
export interface WilayahOption {
  code: string;
  name: string;
}

export interface DistrictSearchHit {
  code: string;
  name: string;
  regencyCode: string;
  regencyName: string;
  provinceName: string;
}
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
        ...(buildPerWordSearch(search, ['name']) ?? {}),
      },
      orderBy: { name: 'asc' },
    });
  }

  async listDistricts(regencyCode: string, search?: string) {
    return this.prisma.district.findMany({
      where: {
        regencyId: regencyCode,
        ...(buildPerWordSearch(search, ['name']) ?? {}),
      },
      orderBy: { name: 'asc' },
    });
  }

  async searchDistricts(query: string, limit = 20): Promise<DistrictSearchHit[]> {
    const q = (query || '').trim();
    if (q.length < 2) return [];
    const rows = await this.prisma.district.findMany({
      where:
        buildPerWordOrSearch(q, (word) => [
          { name: { contains: word, mode: 'insensitive' } },
          { regency: { name: { contains: word, mode: 'insensitive' } } },
          { regency: { province: { name: { contains: word, mode: 'insensitive' } } } },
        ]) ?? {},
      include: { regency: { include: { province: true } } },
      orderBy: { name: 'asc' },
      take: Math.min(Math.max(limit, 1), 50),
    });
    const hits = rows.map((d) => ({
      code: d.code,
      name: d.name,
      regencyCode: d.regency.code,
      regencyName: d.regency.name,
      provinceName: d.regency.province.name,
    }));
    // IGDERP-392: exact-phrase hits float to the top (parent names kept).
    return rankByPhrase(hits, q, (h) => [h.name, h.regencyName, h.provinceName]);
  }
}
