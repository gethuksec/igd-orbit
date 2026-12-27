import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { BranchesService } from './branches.service';
import { Public } from '../../shared/decorators/public.decorator';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter, assertBranchAllowed } from '../../common/branch-access.util';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { LinkInternalEntitiesDto } from './dto/link-internal-entities.dto';

@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  /**
   * Get all active branches (public endpoint for dropdown)
   * GET /api/v1/branches
   */
  @Get()
  @Public()
  async findAllPublic(
    @Query('salesOnly') salesOnly?: string,
    @Query('type') type?: string,
  ) {
    const effectiveType = salesOnly === 'true' ? 'SALES' : type;
    const result = await this.branchesService.findAll(
      1,
      1000,
      undefined,
      undefined,
      undefined,
      effectiveType,
    );
    return result.data;
  }

  /**
   * Get all branches with pagination (admin endpoint)
   * GET /api/v1/branches/list
   * Permissions: OWNER, CFO, MGR
   */
  @Get('list')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view', 'master_data.*.view', 'report.outlet.view')
  async findAll(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('includeInactive') includeInactive?: string,
    @Query('status') status?: string,
    @Query('type') type?: string,
  ) {
    const pageNum = page ? parseInt(page) : 1;
    const limitNum = limit ? parseInt(limit) : 20;
    const includeInactiveBool = includeInactive === 'true';
    const branchFilter = resolveBranchFilter(req);
    if (branchFilter.all) {
      return this.branchesService.findAll(
        pageNum,
        limitNum,
        search,
        includeInactiveBool,
        status,
        type,
      );
    }
    const allowedBranchIds = new Set(
      branchFilter.branchIds ?? (branchFilter.branchId ? [branchFilter.branchId] : []),
    );
    const all = await this.branchesService.findAll(
      1,
      1000,
      search,
      includeInactiveBool,
      status,
      type,
    );
    const scoped = all.data.filter((branch: any) => allowedBranchIds.has(branch.id));
    const start = (pageNum - 1) * limitNum;
    return {
      data: scoped.slice(start, start + limitNum),
      meta: {
        page: pageNum,
        limit: limitNum,
        total: scoped.length,
        totalPages: Math.ceil(scoped.length / limitNum),
      },
    };
  }

  /**
   * Get branch by ID (public endpoint)
   * GET /api/v1/branches/:id
   */
  @Get(':id')
  @Public()
  async findById(@Param('id') id: string) {
    return this.branchesService.findById(id);
  }

  /**
   * Get detailed statistics for a branch
   * GET /api/v1/branches/:id/stats
   * Permissions: OWNER, CFO, MGR
   */
  @Get(':id/stats')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view', 'master_data.*.view', 'report.outlet.view')
  async getDetailedStats(@Param('id') id: string, @Request() req: any) {
    assertBranchAllowed(req, id);
    return this.branchesService.getDetailedStats(id);
  }

  /**
   * Get users with HS role for branch assignment
   * GET /api/v1/branches/hs-users
   * Permissions: OWNER, CFO, MGR
   */
  @Get('hs-users/list')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view', 'master_data.*.view', 'report.outlet.view')
  async getHSUsers() {
    return this.branchesService.getHSUsers();
  }

  /**
   * Create branch
   * POST /api/v1/branches
   * Permissions: OWNER, CFO, MGR
   */
  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createBranchDto: CreateBranchDto) {
    return this.branchesService.create(createBranchDto);
  }

  /**
   * Backfill intake identity (token + slug) for legacy outlets missing them.
   * POST /api/v1/branches/backfill-intake — one-shot after deploy.
   * Permissions: OWNER, CFO, MGR, SODO
   */
  @Post('backfill-intake')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view')
  @HttpCode(HttpStatus.OK)
  async backfillIntake() {
    return this.branchesService.backfillIntakeIdentities();
  }

  /**
   * Idempotently ensure a sales outlet has an intake token and slug.
   * POST /api/v1/branches/:id/intake-token
   * Permissions: OWNER, CFO, MGR, SODO
   */
  @Post(':id/intake-token')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view')
  @HttpCode(HttpStatus.OK)
  async ensureIntakeIdentity(@Param('id') id: string, @Request() req: any) {
    assertBranchAllowed(req, id);
    return this.branchesService.ensureIntakeIdentity(id);
  }

  /**
   * Link internal customer/supplier to branch (or auto-create outlet entities)
   * PATCH /api/v1/branches/:id/internal-entities
   * Permissions: SUPERADMIN, OWNER
   */
  @Patch(':id/internal-entities')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view')
  async linkInternalEntities(
    @Param('id') id: string,
    @Body() dto: LinkInternalEntitiesDto,
    @Request() req: any,
  ) {
    assertBranchAllowed(req, id);
    return this.branchesService.linkInternalEntities(id, dto);
  }

  /**
   * Update branch
   * PUT /api/v1/branches/:id
   * Permissions: OWNER, CFO, MGR
   */
  @Put(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view')
  async update(
    @Param('id') id: string,
    @Body() updateBranchDto: UpdateBranchDto,
    @Request() req: any,
  ) {
    assertBranchAllowed(req, id);
    return this.branchesService.update(id, updateBranchDto);
  }

  /**
   * Delete branch (soft delete)
   * DELETE /api/v1/branches/:id
   * Permissions: OWNER, CFO
   */
  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('master_data.branch.view')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string, @Request() req: any) {
    assertBranchAllowed(req, id);
    await this.branchesService.delete(id);
  }
}

