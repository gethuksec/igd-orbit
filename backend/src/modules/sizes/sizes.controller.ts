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
import { SizesService } from './sizes.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreateSizeDto, UpdateSizeDto, ListSizesDto } from './dto';

/**
 * Sizes Controller
 * Handles size management endpoints
 */
@Controller('sizes')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SizesController {
  constructor(private readonly sizesService: SizesService) {}

  /**
   * List all sizes
   * GET /api/v1/sizes
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.size.view', 'master_data.product.view', 'master_data.*.view')
  async findAll(@Query() query: ListSizesDto) {
    try {
      return await this.sizesService.findAll(query);
    } catch (error) {
      console.error('Error in sizes.findAll:', error);
      throw error;
    }
  }

  /**
   * Generate a fresh unique size code for the popup Generate button.
   * GET /api/v1/sizes/generate-code
   * NOTE: registered before ':id' — Express matches routes in order.
   */
  @Get('generate-code')
  @Permissions('master_data.size.view', 'master_data.product.view', 'master_data.*.view')
  async generateCode() {
    return { code: await this.sizesService.generateCode() };
  }

  /**
   * Get size detail
   * GET /api/v1/sizes/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.size.view', 'master_data.product.view', 'master_data.*.view')
  async findById(@Param('id') id: string) {
    return this.sizesService.findById(id);
  }

  /**
   * Create size
   * POST /api/v1/sizes
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.size.view', 'master_data.product.edit', 'master_data.attribute.create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createSizeDto: CreateSizeDto) {
    return this.sizesService.create(createSizeDto);
  }

  /**
   * Update size
   * PUT /api/v1/sizes/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.size.view', 'master_data.product.edit', 'master_data.attribute.edit')
  async update(
    @Param('id') id: string,
    @Body() updateSizeDto: UpdateSizeDto,
  ) {
    return this.sizesService.update(id, updateSizeDto);
  }

  /**
   * Delete size (soft delete)
   * DELETE /api/v1/sizes/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.size.view', 'master_data.product.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.sizesService.delete(id);
  }
}
