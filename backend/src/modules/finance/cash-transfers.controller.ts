import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Request,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../common/branch-access.util';
import { CreateCashTransferDto } from './dto/create-cash-transfer.dto';
import { ReverseJournalEntryDto } from './dto/reverse-journal-entry.dto';
import { CashTransfersService } from './services/cash-transfers.service';

@Controller('cash-transfers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CashTransfersController {
  constructor(private readonly cashTransfersService: CashTransfersService) {}

  private resolveUserBranchId(user: any): string | undefined {
    const direct =
      typeof user?.branchId === 'string' ? user.branchId.trim() : '';
    if (direct) return direct;
    if (Array.isArray(user?.branchIds)) {
      const first = user.branchIds.find(
        (id: unknown): id is string =>
          typeof id === 'string' && id.trim().length > 0,
      );
      if (first) return first.trim();
    }
    return undefined;
  }

  @Get('balance-preview')
  @Permissions(
    'finance.cash_transfer.view',
    'finance.cash_transfer.create',
    'finance.journal.view',
    'finance.journal.create',
    'finance.*.view',
  )
  async balancePreview(
    @Request() req: any,
    @Query('accountId') accountId?: string,
    @Query('asOfDate') asOfDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const normalizedBranchId = branchId?.trim() || undefined;
    const branchFilter = resolveBranchFilter(req, normalizedBranchId);
    return this.cashTransfersService.getBalancePreview(
      accountId ?? '',
      asOfDate ?? '',
      branchFilter,
    );
  }

  @Get()
  @Permissions(
    'finance.cash_transfer.view',
    'finance.cash_transfer.create',
    'finance.journal.view',
    'finance.journal.create',
    'finance.*.view',
  )
  async findAll(
    @Request() req: any,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(
      req,
      branchId?.trim() || undefined,
    );
    return this.cashTransfersService.findAll({
      startDate,
      endDate,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      branchFilter,
    });
  }

  @Post()
  @Permissions('finance.cash_transfer.create', 'finance.journal.create')
  async create(@Body() dto: CreateCashTransferDto, @Request() req: any) {
    const userBranchId = this.resolveUserBranchId(req.user);
    const targetBranchId = dto.branch_id?.trim() || userBranchId;
    if (targetBranchId) {
      assertBranchAllowed(req, targetBranchId);
    }
    return this.cashTransfersService.create(dto, req.user?.id, userBranchId);
  }

  @Post(':id/reverse')
  @Permissions('finance.cash_transfer.create', 'finance.journal.create')
  async reverse(
    @Param('id') id: string,
    @Body() dto: ReverseJournalEntryDto,
    @Request() req: any,
  ) {
    await this.cashTransfersService.assertTransferBranchAccess(id, req);
    return this.cashTransfersService.reverse(id, dto, req.user?.id);
  }

  @Post(':id/attachment')
  @Permissions('finance.cash_transfer.create', 'finance.journal.create')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async uploadAttachment(
    @Param('id') id: string,
    @Request() req: any,
    @UploadedFile()
    file?: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
  ) {
    if (!file) {
      throw new BadRequestException('Attachment file is required (field: file)');
    }
    await this.cashTransfersService.assertTransferBranchAccess(id, req);
    return this.cashTransfersService.uploadAttachment(id, file);
  }

  @Delete(':id/attachment')
  @Permissions('finance.cash_transfer.create', 'finance.journal.create')
  async deleteAttachment(@Param('id') id: string, @Request() req: any) {
    await this.cashTransfersService.assertTransferBranchAccess(id, req);
    return this.cashTransfersService.deleteAttachment(id);
  }
}
