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
import {
  assertBranchAllowed,
  isGlobalBranchUser,
  resolveBranchFilter,
} from '../../common/branch-access.util';

@Controller('pos')
@UseGuards(JwtAuthGuard)
export class PosController {
  constructor(private readonly posService: PosService) {}

  private async assertDraftBranchAllowed(
    req: ExpressRequest & { user: any },
    id: string,
  ): Promise<void> {
    const scope = await this.posService.getDraftAccessScope(id);
    assertBranchAllowed(req, scope.branchId ?? '');
  }

  private async assertWarehouseBranchAllowed(
    req: ExpressRequest & { user: any },
    warehouseId?: string,
  ): Promise<void> {
    if (!warehouseId || isGlobalBranchUser(req.user)) return;
    const branchId = await this.posService.getWarehouseBranchId(warehouseId);
    assertBranchAllowed(req, branchId ?? '');
  }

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
    assertBranchAllowed(req, dto.branchId ?? '');
    return this.posService.createTransaction(dto, req.user.id, req.user.roles ?? []);
  }

  // ─── POS draft endpoints ───

  @Get('drafts')
  async listDrafts(
    @Query('branchId') branchId: string | undefined,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    this.assertDraftViewPermission(req);
    return this.posService.listDrafts(branchFilter);
  }

  @Get('drafts/:id')
  async getDraft(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertDraftViewPermission(req);
    await this.assertDraftBranchAllowed(req, id);
    return this.posService.getDraft(id);
  }

  @Patch('drafts/:id')
  async updateDraft(
    @Param('id') id: string,
    @Body() dto: CreatePosTransactionDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertEditPermission(req);
    await this.assertDraftBranchAllowed(req, id);
    if (dto.branchId) {
      assertBranchAllowed(req, dto.branchId);
    }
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
    await this.assertDraftBranchAllowed(req, id);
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
    await this.assertDraftBranchAllowed(req, id);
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
    @Request() req: ExpressRequest & { user: any },
    @Query('q') query: string,
    @Query('limit') limit?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('tierId') tierId?: string,
  ) {
    await this.assertWarehouseBranchAllowed(req, warehouseId);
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
    @Request() req: ExpressRequest & { user: any },
    @Query('outletId') outletId?: string,
    @Query('usage') usage?: 'pos' | 'sr',
  ) {
    const branchFilter = resolveBranchFilter(req, outletId);
    return this.posService.listWarehouses(
      outletId,
      usage === 'pos' || usage === 'sr' ? usage : undefined,
      branchFilter,
    );
  }

  @Get('transfer-outlet/warehouses')
  async listTransferOutletWarehouses(
    @Query('targetBranchId') targetBranchId?: string,
  ) {
    return this.posService.listTransferOutletWarehouses(targetBranchId ?? '');
  }

  @Get('sales-persons')
  async listSalesPersons(
    @Request() req: ExpressRequest & { user: any },
    @Query('outletId') outletId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, outletId);
    return this.posService.listSalesPersons(outletId, branchFilter);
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
  async listBranches(@Request() req: ExpressRequest & { user: any }) {
    const branchFilter = resolveBranchFilter(req);
    return this.posService.listBranches(branchFilter);
  }

  // IGDERP-244: bulk catalog for offline PoS (stored on page render).
  @Get('catalog')
  async getCatalog(
    @Request() req: ExpressRequest & { user: any },
    @Query('warehouseId') warehouseId?: string,
  ) {
    await this.assertWarehouseBranchAllowed(req, warehouseId);
    return this.posService.getCatalog(warehouseId);
  }
}
