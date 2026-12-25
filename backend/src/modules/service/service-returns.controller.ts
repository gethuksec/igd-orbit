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
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  ForbiddenException,
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { hasUserPermission } from '../../shared/utils/permissions.util';
import { ServiceReturnsService } from './service-returns.service';
import { CreateServiceReturnDto } from './dto/create-service-return.dto';
import { UpdateServiceReturnDto } from './dto/update-service-return.dto';
import { ApproveServiceReturnDto } from './dto/approve-service-return.dto';
import { RejectServiceReturnDto } from './dto/reject-service-return.dto';
import { CreateReServiceDto } from './dto/create-re-service.dto';
import { ResolveServiceReturnDto } from './dto/resolve-service-return.dto';

const GLOBAL_ROLES: string[] = ['SUPERADMIN', 'OWNER', 'CFO'];

@Controller('service-returns')
@UseGuards(JwtAuthGuard)
export class ServiceReturnsController {
  constructor(private readonly serviceReturnsService: ServiceReturnsService) {}

  private isGlobalUser(user: any): boolean {
    const roles: string[] = [
      ...(Array.isArray(user?.roles) ? user.roles : []),
      ...(user?.role?.code ? [user.role.code] : []),
    ];
    return roles.some((role) => GLOBAL_ROLES.includes(role));
  }

  private assertPermission(
    req: ExpressRequest & { user: any },
    permission: string,
  ): void {
    if (!hasUserPermission(req.user, permission)) {
      throw new ForbiddenException(
        'Anda tidak memiliki izin untuk mengakses retur service',
      );
    }
  }

  private assertBranchAccess(user: any, branchId: string | null | undefined): void {
    if (this.isGlobalUser(user)) return;
    if (
      !branchId ||
      !Array.isArray(user?.branchIds) ||
      !user.branchIds.includes(branchId)
    ) {
      throw new ForbiddenException('Anda tidak memiliki akses ke cabang order ini');
    }
  }

  private async assertReturnBranchAccess(
    req: ExpressRequest & { user: any },
    id: string,
  ): Promise<void> {
    const svc: any = this.serviceReturnsService;
    if (typeof svc.getReturnAccessScope === 'function') {
      const scope = await svc.getReturnAccessScope(id);
      this.assertBranchAccess(req.user, scope?.branchId);
      return;
    }
    if (typeof svc.findById === 'function') {
      const record = await svc.findById(id);
      const branchId = record?.serviceOrder?.branchId ?? record?.branchId ?? null;
      if (branchId) this.assertBranchAccess(req.user, branchId);
    }
  }

  private async assertOrderBranchAccess(
    req: ExpressRequest & { user: any },
    serviceOrderId: string,
  ): Promise<void> {
    const svc: any = this.serviceReturnsService;
    if (typeof svc.getOrderAccessScope === 'function') {
      const scope = await svc.getOrderAccessScope(serviceOrderId);
      this.assertBranchAccess(req.user, scope?.branchId);
      return;
    }
    const ordersSvc: any = svc.serviceOrdersService;
    if (typeof ordersSvc?.getOrderAccessScope === 'function') {
      const scope = await ordersSvc.getOrderAccessScope(serviceOrderId);
      this.assertBranchAccess(req.user, scope?.branchId);
    }
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateServiceReturnDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.create');
    await this.assertOrderBranchAccess(req, dto.serviceOrderId);
    return this.serviceReturnsService.create(dto, req.user.id);
  }

  @Get()
  async findAll(
    @Query() query: any,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.view');

    const rawQuery = query || {};
    const branchFilter = resolveBranchFilter(req, rawQuery.branchId);
    const effectiveQuery: any = { ...rawQuery };

    if (branchFilter.branchId) {
      effectiveQuery.branchId = branchFilter.branchId;
      delete effectiveQuery.branchIds;
    } else {
      delete effectiveQuery.branchId;
      if (branchFilter.branchIds?.length) {
        effectiveQuery.branchIds = branchFilter.branchIds;
      } else {
        delete effectiveQuery.branchIds;
      }
    }

    return this.serviceReturnsService.findAll(effectiveQuery);
  }

  @Get(':id')
  async findById(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.view');
    await this.assertReturnBranchAccess(req, id);
    return this.serviceReturnsService.findById(id);
  }

  @Put(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceReturnDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.edit');
    await this.assertReturnBranchAccess(req, id);
    return this.serviceReturnsService.update(id, dto, req.user.id);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveServiceReturnDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.approve');
    await this.assertReturnBranchAccess(req, id);
    return this.serviceReturnsService.approve(id, dto, req.user.id);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectServiceReturnDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.approve');
    await this.assertReturnBranchAccess(req, id);
    return this.serviceReturnsService.reject(id, dto, req.user.id);
  }

  @Post(':id/re-service')
  @HttpCode(HttpStatus.CREATED)
  async createReService(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReServiceDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    this.assertPermission(req, 'service.return.approve');
    await this.assertReturnBranchAccess(req, id);
    return this.serviceReturnsService.createReService(id, dto, req.user.id);
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  async resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: ExpressRequest & { user: any },
    @Body() dto?: ResolveServiceReturnDto,
  ) {
    this.assertPermission(req, 'service.return.approve');
    await this.assertReturnBranchAccess(req, id);
    return this.serviceReturnsService.resolve(id, req.user.id, dto ?? {});
  }
}
