import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PaymentMethodsService } from './payment-methods.service';
import { JwtAuthGuard, RolesGuard } from '../../shared/guards';
import { Roles } from '../../shared/decorators';
import {
  CreatePaymentMethodDto,
  UpdatePaymentMethodDto,
  ListPaymentMethodsDto,
} from './dto';

/**
 * Payment Methods Controller (IGDERP-388)
 * Canonical payment method master endpoints. Role sets mirror payment-terms.
 */
@Controller('payment-methods')
@UseGuards(JwtAuthGuard)
export class PaymentMethodsController {
  constructor(
    private readonly paymentMethodsService: PaymentMethodsService,
  ) {}

  /**
   * List all payment methods
   * GET /api/v1/payment-methods
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA, SODO
   */
  @Get()
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async findAll(@Query() query: ListPaymentMethodsDto) {
    try {
      return await this.paymentMethodsService.findAll(query);
    } catch (error) {
      console.error('Error in paymentMethods.findAll:', error);
      throw error;
    }
  }

  /**
   * Live methods for a transaction-entry surface.
   * GET /api/v1/payment-methods/active?surface=pos|sr|service|all — any
   * authenticated user (cashiers need it for the POS/SR/service pickers).
   * Declared before :id so the static route wins.
   */
  @Get('active')
  async active(@Query('surface') surface?: string) {
    return this.paymentMethodsService.activeFor(surface);
  }

  /**
   * Get payment method detail
   * GET /api/v1/payment-methods/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA, SODO
   */
  @Get(':id')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'CFO', 'MGR', 'CSO', 'CMO', 'SPV', 'HS', 'ASA', 'SODO')
  async findById(@Param('id') id: string) {
    return this.paymentMethodsService.findById(id);
  }

  /**
   * Create payment method
   * POST /api/v1/payment-methods
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @UseGuards(RolesGuard)
  @Roles('CSO', 'CMO', 'SPV', 'HS', 'ASA')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreatePaymentMethodDto) {
    return this.paymentMethodsService.create(dto);
  }

  /**
   * Update payment method
   * PUT /api/v1/payment-methods/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @UseGuards(RolesGuard)
  @Roles('CSO', 'CMO', 'SPV', 'HS', 'ASA')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePaymentMethodDto,
  ) {
    return this.paymentMethodsService.update(id, dto);
  }

  /**
   * Delete payment method (soft delete)
   * DELETE /api/v1/payment-methods/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('CSO', 'SPV')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.paymentMethodsService.delete(id);
  }
}
