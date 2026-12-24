import {
  Controller,
  Get,
  Post,
  Body,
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
