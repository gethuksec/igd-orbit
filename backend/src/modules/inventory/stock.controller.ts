import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Res,
  UseGuards,
  Request,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { StockService } from './stock.service';
import { StockAdjustmentDto } from './dto/stock-adjustment.dto';
import { ListStockDto } from './dto/list-stock.dto';
import { ListMovementsDto } from './dto/list-movements.dto';

@Controller('inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StockController {
  constructor(private readonly stockService: StockService) {}

  @Get('stock')
  @Permissions('inventory.stock.view', 'inventory.*.view', 'report.inventory.view')
  async getStockSummary(
    @Query() query: ListStockDto,
    @Request() req: any,
  ) {
    const filter = resolveBranchFilter(req, query.branchId);
    query.branchId = filter.branchId;
    query.branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockService.getStockSummary(query, req);
  }

  @Get('stock/export')
  @Permissions('inventory.stock.view', 'inventory.*.view', 'report.inventory.view')
  async exportStock(
    @Query() query: ListStockDto,
    @Query('columns') columns: string | undefined,
    @Request() req: any,
    @Res() res: Response,
  ): Promise<void> {
    // NOTE: declared before @Get('stock/:productId') to avoid route conflict.
    // Filters (search/status/threshold) ride along via ListStockDto — IGDERP-106.
    const filter = resolveBranchFilter(req, query.branchId);
    query.branchId = filter.branchId;
    query.branchIds = filter.all ? undefined : filter.branchIds;
    const csv = await this.stockService.exportStockCsv(query, columns, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="stok-${new Date().toISOString().split('T')[0]}.csv"`,
    );
    res.send('\uFEFF' + csv); // BOM for Excel UTF-8 support
  }

  @Get('stock/:productId')
  @Permissions('inventory.stock.view', 'inventory.*.view', 'report.inventory.view')
  async getProductStock(@Param('productId') productId: string, @Request() req: any) {
    const filter = resolveBranchFilter(req);
    return this.stockService.getProductStock(productId, filter);
  }

  @Post('adjustment')
  @Permissions('inventory.stock.adjust')
  async adjustStock(@Body() dto: StockAdjustmentDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.stockService.adjustStock(dto, req.user.id, req);
  }

  @Get('movements')
  @Permissions('inventory.history.view', 'inventory.stock.view', 'inventory.*.view')
  async getStockMovementHistory(
    @Query() query: ListMovementsDto,
    @Request() req: any,
  ) {
    const filter = resolveBranchFilter(req, query.branchId);
    query.branchId = filter.branchId;
    query.branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockService.getStockMovementHistory(query, req);
  }

  @Get('alerts')
  @Permissions('inventory.alert.view', 'inventory.stock.view', 'inventory.*.view')
  async getLowStockAlerts(
    @Request() req: any,
    @Query('branchId') branchId?: string,
  ) {
    const filter = resolveBranchFilter(req, branchId);
    const scopedBranchId = filter.branchId ?? (filter.all ? branchId : undefined);
    const scopedBranchIds = filter.all ? undefined : filter.branchIds;
    return this.stockService.getLowStockAlerts(scopedBranchId, scopedBranchIds);
  }
}
