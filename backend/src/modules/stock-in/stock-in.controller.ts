import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { StockInService } from './stock-in.service';
import { CreateStockInDto } from './dto/create-stock-in.dto';
import { ConfirmImportDto } from './dto/confirm-import.dto';

@Controller('stock-in')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StockInController {
  constructor(private readonly stockInService: StockInService) {}

  /**
   * Create a Stock In document.
   * POST /api/v1/stock-in
   */
  @Post()
  @Permissions('inventory.stock_in.create')
  async create(@Body() dto: CreateStockInDto, @Request() req: any) {
    resolveBranchFilter(req, dto.outletId);
    return this.stockInService.create(dto, req.user.id, req);
  }

  /** Supporting list: active GOOD outlet warehouses (optionally by outlet). */
  @Get('warehouses')
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async warehouses(@Query('outletId') outletId: string | undefined, @Request() req: any) {
    resolveBranchFilter(req, outletId);
    return this.stockInService.findGoodWarehouses(outletId, req);
  }

  /** Supporting list: product search with pricing defaults. */
  @Get('products')
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async products(
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    return this.stockInService.searchProducts(q, limit ? parseInt(limit, 10) : 15);
  }

  /** Supporting list: active customer tiers (Silver/Gold/Platinum). */
  @Get('tiers')
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async tiers(@Request() req: any) {
    resolveBranchFilter(req);
    return this.stockInService.getTiers();
  }

  /**
   * IGDERP-97 (I4) — Excel import/export. Template === export columns
   * (round-trip). Uploaded files are parsed in memory, never stored.
   */
  @Get('import/template')
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async importTemplate(@Request() req: any, @Res() res: Response) {
    resolveBranchFilter(req);
    const buffer = await this.stockInService.buildImportTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-stok-masuk.xlsx"',
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @Post('import/preview')
  @Permissions('inventory.stock_in.create')
  @UseInterceptors(FileInterceptor('file'))
  async importPreview(@UploadedFile() file: any, @Request() req: any) {
    resolveBranchFilter(req);
    if (!file?.buffer) throw new BadRequestException('File Excel wajib diunggah');
    return this.stockInService.previewImport(file.buffer);
  }

  @Post('import/confirm')
  @Permissions('inventory.stock_in.create')
  async importConfirm(@Body() dto: ConfirmImportDto, @Request() req: any) {
    resolveBranchFilter(req, dto.outletId);
    return this.stockInService.confirmImport(dto, req.user.id, req);
  }

  @Get('export')
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async exportSnapshot(
    @Query('warehouseId') warehouseId: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    resolveBranchFilter(req);
    if (!warehouseId) throw new BadRequestException('warehouseId wajib diisi');
    const { buffer, filename } = await this.stockInService.exportSnapshot(warehouseId, req);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  /** List Stock In documents (paginated, filters). */
  @Get()
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async findAll(@Query() query: any, @Request() req: any) {
    const filter = resolveBranchFilter(req, query.outletId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockInService.findAll(
      {
        page: query.page ? parseInt(query.page, 10) : undefined,
        limit: query.limit ? parseInt(query.limit, 10) : undefined,
        outletId: query.outletId,
        branchIds,
        warehouseId: query.warehouseId,
        supplierId: query.supplierId,
        operator: query.operator,
        startDate: query.startDate,
        endDate: query.endDate,
      },
      req,
    );
  }

  /** Detail of a Stock In document. */
  @Get(':id')
  @Permissions('inventory.stock_in.view', 'inventory.stock_in.create', 'inventory.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.stockInService.findById(id, req);
  }
}
