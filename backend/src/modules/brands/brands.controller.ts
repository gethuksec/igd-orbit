import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { BrandsService } from './brands.service';
import { JwtAuthGuard, PermissionsGuard, RolesGuard } from '../../shared/guards';
import { Permissions, Roles } from '../../shared/decorators';
import { CreateBrandDto, UpdateBrandDto, ListBrandsDto } from './dto';

const BRANDS_READ_PERMS = [
  'master_data.brand.view',
  'master_data.product.view',
  'master_data.*.view',
  'action.service.smart_repair.create',
  'action.service.smart_repair.work',
  'action.service.smart_repair.queue_all',
  'service.order.view',
  'action.pos.create',
  'action.pos.edit',
];

/**
 * Brands Controller
 * Handles brand management endpoints
 */
@Controller('brands')
@UseGuards(JwtAuthGuard)
export class BrandsController {
  constructor(private readonly brandsService: BrandsService) {}

  /**
   * List all brands
   * GET /api/v1/brands
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...BRANDS_READ_PERMS)
  async findAll(@Query() query: ListBrandsDto) {
    try {
      return await this.brandsService.findAll(query);
    } catch (error) {
      console.error('Error in brands.findAll:', error);
      throw error;
    }
  }

  /**
   * Generate a fresh unique brand code for the popup Generate button.
   * GET /api/v1/brands/generate-code
   * NOTE: registered before ':id' — Express matches routes in order.
   */
  @Get('generate-code')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...BRANDS_READ_PERMS)
  async generateCode() {
    return { code: await this.brandsService.generateCode() };
  }

  /**
   * Get brand detail
   * GET /api/v1/brands/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...BRANDS_READ_PERMS)
  async findById(@Param('id') id: string) {
    return this.brandsService.findById(id);
  }

  /**
   * Create brand
   * POST /api/v1/brands
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @UseGuards(RolesGuard)
  @Roles('CSO', 'CMO', 'SPV', 'HS', 'ASA')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createBrandDto: CreateBrandDto) {
    return this.brandsService.create(createBrandDto);
  }

  /**
   * Update brand
   * PUT /api/v1/brands/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @UseGuards(RolesGuard)
  @Roles('CSO', 'CMO', 'SPV', 'HS', 'ASA')
  async update(
    @Param('id') id: string,
    @Body() updateBrandDto: UpdateBrandDto,
  ) {
    return this.brandsService.update(id, updateBrandDto);
  }

  /**
   * Delete brand (soft delete)
   * DELETE /api/v1/brands/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('CSO', 'SPV')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.brandsService.delete(id);
  }
}

