import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { GoodsReceiptsService } from './services/goods-receipts.service';
import { CreateGoodsReceiptDto } from './dto/create-goods-receipt.dto';
import { ApproveGoodsReceiptDto } from './dto/approve-goods-receipt.dto';
import { RevisitGoodsReceiptDto, UpdateReceivingDto } from './dto/receiving.dto';

interface ExpressRequest extends Request {
  user: {
    id: string;
    roles: string[];
    permissions?: string[];
    branchIds?: string[];
  };
}

@Controller('purchasing/goods-receipts')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class GoodsReceiptsController {
  constructor(private readonly goodsReceiptsService: GoodsReceiptsService) {}

  @Post()
  @Permissions('purchasing.po.receive', 'purchasing.goods_receipt.view')
  async create(@Body() dto: CreateGoodsReceiptDto, @Request() req: ExpressRequest) {
    resolveBranchFilter(req, dto.branch_id);
    return this.goodsReceiptsService.create(dto, req.user.id, req);
  }

  @Get()
  @Permissions('purchasing.goods_receipt.view', 'purchasing.po.receive', 'purchasing.po.view', 'purchasing.*.view')
  async findAll(
    @Request() req: ExpressRequest & { user: any },
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('purchaseOrderId') purchaseOrderId?: string,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const filter = resolveBranchFilter(req, branchId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.goodsReceiptsService.findAll(
      {
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
        search,
        status,
        purchaseOrderId,
        branchId: filter.branchId ?? branchId,
        branchIds,
        startDate,
        endDate,
      },
      req,
    );
  }

  @Get(':id')
  @Permissions('purchasing.goods_receipt.view', 'purchasing.po.receive', 'purchasing.po.view', 'purchasing.*.view')
  async findById(@Param('id') id: string, @Request() req: ExpressRequest) {
    resolveBranchFilter(req);
    return this.goodsReceiptsService.findById(id, req);
  }

  @Post(':id/approve')
  @Permissions('purchasing.po.receive', 'purchasing.goods_receipt.view')
  async approve(
    @Param('id') id: string,
    @Body() dto: ApproveGoodsReceiptDto,
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.goodsReceiptsService.approve(id, dto, req.user.id, req.user.roles, req);
  }

  @Post(':id/reject')
  @Permissions('purchasing.po.receive', 'purchasing.goods_receipt.view')
  async reject(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.goodsReceiptsService.reject(id, req.user.id, body.reason, req.user.roles, req);
  }

  @Post(':id/revisit')
  @Permissions('purchasing.po.receive', 'purchasing.goods_receipt.view')
  async revisit(
    @Param('id') id: string,
    @Body() dto: RevisitGoodsReceiptDto,
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.goodsReceiptsService.revisit(id, dto, req.user.id, req.user.roles, req);
  }

  @Patch(':id/receiving')
  @Permissions('purchasing.po.receive', 'purchasing.goods_receipt.view')
  async updateReceiving(
    @Param('id') id: string,
    @Body() dto: UpdateReceivingDto,
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.goodsReceiptsService.updateReceiving(id, dto, req.user.id, req.user.roles, req);
  }

  @Post(':id/cancel')
  @Permissions('purchasing.po.receive', 'purchasing.goods_receipt.view')
  async cancel(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Request() req: ExpressRequest,
  ) {
    resolveBranchFilter(req);
    return this.goodsReceiptsService.cancel(id, req.user.id, body.reason, req);
  }
}
