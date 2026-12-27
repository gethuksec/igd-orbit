import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PaymentTermsService } from './payment-terms.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreatePaymentTermDto, UpdatePaymentTermDto, ListPaymentTermsDto } from './dto';

/**
 * Payment Terms Controller
 * Handles payment term master data endpoints
 */
@Controller('payment-terms')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PaymentTermsController {
  constructor(private readonly paymentTermsService: PaymentTermsService) {}

  /**
   * List all payment terms
   * GET /api/v1/payment-terms
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA, SODO
   */
  @Get()
  @Permissions('master_data.payment_term.view', 'master_data.customer.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work')
  async findAll(@Query() query: ListPaymentTermsDto) {
    try {
      return await this.paymentTermsService.findAll(query);
    } catch (error) {
      console.error('Error in paymentTerms.findAll:', error);
      throw error;
    }
  }

  /**
   * IGDERP-387: terms the caller's roles may pick (PoS/SR term picker).
   * GET /api/v1/payment-terms/allowed — any authenticated user.
   * Declared before :id so the static route wins.
   */
  @Get('allowed')
  async allowed(@Request() req: any) {
    return this.paymentTermsService.allowedForRoles(req.user?.roles ?? []);
  }

  /**
   * Get payment term detail
   * GET /api/v1/payment-terms/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA, SODO
   */
  @Get(':id')
  @Permissions('master_data.payment_term.view', 'master_data.customer.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work')
  async findById(@Param('id') id: string) {
    return this.paymentTermsService.findById(id);
  }

  /**
   * Create payment term
   * POST /api/v1/payment-terms
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.payment_term.view', 'master_data.customer.edit', 'master_data.attribute.create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createPaymentTermDto: CreatePaymentTermDto) {
    return this.paymentTermsService.create(createPaymentTermDto);
  }

  /**
   * Update payment term
   * PUT /api/v1/payment-terms/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.payment_term.view', 'master_data.customer.edit', 'master_data.attribute.edit')
  async update(
    @Param('id') id: string,
    @Body() updatePaymentTermDto: UpdatePaymentTermDto,
  ) {
    return this.paymentTermsService.update(id, updatePaymentTermDto);
  }

  /**
   * Delete payment term (soft delete)
   * DELETE /api/v1/payment-terms/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.payment_term.view', 'master_data.customer.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.paymentTermsService.delete(id);
  }
}
