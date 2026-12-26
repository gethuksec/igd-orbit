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
import { StockOutService } from './stock-out.service';
import { CreateStockOutDto } from './dto/create-stock-out.dto';
import { ConfirmImportDto } from './dto/confirm-import.dto';

@Controller('stock-out')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StockOutController {
  constructor(private readonly stockOutService: StockOutService) {}

  /**
   * Create a Stock Out document.
   * POST /api/v1/stock-out
   */
  @Post()
  @Permissions('inventory.stock_out.create')
  async create(@Body() dto: CreateStockOutDto, @Request() req: any) {
    resolveBranchFilter(req, dto.outletId);
    return this.stockOutService.create(dto, req.user.id, req);
  }

  /** Supporting list: active GOOD outlet warehouses (optionally by outlet) + Central Bad Stock. */
  @Get('warehouses')
  @Permissions('inventory.stock_out.view', 'inventory.stock_out.create', 'inventory.*.view')
  async warehouses(@Query('outletId') outletId: string | undefined, @Request() req: any) {
    resolveBranchFilter(req, outletId);
    return this.stockOutService.findSourceWarehouses(outletId, req);
  }

  /** Supporting list: product search with pricing defaults + availability in a warehouse. */
  @Get('products')
  @Permissions('inventory.stock_out.view', 'inventory.stock_out.create', 'inventory.*.view')
  async products(
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('warehouseId') warehouseId: string | undefined,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    return this.stockOutService.searchProducts(
      q,
      limit ? parseInt(limit, 10) : 15,
      warehouseId,
      req,
    );
  }

  /**
   * IGDERP-97 (I4) — Excel import/export. Template === export columns
   * (round-trip). Uploaded files are parsed in memory, never stored.
   * Over-qty rows are skipped at confirm and reported per product.
   */
  @Get('import/template')
  @Permissions('inventory.stock_out.view', 'inventory.stock_out.create', 'inventory.*.view')
  async importTemplate(@Request() req: any, @Res() res: Response) {
    resolveBranchFilter(req);
    const buffer = await this.stockOutService.buildImportTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-stok-keluar.xlsx"',
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @Post('import/preview')
  @Permissions('inventory.stock_out.create')
  @UseInterceptors(FileInterceptor('file'))
  async importPreview(
    @UploadedFile() file: any,
    @Query('warehouseId') warehouseId: string,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    if (!file?.buffer) throw new BadRequestException('File Excel wajib diunggah');
    if (!warehouseId) throw new BadRequestException('warehouseId wajib diisi');
    return this.stockOutService.previewImport(file.buffer, warehouseId, req);
  }

  @Post('import/confirm')
  @Permissions('inventory.stock_out.create')
  async importConfirm(@Body() dto: ConfirmImportDto, @Request() req: any) {
    resolveBranchFilter(req, dto.outletId);
    return this.stockOutService.confirmImport(dto, req.user.id, req);
  }

  @Get('export')
  @Permissions('inventory.stock_out.view', 'inventory.stock_out.create', 'inventory.*.view')
  async exportSnapshot(
    @Query('warehouseId') warehouseId: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    resolveBranchFilter(req);
    if (!warehouseId) throw new BadRequestException('warehouseId wajib diisi');
    const { buffer, filename } = await this.stockOutService.exportSnapshot(warehouseId, req);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  /** List Stock Out documents (paginated, filters). */
  @Get()
  @Permissions('inventory.stock_out.view', 'inventory.stock_out.create', 'inventory.*.view')
  async findAll(@Query() query: any, @Request() req: any) {
    const filter = resolveBranchFilter(req, query.outletId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockOutService.findAll(
      {
        page: query.page ? parseInt(query.page, 10) : undefined,
        limit: query.limit ? parseInt(query.limit, 10) : undefined,
        outletId: query.outletId,
        branchIds,
        warehouseId: query.warehouseId,
        operator: query.operator,
        startDate: query.startDate,
        endDate: query.endDate,
      },
      req,
    );
  }

  /** Detail of a Stock Out document. */
  @Get(':id')
  @Permissions('inventory.stock_out.view', 'inventory.stock_out.create', 'inventory.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.stockOutService.findById(id, req);
  }
}
