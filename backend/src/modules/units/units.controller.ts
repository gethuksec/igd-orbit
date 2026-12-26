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
import { UnitsService } from './units.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreateUnitDto, UpdateUnitDto, ListUnitsDto } from './dto';

/**
 * Units Controller
 * Handles unit management endpoints
 */
@Controller('units')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UnitsController {
  constructor(private readonly unitsService: UnitsService) {}

  /**
   * List all units
   * GET /api/v1/units
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.unit.view', 'master_data.product.view', 'master_data.*.view')
  async findAll(@Query() query: ListUnitsDto) {
    try {
      return await this.unitsService.findAll(query);
    } catch (error) {
      console.error('Error in units.findAll:', error);
      throw error;
    }
  }

  /**
   * Generate a fresh unique unit code for the popup Generate button.
   * GET /api/v1/units/generate-code
   * NOTE: registered before ':id' — Express matches routes in order.
   */
  @Get('generate-code')
  @Permissions('master_data.unit.view', 'master_data.product.view', 'master_data.*.view')
  async generateCode() {
    return { code: await this.unitsService.generateCode() };
  }

  /**
   * Get unit detail
   * GET /api/v1/units/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.unit.view', 'master_data.product.view', 'master_data.*.view')
  async findById(@Param('id') id: string) {
    return this.unitsService.findById(id);
  }

  /**
   * Create unit
   * POST /api/v1/units
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.unit.view', 'master_data.product.edit', 'master_data.attribute.create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createUnitDto: CreateUnitDto) {
    return this.unitsService.create(createUnitDto);
  }

  /**
   * Update unit
   * PUT /api/v1/units/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.unit.view', 'master_data.product.edit', 'master_data.attribute.edit')
  async update(
    @Param('id') id: string,
    @Body() updateUnitDto: UpdateUnitDto,
  ) {
    return this.unitsService.update(id, updateUnitDto);
  }

  /**
   * Delete unit (soft delete)
   * DELETE /api/v1/units/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.unit.view', 'master_data.product.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.unitsService.delete(id);
  }
}
