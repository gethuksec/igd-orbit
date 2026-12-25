import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  Res,
  StreamableFile,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  BadRequestException,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { SalesTransactionsService } from './sales-transactions.service';
import { JwtAuthGuard, RolesGuard } from '../../shared/guards';
import { Roles } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import {
  CreateSalesTransactionDto,
  VoidTransactionDto,
  HoldTransactionDto,
} from './dto';

/**
 * Sales Transactions Controller
 * Handles POS transaction endpoints
 */
@Controller('sales/transactions')
@UseGuards(JwtAuthGuard)
export class SalesTransactionsController {
  constructor(private readonly salesTransactionsService: SalesTransactionsService) {}

  /**
   * Create POS transaction
   * POST /api/v1/sales/transactions
   * Permissions: CS, CR, HS, SPV
   */
  @Post()
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() createDto: CreateSalesTransactionDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // Validate branch access: use branch from DTO but enforce against user branchIds
    const { branchId } = resolveBranchFilter(req, createDto.branchId);
    if (!branchId) {
      throw new BadRequestException('branchId is required for creating transactions.');
    }

    return this.salesTransactionsService.create(createDto, req.user.id, branchId, req.user.roles ?? []);
  }

  /**
   * List transactions
   * GET /api/v1/sales/transactions
   * Permissions: All authenticated users
   */
  @Get()
  async findAll(
    @Query() query: any,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // Branch scope: explicit branch, or all accessible branches when absent
    // (client decision 22-Agu-2026 §1: "Semua Cabang" is the default).
    const branchFilter = resolveBranchFilter(req, query.branchId);
    const finalQuery = {
      ...query,
      branchId: branchFilter.branchId,
      branchFilter,
    };
    return this.salesTransactionsService.findAll(finalQuery);
  }

  /**
   * Download transaction XLSX import template (master-fed outlet/warehouse anchors)
   * GET /api/v1/sales/transactions/import/template
   * NOTE: must sit before ':id' routes (Express order pitfall).
   */
  @Get('import/template')
  async downloadImportTemplate(@Res() res: any) {
    const buffer = await this.salesTransactionsService.buildTransactionImportTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-import-transaksi.xlsx"',
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  /**
   * Preview transaction XLSX import (read-only, no writes)
   * POST /api/v1/sales/transactions/import/preview
   */
  @Post('import/preview')
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  @UseInterceptors(FileInterceptor('file'))
  async previewImport(@UploadedFile() file: any) {
    if (!file?.buffer) throw new BadRequestException('File .xlsx wajib diunggah (field: file)');
    try {
      return await this.salesTransactionsService.previewTransactionImport(file.buffer);
    } catch (e: any) {
      throw new BadRequestException(e?.message || 'File tidak valid');
    }
  }

  /**
   * Confirm a previewed transaction XLSX import (writes)
   * POST /api/v1/sales/transactions/import/confirm
   */
  @Post('import/confirm')
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  @HttpCode(HttpStatus.CREATED)
  async confirmImport(
    @Body() dto: { fileName: string; rows: any[]; duplicateMode?: 'skip' | 'overwrite'; bypassDepositBalance?: boolean },
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.salesTransactionsService.confirmTransactionImport(dto, req.user.id, req.user.roles ?? []);
  }

  /**
   * Get transaction detail
   * GET /api/v1/sales/transactions/:id
   * Permissions: All authenticated users
   */
  @Get(':id')
  async findById(@Param('id') id: string) {
    return this.salesTransactionsService.findById(id);
  }

  /**
   * Update transaction (if status = pending)
   * PUT /api/v1/sales/transactions/:id
   * Permissions: CS, CR, HS, SPV
   */
  @Put(':id')
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  async update(
    @Param('id') id: string,
    @Body() updateDto: any,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.salesTransactionsService.update(id, updateDto, req.user.id);
  }

  /**
   * Void transaction
   * POST /api/v1/sales/transactions/:id/void
   * Permissions: HS (same day), SPV (past)
   */
  @Post(':id/void')
  @UseGuards(RolesGuard)
  @Roles('SUPERADMIN', 'OWNER', 'CS', 'HS', 'SPV', 'CMO')
  @HttpCode(HttpStatus.OK)
  async void(
    @Param('id') id: string,
    @Body() voidDto: VoidTransactionDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    await this.salesTransactionsService.void(id, voidDto, req.user.id);
    return { message: 'Transaction voided successfully' };
  }

  /**
   * Hold current transaction
   * POST /api/v1/sales/transactions/:id/hold
   * Permissions: CS, CR, HS, SPV
   */
  @Post(':id/hold')
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  @HttpCode(HttpStatus.OK)
  async hold(
    @Param('id') id: string,
    @Body() holdDto: HoldTransactionDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const branchId = (req.user as any).branchId;
    if (!branchId) {
      throw new Error('Branch ID is required');
    }

    const holdId = await this.salesTransactionsService.hold(id, holdDto, req.user.id, branchId);
    return { holdId, message: 'Transaction held successfully' };
  }

  /**
   * Resume held transaction
   * POST /api/v1/sales/transactions/:id/resume
   * Permissions: CS, CR, HS, SPV
   */
  @Post(':id/resume')
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  @HttpCode(HttpStatus.OK)
  async resume(@Param('id') id: string) {
    return this.salesTransactionsService.resume(id);
  }

  /**
   * List held transactions
   * GET /api/v1/sales/held-transactions
   * Permissions: CS, CR, HS, SPV
   */
  @Get('held/list')
  @UseGuards(RolesGuard)
  @Roles('CS', 'CR', 'HS', 'SPV')
  async listHeldTransactions(
    @Query('branchId') branchId: string | undefined,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.salesTransactionsService.listHeldTransactions(branchFilter);
  }

  /**
   * Generate/print receipt
   * POST /api/v1/sales/transactions/:id/receipt
   * Permissions: All authenticated users
   */
  @Post(':id/receipt')
  @HttpCode(HttpStatus.OK)
  async generateReceipt(@Param('id') id: string) {
    const receiptUrl = await this.salesTransactionsService.generateReceipt(id);
    return { receiptUrl, message: 'Receipt generated successfully' };
  }

  /**
   * IGDERP-241 (D5): download the 80mm thermal receipt as PDF (Gotenberg,
   * generate-on-download, nothing stored).
   * POST /api/v1/sales/transactions/:id/receipt.pdf
   */
  @Post(':id/receipt.pdf')
  @HttpCode(HttpStatus.OK)
  async downloadReceiptPdf(@Param('id') id: string, @Res({ passthrough: true }) res: any) {
    const { pdf, filename } = await this.salesTransactionsService.generateReceiptPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': pdf.length,
    });
    return new StreamableFile(pdf);
  }
}

