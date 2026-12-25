import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { PosService } from './pos.service';
import { JwtAuthGuard } from '../../shared/guards';
import { CreatePosTransactionDto } from './dto/create-pos-transaction.dto';
import { hasUserPermission } from '../../shared/utils/permissions.util';

@Controller('pos')
@UseGuards(JwtAuthGuard)
export class PosController {
  constructor(private readonly posService: PosService) {}

  // ─── Transaction endpoints ───

  @Post('transactions')
  @HttpCode(HttpStatus.CREATED)
  async createTransaction(
    @Body() dto: CreatePosTransactionDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // T21: cashierId comes from the JWT user, not from the payload
    // IGDERP-334: role codes drive the capability gate
    if (!hasUserPermission(req.user, 'action.pos.create')) {
      throw new ForbiddenException(
        'Anda tidak memiliki izin untuk membuat transaksi PoS',
      );
    }
    return this.posService.createTransaction(dto, req.user.id, req.user.roles ?? []);
  }

  // ─── POS draft endpoints ───

  @Get('drafts')
  async listDrafts(
    @Query('branchId') branchId: string | undefined,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertDraftViewPermission(req);
    return this.posService.listDrafts(branchId);
  }

  @Get('drafts/:id')
  async getDraft(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertDraftViewPermission(req);
    return this.posService.getDraft(id);
  }

  @Patch('drafts/:id')
  async updateDraft(
    @Param('id') id: string,
    @Body() dto: CreatePosTransactionDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertEditPermission(req);
    return this.posService.updateDraft(
      id,
      dto,
      req.user.id,
      req.user.roles ?? [],
    );
  }

  @Delete('drafts/:id')
  async deleteDraft(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertEditPermission(req);
    return this.posService.deleteDraft(id);
  }

  @Post('drafts/:id/finalize')
  @HttpCode(HttpStatus.OK)
  async finalizeDraft(
    @Param('id') id: string,
    @Body()
    body: {
      payment?: {
        method: string;
        amount: number;
        details?: Record<string, any>;
      };
    },
    @Request() req: ExpressRequest & { user: any },
  ) {
    if (!hasUserPermission(req.user, 'action.pos.create')) {
      throw new ForbiddenException(
        'Anda tidak memiliki izin untuk membuat transaksi PoS',
      );
    }
    return this.posService.finalizeDraft(
      id,
      body ?? {},
      req.user.id,
      req.user.roles ?? [],
    );
  }

  private assertDraftViewPermission(req: ExpressRequest & { user: any }) {
    if (
      !hasUserPermission(req.user, 'action.pos.create') &&
      !hasUserPermission(req.user, 'action.pos.edit')
    ) {
      throw new ForbiddenException(
        'Anda tidak memiliki izin untuk melihat draft transaksi PoS',
      );
    }
  }

  private assertEditPermission(req: ExpressRequest & { user: any }) {
    if (!hasUserPermission(req.user, 'action.pos.edit')) {
      throw new ForbiddenException(
        'Anda tidak memiliki izin untuk mengubah transaksi PoS',
      );
    }
  }

  // ─── Supporting list endpoints ───

  @Get('products')
  async searchProducts(
    @Query('q') query: string,
    @Query('limit') limit?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('tierId') tierId?: string,
  ) {
    return this.posService.searchProducts(query, limit ? parseInt(limit) : 20, warehouseId, tierId);
  }

  @Get('customers')
  async searchCustomers(
    @Query('q') query: string,
    @Query('limit') limit?: string,
  ) {
    return this.posService.searchCustomers(query, limit ? parseInt(limit) : 20);
  }

  @Get('warehouses')
  async listWarehouses(
    @Query('outletId') outletId?: string,
    @Query('usage') usage?: 'pos' | 'sr',
  ) {
    return this.posService.listWarehouses(outletId, usage === 'pos' || usage === 'sr' ? usage : undefined);
  }

  @Get('transfer-outlet/warehouses')
  async listTransferOutletWarehouses(
    @Query('targetBranchId') targetBranchId?: string,
  ) {
    return this.posService.listTransferOutletWarehouses(targetBranchId ?? '');
  }

  @Get('sales-persons')
  async listSalesPersons(@Query('outletId') outletId?: string) {
    return this.posService.listSalesPersons(outletId);
  }

  @Get('payment-terms')
  async listPaymentTerms() {
    return this.posService.listPaymentTerms();
  }

  // IGDERP-388: POS Metode Bayar dropdown (cached for offline PoS).
  @Get('payment-methods')
  async listPaymentMethods() {
    return this.posService.listPaymentMethods();
  }

  @Get('expeditions')
  async listExpeditions() {
    return this.posService.listExpeditions();
  }

  @Get('customer-types')
  async listCustomerTypes() {
    return this.posService.listCustomerTypes();
  }

  @Get('branches')
  async listBranches() {
    return this.posService.listBranches();
  }

  // IGDERP-244: bulk catalog for offline PoS (stored on page render).
  @Get('catalog')
  async getCatalog(@Query('warehouseId') warehouseId?: string) {
    return this.posService.getCatalog(warehouseId);
  }
}
