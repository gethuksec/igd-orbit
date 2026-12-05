import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Request,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { WarehousesService } from './warehouses.service';
import { StockCorrectionsService } from './stock-corrections.service';
import { JwtAuthGuard, RolesGuard } from '../../shared/guards';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions, Roles } from '../../shared/decorators';
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  ListWarehousesDto,
  ListCorrectionsDto,
  UpdateRackCapacityDto,
  MarkRackFullDto,
  TransferAvalonDto,
  AvalonCapacityDto,
  RequestStockCorrectionDto,
  ReviewStockCorrectionDto,
} from './dto';

/**
 * Warehouses Controller
 * Handles warehouse management endpoints (D2)
 */
@Controller('warehouses')
@UseGuards(JwtAuthGuard)
export class WarehousesController {
  constructor(
    private readonly warehousesService: WarehousesService,
    private readonly correctionsService: StockCorrectionsService,
  ) {}

  /**
   * List all warehouses
   * GET /api/v1/warehouses
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA, SODO
   */
  @Get()
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async findAll(@Query() query: ListWarehousesDto) {
    try {
      return await this.warehousesService.findAll(query);
    } catch (error) {
      console.error('Error in warehouses.findAll:', error);
      throw error;
    }
  }

  /**
   * Get active warehouses (flat list for dropdowns — D2)
   * GET /api/v1/warehouses/active?outletId=
   * Permissions: same as list
   */
  @Get('active')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async findActive(
    @Query('outletId') outletId?: string,
    @Query('includeSystem') includeSystem?: string,
  ) {
    return this.warehousesService.findActive(outletId, includeSystem === 'true');
  }

  /**
   * Rack default capacity (IGDERP-324 R3/R4)
   * GET /api/v1/warehouses/rack-settings/default-capacity
   * NOTE: static route — registered before ':id' so Express doesn't swallow it.
   */
  @Get('rack-settings/default-capacity')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async getRackDefaultCapacity() {
    return this.warehousesService.getRackDefaultCapacity();
  }

  /**
   * Update rack default capacity (IGDERP-324 R4)
   * PUT /api/v1/warehouses/rack-settings/default-capacity
   * Hard gate: SUPERADMIN (bypass) + OWNER + MU. Permission key
   * inventory.rack.capacity.edit is additionally checked when the permission
   * guard feature flag is on (selector-managed via RolePermissionPage).
   */
  @Put('rack-settings/default-capacity')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('SUPERADMIN', 'OWNER', 'MU')
  @Permissions('inventory.rack.capacity.edit')
  async setRackDefaultCapacity(@Body() dto: UpdateRackCapacityDto, @Request() req: any) {
    return this.warehousesService.setRackDefaultCapacity(
      dto.defaultCapacity,
      req.user?.id ?? 'system',
      dto.correctionThreshold,
    );
  }

  /**
   * Global correction log (IGDERP-339)
   * GET /api/v1/warehouses/corrections?warehouseId=&status=&kind=&from=&to=
   * NOTE: static route — registered before ':id' so Express doesn't swallow it.
   */
  @Get('corrections')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async listCorrections(@Query() query: ListCorrectionsDto) {
    return this.correctionsService.listCorrections(query);
  }

