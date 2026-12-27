import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  NotFoundException,
  ParseIntPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { KPIService } from './services/kpi.service';
import { PrismaService } from '../../shared/services/prisma.service';
import { CreateAspectDto, ReorderAspectsDto, UpdateAspectDto, UpsertConfigDto } from './dto/kpi-aspect.dto';
import { SaveGridDto } from './dto/kpi-grid.dto';

interface ExpressRequest extends Request {
  user: {
    id: string;
    roles: string[];
    branchIds?: string[] | null;
    permissions?: string[];
  };
}

const KPI_READ_PERMISSIONS = [
  'hr.kpi.view',
  'hr.kpi.create',
  'hr.kpi.score',
  'hr.kpi.lock',
  'hr.kpi_aspect.view',
  'hr.*.view',
] as const;
const KPI_MANAGE_PERMISSIONS = ['hr.kpi.create', 'hr.kpi_aspect.view'] as const;
const KPI_SCORE_PERMISSIONS = ['hr.kpi.score', 'hr.kpi.create'] as const;
const KPI_LOCK_PERMISSIONS = ['hr.kpi.lock', 'hr.kpi.create'] as const;

/**
 * KPI assign/edit flow (IGDERP-266 rework).
 * Division list -> assign wizard (aspects prefilled, employee inputs)
 * -> edit tabs (per karyawan / aspek) -> Approved by HR (immutable,
 * payroll reads approved NILAI). Staff view is read-only.
 */
@Controller('kpi')
@UseGuards(JwtAuthGuard)
export class KPIController {
  constructor(
    private readonly kpiService: KPIService,
    private readonly prisma: PrismaService,
  ) {}

  // ---------- division list (scoped: all for super roles, own for superiors) ----------

  @Get('divisions')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_READ_PERMISSIONS)
  async listDivisions(@Request() req: ExpressRequest) {
    return this.kpiService.listDivisions(req.user.id, req.user.roles, req.user.branchIds);
  }

  // ---------- aspects (master, scoped to division) ----------

  @Get('divisions/:divisionId/aspects')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_READ_PERMISSIONS)
  async listAspects(@Request() req: ExpressRequest, @Param('divisionId') divisionId: string) {
    await this.kpiService.assertDivisionScope(
      req.user.id,
      req.user.roles,
      divisionId,
      req.user.branchIds,
    );
    return this.kpiService.listAspects(divisionId);
  }

  @Post('divisions/:divisionId/aspects')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_MANAGE_PERMISSIONS)
  async createAspect(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Body() dto: CreateAspectDto,
  ) {
    return this.kpiService.createAspect(divisionId, dto, {
      userId: req.user.id,
      roles: req.user.roles,
      branchIds: req.user.branchIds,
    });
  }

  @Put('aspects/:id')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_MANAGE_PERMISSIONS)
  async updateAspect(@Request() req: ExpressRequest, @Param('id') id: string, @Body() dto: UpdateAspectDto) {
    return this.kpiService.updateAspect(id, dto, {
      userId: req.user.id,
      roles: req.user.roles,
      branchIds: req.user.branchIds,
    });
  }

  @Put('divisions/:divisionId/aspects/order')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_MANAGE_PERMISSIONS)
  async reorderAspects(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Body() dto: ReorderAspectsDto,
  ) {
    return this.kpiService.reorderAspects(divisionId, dto.ids, {
      userId: req.user.id,
      roles: req.user.roles,
      branchIds: req.user.branchIds,
    });
  }

  // ---------- division config (default amount) ----------

  @Get('divisions/:divisionId/config')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_READ_PERMISSIONS)
  async getConfig(@Request() req: ExpressRequest, @Param('divisionId') divisionId: string) {
    await this.kpiService.assertDivisionScope(
      req.user.id,
      req.user.roles,
      divisionId,
      req.user.branchIds,
    );
    return this.kpiService.getConfig(divisionId);
  }

  @Put('divisions/:divisionId/config')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_MANAGE_PERMISSIONS)
  async upsertConfig(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Body() dto: UpsertConfigDto,
  ) {
    return this.kpiService.upsertConfig(divisionId, dto, {
      userId: req.user.id,
      roles: req.user.roles,
      branchIds: req.user.branchIds,
    });
  }

  // ---------- assign wizard ----------

  @Get('divisions/:divisionId/assign-context')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_MANAGE_PERMISSIONS)
  async assignContext(@Request() req: ExpressRequest, @Param('divisionId') divisionId: string) {
    return this.kpiService.getAssignContext(
      divisionId,
      req.user.id,
      req.user.roles,
      req.user.branchIds,
    );
  }

  @Post('divisions/:divisionId/assign')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_MANAGE_PERMISSIONS)
  async assignPeriod(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Body() dto: SaveGridDto,
  ) {
    return this.kpiService.assignPeriod(
      divisionId,
      dto,
      req.user.id,
      req.user.roles,
      req.user.branchIds,
    );
  }

  // ---------- scoring grid (edit) ----------

  @Get('divisions/:divisionId/grid')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_READ_PERMISSIONS)
  async getGrid(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Query('month', ParseIntPipe) month: number,
    @Query('year', ParseIntPipe) year: number,
  ) {
    await this.kpiService.assertDivisionScope(
      req.user.id,
      req.user.roles,
      divisionId,
      req.user.branchIds,
    );
    return this.kpiService.getGrid(divisionId, month, year, req.user.branchIds);
  }

  @Put('divisions/:divisionId/grid')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_SCORE_PERMISSIONS)
  async saveGrid(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Body() dto: SaveGridDto,
  ) {
    return this.kpiService.saveGrid(
      divisionId,
      dto,
      req.user.id,
      req.user.roles,
      req.user.branchIds,
    );
  }

  // ---------- HR approve (immutable + payroll gate) ----------

  @Post('divisions/:divisionId/approve')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_LOCK_PERMISSIONS)
  async approvePeriod(
    @Request() req: ExpressRequest,
    @Param('divisionId') divisionId: string,
    @Body() body: { period_month: number; period_year: number },
  ) {
    return this.kpiService.approvePeriod(
      divisionId,
      body.period_month,
      body.period_year,
      req.user.id,
      req.user.roles,
      req.user.branchIds,
    );
  }

  // ---------- staff view (read-only) ----------

  @Get('employee/:userId')
  @UseGuards(PermissionsGuard)
  @Permissions(...KPI_READ_PERMISSIONS)
  async getEmployeeKpi(
    @Param('userId') userId: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    const employee = await this.prisma.employee.findUnique({ where: { userId } });
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }
    return this.kpiService.getEmployeeKpi(
      employee.id,
      month ? parseInt(month, 10) : undefined,
      year ? parseInt(year, 10) : undefined,
    );
  }
}
