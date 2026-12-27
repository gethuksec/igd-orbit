import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { PurchaseReturnsService } from './services/purchase-returns.service';
import { CreatePurchaseReturnDto } from './dto/create-purchase-return.dto';
import { CompletePurchaseReturnDto } from './dto/complete-purchase-return.dto';

/**
 * IGDERP-84: Purchase returns (Retur Pembelian).
 * Permissions: purchasing team + management read; purchasing team writes.
 * Guard order mirrors purchase-orders: JwtAuthGuard fills req.user, PermissionsGuard checks it.
 */
@Controller('purchasing/purchase-returns')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('purchasing.return.view', 'purchasing.*.view')
export class PurchaseReturnsController {
  constructor(
    private readonly purchaseReturnsService: PurchaseReturnsService,
  ) {}

  @Get()
  async findAll(
    @Query()
    query: {
      page?: string;
      limit?: string;
      search?: string;
      purchaseOrderId?: string;
      branchId?: string;
    },
    @Req() req: any,
  ) {
    const branchId = query.branchId === 'all' ? undefined : query.branchId;
    const filter = resolveBranchFilter(req, branchId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.purchaseReturnsService.findAll(
      {
        page: query.page ? parseInt(query.page, 10) : undefined,
        limit: query.limit ? parseInt(query.limit, 10) : undefined,
        search: query.search,
        purchaseOrderId: query.purchaseOrderId,
        branchId: filter.branchId ?? branchId,
        branchIds,
      },
      req,
    );
  }

  @Get(':id')
  async findById(@Param('id') id: string, @Req() req: any) {
    resolveBranchFilter(req);
    return this.purchaseReturnsService.findById(id, req);
  }

  @Post()
  async create(@Body() dto: CreatePurchaseReturnDto, @Req() req: any) {
    resolveBranchFilter(req);
    return this.purchaseReturnsService.create(dto, req.user.id, req);
  }

  /** Completion: goods shipped back to supplier → central-bad −qty. */
  @Post(':id/complete')
  async complete(
    @Param('id') id: string,
    @Body() dto: CompletePurchaseReturnDto,
    @Req() req: any,
  ) {
    resolveBranchFilter(req);
    return this.purchaseReturnsService.complete(id, req.user.id, dto.notes, {
      method: dto.refund_method,
      coaId: dto.refund_coa_id,
    }, req);
  }
}
