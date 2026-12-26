import { Controller, Get, Post, Patch, Param, Query, Body, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { ChartOfAccountsService } from './services/chart-of-accounts.service';
import { CreateCoaAccountDto } from './dto/create-coa-account.dto';
import { UpdateCoaAccountDto } from './dto/update-coa-account.dto';

const COA_READ_PERMISSIONS = [
  'finance.coa.view',
  'finance.coa.create',
  'finance.coa.edit',
  'finance.journal.view',
  'finance.journal.create',
  'finance.expense.view',
  'finance.expense.create',
  'finance.*.view',
];

@Controller('chart-of-accounts')
export class ChartOfAccountsController {
  constructor(
    private readonly chartOfAccountsService: ChartOfAccountsService,
  ) {}

  /**
   * Get all active accounts
   * GET /api/v1/chart-of-accounts
   * Permissions: All authenticated users
   */
  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...COA_READ_PERMISSIONS)
  async findAll(@Query('includeInactive') includeInactive?: string) {
    return this.chartOfAccountsService.findAll(includeInactive === 'true');
  }

  /**
   * Get next child account code for a header parent
   * GET /api/v1/chart-of-accounts/next-code?parentId=...
   * Permissions: All authenticated users
   */
  @Get('next-code')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...COA_READ_PERMISSIONS)
  async getNextCode(@Query('parentId') parentId: string) {
    return this.chartOfAccountsService.getNextCode(parentId);
  }

  /**
   * Get accounts by type
   * GET /api/v1/chart-of-accounts/type/:type
   * Permissions: All authenticated users
   */
  @Get('type/:type')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...COA_READ_PERMISSIONS)
  async findByType(@Param('type') type: string) {
    return this.chartOfAccountsService.findByType(type);
  }

  /**
   * Get account by ID
   * GET /api/v1/chart-of-accounts/:id
   * Permissions: All authenticated users
   */
  @Get(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(...COA_READ_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.chartOfAccountsService.findById(id);
  }

  /**
   * Create a new COA account
   * POST /api/v1/chart-of-accounts
   */
  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('finance.coa.create', 'finance.expense.create')
  async createAccount(@Body() dto: CreateCoaAccountDto) {
    return this.chartOfAccountsService.createAccount(dto);
  }

  /**
   * Update an existing COA account
   * PATCH /api/v1/chart-of-accounts/:id
   */
  @Patch(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('finance.coa.edit')
  async updateAccount(
    @Param('id') id: string,
    @Body() dto: UpdateCoaAccountDto,
  ) {
    return this.chartOfAccountsService.updateAccount(id, dto);
  }

  /**
   * Seed Chart of Accounts
   * POST /api/v1/chart-of-accounts/seed
   * Permissions: SUPERADMIN, OWNER, SPV-FO
   */
  @Post('seed')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('finance.coa.create', 'finance.coa.edit')
  async seed() {
    return this.chartOfAccountsService.seedChartOfAccounts();
  }
}
