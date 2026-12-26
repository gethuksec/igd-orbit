import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CustomerDepositsService } from './customer-deposits.service';
import { JwtAuthGuard } from '../../shared/guards';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { assertBranchAllowed } from '../../common/branch-access.util';
import { CreateCustomerDepositDto } from './dto';

/**
 * Customer Deposits Controller
 * Handles customer deposit endpoints (return credits, deposit payments)
 */
@Controller('customer-deposits')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerDepositsController {
  constructor(private readonly customerDepositsService: CustomerDepositsService) {}

  /**
   * Create a return deposit
   * POST /api/v1/customer-deposits/return-credit
   * Credits a customer's deposit balance from a return
   */
  @Post('return-credit')
  @Permissions(
    'action.pos.create',
    'action.pos.edit',
    'sales.history.view',
    'sales.retur.view',
    'sales.retur.create',
  )
  @HttpCode(HttpStatus.CREATED)
  async createReturnDeposit(
    @Body() createDto: CreateCustomerDepositDto,
    @Req() req: any,
  ) {
    if (createDto.type !== 'return_credit') {
      createDto.type = 'return_credit';
    }
    return this.customerDepositsService.createReturnDeposit(
      createDto,
      req.user?.id,
    );
  }

  /**
   * Use deposit to pay
   * POST /api/v1/customer-deposits/use
   * Deducts from customer deposit balance
   */
  @Post('use')
  @Permissions(
    'action.pos.create',
    'action.pos.edit',
    'sales.history.view',
    'sales.retur.view',
    'sales.retur.create',
  )
  @HttpCode(HttpStatus.OK)
  async useDeposit(
    @Body() body: { customerId: string; amount: number; referenceTransactionId?: string },
  ) {
    return this.customerDepositsService.useDeposit(
      body.customerId,
      body.amount,
      body.referenceTransactionId,
    );
  }

  /**
   * Get customer deposit balance
   * GET /api/v1/customer-deposits/balance/:customerId
   */
  @Get('balance/:customerId')
  @Permissions(
    'action.pos.create',
    'action.pos.edit',
    'sales.history.view',
    'sales.retur.view',
    'sales.retur.create',
  )
  async getBalance(@Param('customerId') customerId: string) {
    const balance = await this.customerDepositsService.getDepositBalance(customerId);
    return { customerId, balance };
  }

  /**
   * Get customer deposit history
   * GET /api/v1/customer-deposits/history/:customerId?page=1&limit=20&direction=in&search=&dateFrom=&dateTo=
   */
  @Get('history/:customerId')
  @Permissions(
    'action.pos.create',
    'action.pos.edit',
    'sales.history.view',
    'sales.retur.view',
    'sales.retur.create',
  )
  async getHistory(
    @Param('customerId') customerId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('direction') direction?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.customerDepositsService.getDepositHistory(customerId, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      direction,
      search,
      dateFrom,
      dateTo,
    });
  }

  /**
   * Refund deposit to customer
   * POST /api/v1/customer-deposits/refund
   */
  @Post('refund')
  @Permissions(
    'action.pos.create',
    'action.pos.edit',
    'sales.history.view',
    'sales.retur.view',
    'sales.retur.create',
  )
  @HttpCode(HttpStatus.OK)
  async refundDeposit(
    @Body()
    body: {
      customerId: string;
      amount: number;
      notes?: string;
      branchId?: string;
      depositLine?: 'SPP' | 'SRV';
      paymentMethod?: string;
      explicitCoaId?: string;
    },
    @Req() req: any,
  ) {
    assertBranchAllowed(req, body.branchId);
    return this.customerDepositsService.refundDeposit(
      body.customerId,
      body.amount,
      body.notes,
      {
        branchId: body.branchId,
        depositLine: body.depositLine,
        paymentMethod: body.paymentMethod,
        explicitCoaId: body.explicitCoaId,
        userId: req.user?.id,
      },
    );
  }
}
