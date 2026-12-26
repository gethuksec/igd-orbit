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
import { ExpeditionsService } from './expeditions.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreateExpeditionDto, UpdateExpeditionDto, ListExpeditionsDto } from './dto';

/**
 * Expeditions Controller
 * Handles expedition management endpoints
 */
@Controller('expeditions')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ExpeditionsController {
  constructor(private readonly expeditionsService: ExpeditionsService) {}

  /**
   * List all expeditions
   * GET /api/v1/expeditions
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.expedition.view', 'master_data.supplier.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work')
  async findAll(@Query() query: ListExpeditionsDto) {
    try {
      return await this.expeditionsService.findAll(query);
    } catch (error) {
      console.error('Error in expeditions.findAll:', error);
      throw error;
    }
  }

  /**
   * Get expedition detail
   * GET /api/v1/expeditions/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.expedition.view', 'master_data.supplier.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work')
  async findById(@Param('id') id: string) {
    return this.expeditionsService.findById(id);
  }

  /**
   * Create expedition
   * POST /api/v1/expeditions
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.expedition.view', 'master_data.supplier.edit', 'master_data.attribute.create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createExpeditionDto: CreateExpeditionDto) {
    return this.expeditionsService.create(createExpeditionDto);
  }

  /**
   * Update expedition
   * PUT /api/v1/expeditions/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.expedition.view', 'master_data.supplier.edit', 'master_data.attribute.edit')
  async update(
    @Param('id') id: string,
    @Body() updateExpeditionDto: UpdateExpeditionDto,
  ) {
    return this.expeditionsService.update(id, updateExpeditionDto);
  }

  /**
   * Delete expedition (soft delete)
   * DELETE /api/v1/expeditions/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.expedition.view', 'master_data.supplier.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.expeditionsService.delete(id);
  }
}
