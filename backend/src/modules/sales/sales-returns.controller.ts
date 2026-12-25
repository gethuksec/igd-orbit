import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SalesReturnsService } from './sales-returns.service';
import { CreateSalesReturnDto } from './dto';
import { JwtAuthGuard } from '../../shared/guards';
import { hasUserPermission } from '../../shared/utils/permissions.util';
import { resolveBranchFilter } from '../../common/branch-access.util';

const VIEW_PERMISSIONS = ['sales.retur.view'];
const CREATE_PERMISSIONS = [
  'sales.retur.create',
  'sales.return.create',
  'sales.returns.create',
];

/**
 * Sales Returns Controller — redesigned return workflow.
 * Supports per-item partial + multiple returns per invoice, manual (Tanpa
 * Faktur / konsinyasi) returns, AR/Cash split, deposit/exchange Option A,
 * dynamic Central BAD warehouse, FIFO lots, mirrored journal and proof upload.
 */
@Controller('sales-returns')
@UseGuards(JwtAuthGuard)
export class SalesReturnsController {
  constructor(private readonly salesReturnsService: SalesReturnsService) {}

  private requireAnyPermission(user: any, permissions: string[]) {
    if (!permissions.some((permission) => hasUserPermission(user, permission))) {
      throw new ForbiddenException(
        `Akses ditolak. Membutuhkan salah satu izin: ${permissions.join(', ')}`,
      );
    }
  }

  private assertResultBranchAccess(req: any, branchId?: string | null) {
    if (branchId) {
      resolveBranchFilter(req, branchId);
    }
  }

  /** POST /api/v1/sales-returns */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateSalesReturnDto, @Req() req: any) {
    this.requireAnyPermission(req.user, CREATE_PERMISSIONS);
    const branchFilter = resolveBranchFilter(req, dto.branchId);
    const result = await this.salesReturnsService.create(
      dto,
      req.user?.id,
      branchFilter,
    );
    this.assertResultBranchAccess(req, (result as any)?.branchId);
    return result;
  }

  /** POST /api/v1/sales-returns/:id/proof */
  @Post(':id/proof')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async uploadProof(
    @Param('id') id: string,
    @Req() req: any,
    @UploadedFile()
    file?: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    this.requireAnyPermission(req.user, CREATE_PERMISSIONS);
    if (!file) {
      throw new BadRequestException('File bukti retur wajib diunggah (field: file)');
    }
    const branchFilter = resolveBranchFilter(req);
    const result = await this.salesReturnsService.uploadProof(
      id,
      file,
      req.user?.id,
      branchFilter,
    );
    this.assertResultBranchAccess(req, (result as any)?.branchId);
    return result;
  }

  /** GET /api/v1/sales-returns — list (page/limit/search/filters) */
  @Get()
  async findAll(
    @Req() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('transactionId') transactionId?: string,
    @Query('branchId') branchId?: string,
    @Query('mode') mode?: string,
    @Query('settlementType') settlementType?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    this.requireAnyPermission(req.user, VIEW_PERMISSIONS);
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.salesReturnsService.findAll({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search,
      transactionId,
      branchId: branchFilter.branchId,
      branchFilter,
      mode,
      settlementType,
      startDate,
      endDate,
    });
  }

  /** GET /api/v1/sales-returns/returnable/:transactionId — MUST precede :id */
  @Get('returnable/:transactionId')
  async returnable(
    @Param('transactionId') transactionId: string,
    @Req() req: any,
  ) {
    this.requireAnyPermission(req.user, VIEW_PERMISSIONS);
    const branchFilter = resolveBranchFilter(req);
    const result = await this.salesReturnsService.returnable(
      transactionId,
      branchFilter,
    );
    this.assertResultBranchAccess(
      req,
      (result as any)?.transaction?.branchId ?? (result as any)?.branchId,
    );
    return result;
  }

  /** GET /api/v1/sales-returns/by-transaction/:transactionId */
  @Get('by-transaction/:transactionId')
  async findByTransaction(
    @Param('transactionId') transactionId: string,
    @Req() req: any,
  ) {
    this.requireAnyPermission(req.user, VIEW_PERMISSIONS);
    const branchFilter = resolveBranchFilter(req);
    const result = await this.salesReturnsService.findByTransaction(
      transactionId,
      branchFilter,
    );
    const rows = Array.isArray(result) ? result : result ? [result] : [];
    for (const row of rows) {
      this.assertResultBranchAccess(req, (row as any)?.branchId);
    }
    return result;
  }

  /** GET /api/v1/sales-returns/:id */
  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    this.requireAnyPermission(req.user, VIEW_PERMISSIONS);
    const branchFilter = resolveBranchFilter(req);
    const result = await this.salesReturnsService.findOne(id, branchFilter);
    this.assertResultBranchAccess(req, (result as any)?.branchId);
    return result;
  }
}
