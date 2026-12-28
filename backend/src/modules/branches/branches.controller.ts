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
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ForbiddenException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { BranchesService } from './branches.service';
import { Public } from '../../shared/decorators/public.decorator';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import {
  resolveBranchFilter,
  assertBranchAllowed,
  isGlobalBranchUser,
} from '../../common/branch-access.util';
import { hasUserPermission } from '../../shared/utils/permissions.util';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { LinkInternalEntitiesDto } from './dto/link-internal-entities.dto';

@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  private hasBranchEditPermission(req: any): boolean {
    const user = req?.user;
    return (
      isGlobalBranchUser(user) ||
      hasUserPermission(user, 'master_data.branch.view')
    );
  }

  private isBranchBrandingRole(req: any): boolean {
    const user = req?.user;
    const roles: string[] = Array.isArray(user?.roles)
      ? user.roles
      : user?.role?.code
        ? [user.role.code]
        : [];
    return roles.some(
      (role) =>
        role === 'HS' ||
        role === 'SPV' ||
        (typeof role === 'string' && role.startsWith('SPV-')),
    );
  }

  private assertCanEditBranchBranding(req: any, id: string): void {
    if (!this.hasBranchEditPermission(req) && !this.isBranchBrandingRole(req)) {
      throw new ForbiddenException(
        'Anda tidak memiliki izin untuk mengubah kop & logo outlet ini.',
      );
    }
    assertBranchAllowed(req, id);
  }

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
  @UseGuards(JwtAuthGuard)
  async update(
    @Param('id') id: string,
    @Body() updateBranchDto: UpdateBranchDto,
    @Request() req: any,
  ) {
    this.assertCanEditBranchBranding(req, id);
    if (!this.hasBranchEditPermission(req)) {
      // Branch-scoped HS/SPV may only update their outlet's kop text here.
      return this.branchesService.update(id, {
        printHeaderTitle: updateBranchDto.printHeaderTitle,
        printHeaderSubtitle: updateBranchDto.printHeaderSubtitle,
      } as UpdateBranchDto);
    }
    return this.branchesService.update(id, updateBranchDto);
  }

  /**
   * Upload/replace the outlet's SR faktur logo (PNG/JPEG, max 2MB)
   * POST /api/v1/branches/:id/print-logo
   */
  @Post(':id/print-logo')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  async uploadPrintLogo(
    @Param('id') id: string,
    @Request() req: any,
    @UploadedFile()
    file?: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
  ) {
    this.assertCanEditBranchBranding(req, id);
    if (!file) {
      throw new BadRequestException('Logo file is required (field: file)');
    }
    return this.branchesService.uploadPrintLogo(id, file);
  }

  /**
   * Remove the outlet's SR faktur logo
   * DELETE /api/v1/branches/:id/print-logo
   */
  @Delete(':id/print-logo')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async deletePrintLogo(@Param('id') id: string, @Request() req: any) {
    this.assertCanEditBranchBranding(req, id);
    return this.branchesService.deletePrintLogo(id);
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

