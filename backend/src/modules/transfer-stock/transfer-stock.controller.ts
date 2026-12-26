import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { TransferStockService } from './transfer-stock.service';
import { CreateTransferStockDto } from './dto/create-transfer-stock.dto';

@Controller('transfer-stock')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TransferStockController {
  constructor(private readonly transferStockService: TransferStockService) {}

  /**
   * Create a completed Transfer Stock (v2) document — INTRA-OUTLET only
   * (same outlet, warehouse ↔ warehouse, e.g., Gudang Service ↔ Gudang
   * Penjualan). POST /api/v1/transfer-stock
   * Operated by ASA (outlet staff); permission key inventory.transfer.
   */
  @Post()
  @Permissions('inventory.transfer.create')
  async create(@Body() dto: CreateTransferStockDto, @Request() req: any) {
    resolveBranchFilter(req, dto.outletId);
    return this.transferStockService.create(dto, req.user.id, req);
  }

  /** Supporting list: active GOOD outlet warehouses (optionally by outlet). */
  @Get('warehouses')
  @Permissions('inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.*.view')
  async warehouses(@Query('outletId') outletId: string | undefined, @Request() req: any) {
    resolveBranchFilter(req, outletId);
    return this.transferStockService.findWarehouses(outletId, req);
  }

  /** Supporting list: product search with availability in a warehouse. */
  @Get('products')
  @Permissions('inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.*.view')
  async products(
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('warehouseId') warehouseId: string | undefined,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    return this.transferStockService.searchProducts(
      q,
      limit ? parseInt(limit, 10) : 15,
      warehouseId,
      req,
    );
  }

  /** List Transfer Stock documents (paginated, filters). */
  @Get()
  @Permissions('inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.*.view')
  async findAll(@Query() query: any, @Request() req: any) {
    const filter = resolveBranchFilter(req, query.outletId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.transferStockService.findAll(
      {
        page: query.page ? parseInt(query.page, 10) : undefined,
        limit: query.limit ? parseInt(query.limit, 10) : undefined,
        outletId: query.outletId,
        branchIds,
        warehouseId: query.warehouseId,
        transferType: query.transferType,
      },
      req,
    );
  }

  /** Detail of a Transfer Stock document. */
  @Get(':id')
  @Permissions('inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.transferStockService.findById(id, req);
  }
}