  /**
   * Export the filtered correction log as XLSX (IGDERP-339)
   * GET /api/v1/warehouses/corrections/export?...
   * NOTE: static route — registered before ':id' so Express doesn't swallow it.
   */
  @Get('corrections/export')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async exportCorrections(@Query() query: ListCorrectionsDto, @Res() res: Response): Promise<void> {
    const buffer = await this.correctionsService.exportCorrectionsXlsx(query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="koreksi-stok.xlsx"');
    res.send(buffer);
  }

  /**
   * Approve a pending correction and apply its stock effect (IGDERP-339)
   * POST /api/v1/warehouses/corrections/:correctionId/approve
   */
  @Post('corrections/:correctionId/approve')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('SUPERADMIN', 'OWNER', 'MU')
  @Permissions('inventory.rack.correction.review')
  async approveCorrection(@Param('correctionId') correctionId: string, @Request() req: any) {
    return this.correctionsService.approveCorrection(correctionId, req.user?.id ?? 'system');
  }

  /**
   * Reject a pending correction — no stock effect (IGDERP-339)
   * POST /api/v1/warehouses/corrections/:correctionId/reject
   */
  @Post('corrections/:correctionId/reject')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('SUPERADMIN', 'OWNER', 'MU')
  @Permissions('inventory.rack.correction.review')
  async rejectCorrection(
    @Param('correctionId') correctionId: string,
    @Body() dto: ReviewStockCorrectionDto,
    @Request() req: any,
  ) {
    return this.correctionsService.rejectCorrection(correctionId, req.user?.id ?? 'system', dto.notes);
  }

  /**
   * File a per-avalon correction (IGDERP-339)
   * POST /api/v1/warehouses/:id/racks/:rackId/corrections
   */
  @Post(':id/racks/:rackId/corrections')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  @Permissions('inventory.rack.correction.request')
  async requestCorrection(
    @Param('id') id: string,
    @Param('rackId') rackId: string,
    @Body() dto: RequestStockCorrectionDto,
    @Request() req: any,
  ) {
    return this.correctionsService.requestCorrection(id, rackId, dto, req.user?.id ?? 'system');
  }

  /**
   * Correction history for one avalon (IGDERP-339)
   * GET /api/v1/warehouses/:id/racks/:rackId/corrections?productId=
   */
  @Get(':id/racks/:rackId/corrections')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async listRackCorrections(
    @Param('id') id: string,
    @Param('rackId') rackId: string,
    @Query('productId') productId?: string,
  ) {
    return this.correctionsService.listByRack(id, rackId, productId);
  }

  /**
   * List racks of a central warehouse (IGDERP-324 R3)
   * GET /api/v1/warehouses/:id/racks?search=
   */
  @Get(':id/racks')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async listRacks(@Param('id') id: string, @Query('search') search?: string) {
    return this.warehousesService.listRacks(id, search);
  }

  /**
   * Rack detail with contents (IGDERP-324 R3, Rak modal)
   * GET /api/v1/warehouses/:id/racks/:rackId
   */
  @Get(':id/racks/:rackId')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async getRack(@Param('id') id: string, @Param('rackId') rackId: string) {
    return this.warehousesService.getRack(id, rackId);
  }

  /**
   * Tandai-penuh toggle for an avalon (IGDERP-342, reversible)
   * PATCH /api/v1/warehouses/:id/racks/:rackId/mark-full
   */
  @Patch(':id/racks/:rackId/mark-full')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async setAvalonMarkedFull(
    @Param('id') id: string,
    @Param('rackId') rackId: string,
    @Body() dto: MarkRackFullDto,
  ) {
    return this.warehousesService.setAvalonMarkedFull(id, rackId, dto.isMarkedFull);
  }

  /**
   * Transfer stock between avalons, same warehouse (IGDERP-344)
   * POST /api/v1/warehouses/:id/racks/:rackId/transfer
   */
  @Post(':id/racks/:rackId/transfer')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  @HttpCode(HttpStatus.OK)
  async transferAvalonStock(
    @Param('id') id: string,
    @Param('rackId') rackId: string,
    @Body() dto: TransferAvalonDto,
  ) {
    return this.warehousesService.transferAvalonStock(id, rackId, dto);
  }

  /**
   * Per-avalon capacity edit, max 30 (IGDERP-344)
   * PATCH /api/v1/warehouses/:id/racks/:rackId/capacity
   */
  @Patch(':id/racks/:rackId/capacity')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async setAvalonCapacity(
    @Param('id') id: string,
    @Param('rackId') rackId: string,
    @Body() dto: AvalonCapacityDto,
  ) {
    return this.warehousesService.setAvalonCapacity(id, rackId, dto.capacity);
  }

  /**
   * Delete an empty avalon (IGDERP-345 follow-up)
   * DELETE /api/v1/warehouses/:id/racks/:rackId
   */
  @Delete(':id/racks/:rackId')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  @HttpCode(HttpStatus.OK)
  async deleteAvalon(@Param('id') id: string, @Param('rackId') rackId: string) {
    return this.warehousesService.deleteAvalon(id, rackId);
  }

  /**
   * List physical racks of a central warehouse (IGDERP-342)
   * GET /api/v1/warehouses/:id/physical-racks?search=
   */
  @Get(':id/physical-racks')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async listPhysicalRacks(@Param('id') id: string, @Query('search') search?: string) {
    return this.warehousesService.listPhysicalRacks(id, search);
  }

  /**
   * Manual pre-create of an empty physical rack (IGDERP-342)
   * POST /api/v1/warehouses/:id/physical-racks
   */
  @Post(':id/physical-racks')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  @HttpCode(HttpStatus.CREATED)
  async createPhysicalRack(@Param('id') id: string) {
    return this.warehousesService.createPhysicalRack(id);
  }

  /**
   * Physical-rack detail with avalons + contents (IGDERP-342)
   * GET /api/v1/warehouses/:id/physical-racks/:prId
   */
  @Get(':id/physical-racks/:prId')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async getPhysicalRack(@Param('id') id: string, @Param('prId') prId: string) {
    return this.warehousesService.getPhysicalRack(id, prId);
  }

  /**
   * Get warehouse detail
   * GET /api/v1/warehouses/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA, SODO
   */
  @Get(':id')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async findById(@Param('id') id: string) {
    return this.warehousesService.findById(id);
  }

  /**
   * Create warehouse
   * POST /api/v1/warehouses
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CSO', 'CMO', 'SPV', 'HS', 'ASA')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createWarehouseDto: CreateWarehouseDto) {
    return this.warehousesService.create(createWarehouseDto);
  }

  /**
   * Update warehouse
   * PUT /api/v1/warehouses/:id
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CSO', 'CMO', 'SPV', 'HS', 'ASA')
  async update(
    @Param('id') id: string,
    @Body() updateWarehouseDto: UpdateWarehouseDto,
  ) {
    return this.warehousesService.update(id, updateWarehouseDto);
  }

  /**
   * Delete warehouse (soft delete)
   * DELETE /api/v1/warehouses/:id
   * Permissions: OWNER, CSO, SPV
   */
  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CSO', 'SPV')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.warehousesService.delete(id);
  }
}
