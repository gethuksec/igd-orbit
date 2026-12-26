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
  Request,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
  Res,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request as ExpressRequest } from 'express';
import { ColorsService } from './colors.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import {
  CreateColorDto,
  UpdateColorDto,
  ListColorsDto,
  ConfirmColorImportDto,
} from './dto';

const COLORS_READ_PERMS = [
  'master_data.color.view',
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
 * Colors Controller
 * Handles color management endpoints
 */
@Controller('colors')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ColorsController {
  constructor(private readonly colorsService: ColorsService) {}

  /**
   * List all colors
   * GET /api/v1/colors
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions(...COLORS_READ_PERMS)
  async findAll(@Query() query: ListColorsDto) {
    try {
      return await this.colorsService.findAll(query);
    } catch (error) {
      console.error('Error in colors.findAll:', error);
      throw error;
    }
  }

  /**
   * Download the color XLSX import template
   * GET /api/v1/colors/import/template
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   * NOTE: Must be before @Get(':id') to avoid route conflict
   */
  @Get('import/template')
  @Permissions(...COLORS_READ_PERMS)
  async downloadImportTemplate(@Res() res: Response): Promise<void> {
    const buffer = await this.colorsService.buildColorImportTemplate();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="template-warna.xlsx"');
    res.send(buffer);
  }

  /**
   * Preview a color XLSX import (read-only, no writes)
   * POST /api/v1/colors/import/preview
   * Permissions: CSO, CMO, SPV, ASA
   */
  @Post('import/preview')
  @Permissions('master_data.color.view', 'master_data.product.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.OK)
  async previewImport(
    @UploadedFile() file: any,
    @Body('duplicateMode') duplicateMode?: string,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File Excel wajib diunggah');
    }
    return this.colorsService.previewColorImport(
      file.buffer,
      duplicateMode === 'skip' ? 'skip' : 'overwrite',
    );
  }

  /**
   * Confirm a previewed color XLSX import
   * POST /api/v1/colors/import/confirm
   * Permissions: CSO, CMO, SPV, ASA
   */
  @Post('import/confirm')
  @Permissions('master_data.color.view', 'master_data.product.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.OK)
  async confirmImport(
    @Body() dto: ConfirmColorImportDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.colorsService.confirmColorImport(dto, req.user?.id);
  }

  /**
   * Export all active non-deleted colors as XLSX (round-trip import format)
   * GET /api/v1/colors/import/export
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   * NOTE: Must be before @Get(':id') to avoid route conflict
   */
  @Get('import/export')
  @Permissions(...COLORS_READ_PERMS)
  async exportImport(@Res() res: Response): Promise<void> {
    const buffer = await this.colorsService.exportColorsToXlsx();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="ekspor-warna.xlsx"');
    res.send(buffer);
  }

  /**
   * Get color detail
   * GET /api/v1/colors/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions(...COLORS_READ_PERMS)
  async findById(@Param('id') id: string) {
    return this.colorsService.findById(id);
  }

  /**
   * Create color
   * POST /api/v1/colors
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.color.view', 'master_data.product.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createColorDto: CreateColorDto) {
    return this.colorsService.create(createColorDto);
  }

  /**
   * Update color
   * PUT /api/v1/colors/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.color.view', 'master_data.product.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  async update(
    @Param('id') id: string,
    @Body() updateColorDto: UpdateColorDto,
  ) {
    return this.colorsService.update(id, updateColorDto);
  }

  /**
   * Delete color (soft delete)
   * DELETE /api/v1/colors/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.color.view', 'master_data.product.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.colorsService.delete(id);
  }
}
