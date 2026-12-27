import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { StockRequestsService } from './stock-requests.service';
import { CreateStockRequestDto } from './dto/create-stock-request.dto';
import { QuickAddIntakeCustomerDto } from './dto/intake-customer.dto';
import {
  RotateIntakeTokenDto,
  UpdateStockRequestStatusDto,
} from './dto/update-stock-request-status.dto';
import { IntakeRateLimitGuard } from './guards/intake-rate-limit.guard';

@Controller('stock-requests')
export class StockRequestsController {
  constructor(private readonly stockRequestsService: StockRequestsService) {}

  // ─── Public intake (no login — GForm-style outlet link is the gate) ───

  @Get('intake/:token')
  async getIntakeContext(@Param('token') token: string) {
    return this.stockRequestsService.getIntakeContext(token);
  }

  @Get('intake/:token/products')
  async searchIntakeProducts(
    @Param('token') token: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    return this.stockRequestsService.searchIntakeProducts(
      token,
      q,
      limit ? parseInt(limit, 10) : 15,
    );
  }

  @Get('intake/:token/members/verify')
  async verifyIntakeMember(
    @Param('token') token: string,
    @Query('code') code?: string,
  ) {
    return this.stockRequestsService.verifyIntakeMember(token, code);
  }

  @Get('intake/:token/customers/search')
  async searchIntakeCustomers(
    @Param('token') token: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    return this.stockRequestsService.searchIntakeCustomers(
      token,
      q,
      limit ? parseInt(limit, 10) : 15,
    );
  }

  @Get('intake/:token/wilayah/districts')
  async searchIntakeDistricts(
    @Param('token') token: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    return this.stockRequestsService.searchIntakeDistricts(
      token,
      q,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Post('intake/:token/customers/quick-add')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(new IntakeRateLimitGuard(15, 10 * 60 * 1000))
  async quickAddIntakeCustomer(
    @Param('token') token: string,
    @Body() dto: QuickAddIntakeCustomerDto,
  ) {
    return this.stockRequestsService.quickAddIntakeCustomer(token, dto);
  }

  @Post('intake/:token')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(new IntakeRateLimitGuard(15, 10 * 60 * 1000))
  async createIntake(
    @Param('token') token: string,
    @Body() dto: CreateStockRequestDto,
  ) {
    return this.stockRequestsService.createIntake(token, dto);
  }

  // ─── Outlet token admin (guarded) ───

  @Post('intake-tokens')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.approve')
  async rotateIntakeToken(@Body() dto: RotateIntakeTokenDto, @Request() req: any) {
    resolveBranchFilter(req, dto.branchId);
    return this.stockRequestsService.rotateIntakeToken(dto.branchId, req);
  }

  // ─── SODO review (guarded) ───

  @Get('stats')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.view', 'inventory.request.approve', 'inventory.*.view')
  async getStats(@Request() req: any) {
    const filter = resolveBranchFilter(req);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockRequestsService.getStats(branchIds);
  }

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.view', 'inventory.request.approve', 'inventory.*.view')
  async findAll(@Query() query: any, @Request() req: any) {
    const filter = resolveBranchFilter(req, query.branchId);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockRequestsService.findAll(
      {
        page: query.page ? parseInt(query.page, 10) : undefined,
        limit: query.limit ? parseInt(query.limit, 10) : undefined,
        search: query.search,
        status: query.status,
        branchId: query.branchId,
        branchIds,
        requestType: query.requestType,
      },
      req,
    );
  }

  @Get('intake-links')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.view', 'inventory.request.approve', 'inventory.*.view')
  async listIntakeLinks(@Request() req: any) {
    const filter = resolveBranchFilter(req);
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.stockRequestsService.listIntakeLinks(branchIds, req);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.view', 'inventory.request.approve', 'inventory.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.stockRequestsService.findById(id, req);
  }

  @Patch(':id/approve')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.approve')
  async approve(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.stockRequestsService.approve(id, req.user?.id, req);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('inventory.request.approve')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStockRequestStatusDto,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    return this.stockRequestsService.updateStatus(id, dto, req.user?.id, req);
  }
}
