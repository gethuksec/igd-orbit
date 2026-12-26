import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { PurchaseOrdersService } from './services/purchase-orders.service';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from './dto/update-purchase-order.dto';
import { ApprovePurchaseOrderDto } from './dto/approve-purchase-order.dto';
import { RejectPurchaseOrderDto } from './dto/reject-purchase-order.dto';

interface ExpressRequest extends Request {
  user: {
    id: string;
    roles: string[];
    permissions?: string[];
    branchIds?: string[];
  };
}

@Controller('purchasing/purchase-orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PurchaseOrdersController {
  constructor(private readonly purchaseOrdersService: PurchaseOrdersService) {}

  @Post()
  @Permissions('purchasing.po.create', 'purchasing.edit_after_approval')
  async create(@Body() dto: CreatePurchaseOrderDto, @Request() req: ExpressRequest) {
    resolveBranchFilter(req, dto.branch_id);
    return this.purchaseOrdersService.create(dto, req.user.id, req);
  }

  @Get()
  @Permissions('purchasing.po.view', 'purchasing.po.create', 'purchasing.po.approve', 'purchasing.approval.view', 'purchasing.*.view', 'report.purchase.view')
  async findAll(
    @Request() req: ExpressRequest & { user: any },
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('supplierId') supplierId?: string,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const filter = resolveBranchFilter(req, branchId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.purchaseOrdersService.findAll(
      {
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
        search,
        status,
        supplierId,
        branchId: filter.branchId ?? branchId,
        branchIds,
        startDate,
        endDate,
      },
      req,
    );
  }

  @Get(':id')
  @Permissions('purchasing.po.view', 'purchasing.po.create', 'purchasing.po.approve', 'purchasing.approval.view', 'purchasing.*.view', 'report.purchase.view')
  async findById(@Param('id') id: string, @Request() req: ExpressRequest) {
    resolveBranchFilter(req);
    return this.purchaseOrdersService.findById(id, req);
  }

  @Put(':id')
  @Permissions('purchasing.po.create', 'purchasing.edit_after_approval')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseOrderDto,
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.purchaseOrdersService.update(id, dto, req.user.id, req);
  }

  @Post(':id/approve')
  @Permissions('purchasing.po.approve', 'purchasing.approval.view')
  async approve(
    @Param('id') id: string,
    @Body() dto: ApprovePurchaseOrderDto,
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.purchaseOrdersService.approve(
      id,
      dto,
      req.user.id,
      req.user.roles,
      req.user,
      req,
    );
  }

  @Post(':id/reject')
  @Permissions('purchasing.po.approve', 'purchasing.approval.view')
  async reject(
    @Param('id') id: string,
    @Body() dto: RejectPurchaseOrderDto,
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.purchaseOrdersService.reject(
      id,
      dto,
      req.user.id,
      req.user.roles,
      req.user,
      req,
    );
  }
}
