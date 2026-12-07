import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { WilayahService } from './wilayah.service';
import { JwtAuthGuard } from '../../shared/guards';

/**
 * Wilayah Controller (IGDERP-376)
 * Read-only cascade for address forms (province → regency → district).
 */
@Controller('wilayah')
@UseGuards(JwtAuthGuard)
export class WilayahController {
  constructor(private readonly wilayahService: WilayahService) {}

  /**
   * List provinces
   * GET /api/v1/wilayah/provinces
   */
  @Get('provinces')
  async listProvinces() {
    return this.wilayahService.listProvinces();
  }

  /**
   * List regencies of a province
   * GET /api/v1/wilayah/regencies?provinceCode=35&search=
   */
  @Get('regencies')
  async listRegencies(
    @Query('provinceCode') provinceCode?: string,
    @Query('search') search?: string,
  ) {
    return this.wilayahService.listRegencies(provinceCode || '', search);
  }

  /**
   * Search districts nasional by name
   * GET /api/v1/wilayah/districts/search?q=suko&limit=20
   * Powers the quick add/edit customer kecamatan search — each hit carries
   * its regency/province so the UI can show `Kecamatan (Kabupaten)`.
   */
  @Get('districts/search')
  async searchDistricts(@Query('q') q?: string, @Query('limit') limit?: string) {
    return this.wilayahService.searchDistricts(q || '', limit ? parseInt(limit, 10) : 20);
  }

  /**
   * List districts of a regency
   * GET /api/v1/wilayah/districts?regencyCode=3509&search=
   */
  @Get('districts')
  async listDistricts(
    @Query('regencyCode') regencyCode?: string,
    @Query('search') search?: string,
  ) {
    return this.wilayahService.listDistricts(regencyCode || '', search);
  }
}
