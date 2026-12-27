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
import { MutasiService } from './mutasi.service';
import { CreateMutasiDto } from './dto/create-mutasi.dto';
import { ReceiveMutasiDto, SendMutasiDto } from './dto/lifecycle-mutasi.dto';

@Controller('mutasi')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MutasiController {
  constructor(private readonly mutasiService: MutasiService) {}

  /** Create a PENDING Mutasi document (IGDERP-173 transit → receive). POST /api/v1/mutasi */
  @Post()
  @Permissions('inventory.mutasi.create')
  async create(@Body() dto: CreateMutasiDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.mutasiService.create(dto, req.user.id, req);
  }

  /** IGDERP-173: send a pending document (source OUT). */
  @Post(':id/send')
  @Permissions('inventory.mutasi.create')
  async send(@Param('id') id: string, @Body() dto: SendMutasiDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.mutasiService.send(id, dto, req.user.id, req);
  }

  /** IGDERP-173: receive a sent document (destination IN + damage booking). */
  @Post(':id/receive')
  @Permissions('inventory.mutasi.create')
  async receive(@Param('id') id: string, @Body() dto: ReceiveMutasiDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.mutasiService.receive(id, dto, req.user.id, req);
  }

  /** IGDERP-173: cancel a pending/sent document. */
  @Post(':id/cancel')
  @Permissions('inventory.mutasi.create')
  async cancel(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.mutasiService.cancel(id, req.user.id, req);
  }

  /** Supporting list: system central + outlet GOOD warehouses (with outlet). */
  @Get('warehouses')
  @Permissions('inventory.mutasi.view', 'inventory.mutasi.create', 'inventory.*.view')
  async warehouses(@Request() req: any) {
    resolveBranchFilter(req);
    return this.mutasiService.findWarehouses(req);
  }

  /** Supporting list: product search with availability in a warehouse. */
  @Get('products')
  @Permissions('inventory.mutasi.view', 'inventory.mutasi.create', 'inventory.*.view')
  async products(
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('warehouseId') warehouseId?: string,
    @Request() req?: any,
  ) {
    resolveBranchFilter(req);
    return this.mutasiService.searchProducts(
      q,
      limit ? parseInt(limit, 10) : 15,
      warehouseId,
      req,
    );
  }

  /**
   * Supporting: destination availability per line for the create form
   * (IGDERP-173 §2: "form mutasi menampilkan stok asal + stok tujuan").
   */
  @Get('destination-stock')
  @Permissions('inventory.mutasi.view', 'inventory.mutasi.create', 'inventory.*.view')
  async destinationStock(
    @Query('warehouseId') warehouseId: string,
    @Query('productIds') productIds: string | undefined,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    const ids = (productIds || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.mutasiService.findDestinationStock(warehouseId, ids, req);
  }

  /** List Mutasi documents (paginated, filters). */
  @Get()
  @Permissions('inventory.mutasi.view', 'inventory.mutasi.create', 'inventory.*.view')
  async findAll(@Query() query: any, @Request() req: any) {
    const filter = resolveBranchFilter(req, query.outletId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.mutasiService.findAll(
      {
        page: query.page ? parseInt(query.page, 10) : undefined,
        limit: query.limit ? parseInt(query.limit, 10) : undefined,
        outletId: query.outletId,
        branchIds,
        warehouseId: query.warehouseId,
        status: query.status,
      },
      req,
    );
  }

  /** Detail of a Mutasi document. */
  @Get(':id')
  @Permissions('inventory.mutasi.view', 'inventory.mutasi.create', 'inventory.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.mutasiService.findById(id, req);
  }
}
