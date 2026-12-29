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
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
  Request,
  Res,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request as ExpressRequest, Response } from 'express';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { Public } from '../../shared/decorators/public.decorator';
import {
  assertBranchAllowed,
  isGlobalBranchUser,
  resolveBranchFilter,
} from '../../common/branch-access.util';
import {
  hasAnyUserPermission,
  hasUserPermission,
} from '../../shared/utils/permissions.util';
import { ServiceOrdersService } from './service-orders.service';
import { MandatoryRulesService } from '../mandatory-rules/mandatory-rules.service';
import { CreateServiceOrderDto } from './dto/create-service-order.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { AddServiceTimeDto } from './dto/add-service-time.dto';
import { AddPartsDto } from './dto/add-parts.dto';
import { AddLayananDto } from './dto/add-layanan.dto';
import { UpdateLayananDto } from './dto/update-layanan.dto';
import { CustomerFeedbackDto } from './dto/customer-feedback.dto';
import { AssignTechnicianDto } from './dto/assign-technician.dto';
import { UploadPhotosDto } from './dto/upload-photos.dto';
import { ProcessPaymentDto } from './dto/payment.dto';
import { VoidPaymentDto } from './dto/void-payment.dto';
import {
  UpdateOrderWarrantyDto,
  UpdatePartWarrantyDto,
} from './dto/update-warranty.dto';

const SMART_REPAIR_MUTATION_PERMS = [
  'action.service.smart_repair.work',
  'action.service.edit',
  'action.service.assign',
];

type ListScopeMode = 'all' | 'mine_tech' | 'mine_creator';

@Controller('service-orders')
export class ServiceOrdersController {
  constructor(
    private readonly serviceOrdersService: ServiceOrdersService,
    @Optional() private readonly mandatoryRules?: MandatoryRulesService,
  ) {}

  private async isReceivedDateLocked(user: any): Promise<boolean> {
    const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
    if (roles.includes('SUPERADMIN')) return false;
    const resolver = this.mandatoryRules;
    if (typeof resolver?.resolveForRequest !== 'function') return false;
    const resolved = await resolver.resolveForRequest(roles, 'service');
    const enforced = !!resolved && !resolved.legacy && resolved.configured;
    return enforced && resolved.caps?.tanggal_terima !== true;
  }

  private hasAnyPermission(user: any, permissions: string[]): boolean {
    return permissions.length === 1
      ? hasUserPermission(user, permissions[0])
      : hasAnyUserPermission(user, permissions);
  }

  private assertAnyPermission(user: any, permissions: string[]): void {
    if (isGlobalBranchUser(user) || this.hasAnyPermission(user, permissions)) {
      return;
    }
    throw new ForbiddenException(
      'Anda tidak memiliki izin Smart Repair untuk aksi ini',
    );
  }

  private canAccessAllQueue(user: any): boolean {
    return (
      isGlobalBranchUser(user) ||
      hasAnyUserPermission(user, [
        'action.service.smart_repair.queue_all',
        'service.order.view',
      ])
    );
  }

  private hasLockRevealRole(user: any): boolean {
    const roles: string[] = [
      ...(Array.isArray(user?.roles) ? user.roles : []),
      ...(typeof user?.role?.code === 'string' ? [user.role.code] : []),
    ];
    return roles.some(
      (role) =>
        ['SUPERADMIN', 'OWNER', 'HS', 'SPV'].includes(role) ||
        role.startsWith('SPV-'),
    );
  }

  private resolveListScope(user: any): ListScopeMode {
    if (this.canAccessAllQueue(user)) {
      return 'all';
    }
    if (
      hasAnyUserPermission(user, [
        'action.service.smart_repair.work',
        'service.order.my',
      ])
    ) {
      return 'mine_tech';
    }
    if (
      hasAnyUserPermission(user, [
        'action.service.smart_repair.create',
        'action.service.create',
      ])
    ) {
      return 'mine_creator';
    }
    // Fail closed: legacy non-queue users only see their own assigned orders.
    return 'mine_tech';
  }

  private async assertOrderAccess(
    req: ExpressRequest & { user: any },
    orderId: string,
    opts?: {
      requirePermissions?: string[];
      enforceTechOwnership?: boolean;
      allowCreatorRead?: boolean;
    },
  ): Promise<{
    id: string;
    branchId: string | null;
    technicianId: string | null;
    createdById: string | null;
  }> {
    const scope = await this.serviceOrdersService.getOrderAccessScope(orderId);
    const user = req.user as any;

    try {
      assertBranchAllowed(req, scope.branchId ?? '');
    } catch {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke cabang order ini',
      );
    }

    if (opts?.requirePermissions?.length) {
      this.assertAnyPermission(user, opts.requirePermissions);
    }

    if (opts?.enforceTechOwnership && !this.canAccessAllQueue(user)) {
      const ownsAsTechnician =
        hasAnyUserPermission(user, [
          'action.service.smart_repair.work',
          'service.order.my',
        ]) && scope.technicianId === user?.id;
      const ownsAsCreator =
        opts.allowCreatorRead === true &&
        hasAnyUserPermission(user, [
          'action.service.smart_repair.create',
          'action.service.create',
        ]) &&
        scope.createdById === user?.id;
      const canEditService = hasUserPermission(user, 'action.service.edit');
      if (!ownsAsTechnician && !ownsAsCreator && !canEditService) {
        throw new ForbiddenException('Order ini tidak ditugaskan kepada Anda');
      }
    }

    return scope;
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('action.service.smart_repair.create', 'action.service.create')
  async create(
    @Body() dto: CreateServiceOrderDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // Determine and validate branch based on user access
    // T21: global roles may pass branchId from the form (selected outlet)
    const { branchId } = resolveBranchFilter(req, dto.branchId);
    if (!branchId) {
      throw new ForbiddenException('Branch ID is required');
    }
    if (dto.serviceSubType === 'quick' || dto.serviceSubType === 'inap') {
      this.assertAnyPermission(req.user, [
        'action.service.smart_repair.create',
      ]);
    } else {
      this.assertAnyPermission(req.user, [
        'action.service.smart_repair.create',
        'action.service.create',
      ]);
    }
    if (!this.mandatoryRules) {
      return this.serviceOrdersService.create(dto, req.user.id, branchId);
    }
    const receivedDateLocked = await this.isReceivedDateLocked(req.user);
    return this.serviceOrdersService.create(dto, req.user.id, branchId, {
      receivedDateLocked,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'service.order.my',
  )
  async findAll(
    @Request() req: ExpressRequest & { user: any },
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
    @Query('technicianId') technicianId?: string,
    @Query('search') search?: string,
    @Query('code') code?: string,
    @Query('customerId') customerId?: string,
    @Query('penerima') penerima?: string,
    @Query('deviceUnit') deviceUnit?: string,
    @Query('createdBy') createdBy?: string,
    @Query('partSearch') partSearch?: string,
    @Query('serial') serial?: string,
    @Query('receivedFrom') receivedFrom?: string,
    @Query('receivedTo') receivedTo?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    const listScope = this.resolveListScope(req.user);
    const effectiveTechnicianId =
      listScope === 'all'
        ? technicianId
        : listScope === 'mine_tech'
          ? req.user.id
          : undefined;
    const effectiveCreatedBy =
      listScope === 'mine_creator' ? req.user.id : createdBy;
    return this.serviceOrdersService.findAll(
      branchFilter,
      status,
      effectiveTechnicianId,
      search,
      {
        code,
        customerId,
        penerima,
        createdBy: effectiveCreatedBy,
        deviceUnit,
        partSearch,
        serial,
        receivedFrom,
        receivedTo,
      },
    );
  }

  @Get('tags/suggest')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'service.order.my',
  )
  async suggestTags(
    @Request() req: ExpressRequest & { user: any },
    @Query('q') q?: string,
    @Query('take') take?: string,
  ) {
    resolveBranchFilter(req);
    return this.serviceOrdersService.suggestTags(q, take ? Number(take) : 5);
  }

  @Get('suggest/device-units')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'service.order.my',
  )
  async suggestDeviceUnits(
    @Request() req: ExpressRequest & { user: any },
    @Query('q') q?: string,
    @Query('take') take?: string,
  ) {
    resolveBranchFilter(req);
    return this.serviceOrdersService.suggestDeviceUnits(
      q,
      take ? Number(take) : 20,
    );
  }

  @Get('export')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'service.order.my',
  )
  async exportQueue(
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
    @Query('technicianId') technicianId?: string,
    @Query('search') search?: string,
    @Query('scope') scope?: string,
    @Query('code') code?: string,
    @Query('customerId') customerId?: string,
    @Query('penerima') penerima?: string,
    @Query('deviceUnit') deviceUnit?: string,
    @Query('createdBy') createdBy?: string,
    @Query('partSearch') partSearch?: string,
    @Query('serial') serial?: string,
    @Query('receivedFrom') receivedFrom?: string,
    @Query('receivedTo') receivedTo?: string,
  ): Promise<void> {
    const branchFilter = resolveBranchFilter(req, branchId);
    const listScope = this.resolveListScope(req.user);
    const effectiveTechnicianId =
      listScope === 'all'
        ? scope === 'mine'
          ? req.user.id
          : technicianId
        : listScope === 'mine_tech'
          ? req.user.id
          : undefined;
    const effectiveCreatedBy =
      listScope === 'mine_creator' ? req.user.id : createdBy;
    const { buffer, filename } = await this.serviceOrdersService.exportQueue(
      branchFilter,
      status,
      effectiveTechnicianId,
      search,
      {
        code,
        customerId,
        penerima,
        createdBy: effectiveCreatedBy,
        deviceUnit,
        partSearch,
        serial,
        receivedFrom,
        receivedTo,
      },
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }

  // IGDERP-185: lock credential reveal — assigned technician/worker or operator.
  @Get(':id/lock')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async revealLock(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const scope = await this.assertOrderAccess(req, id);
    const user = req.user as any;
    const hasMutationPermission =
      isGlobalBranchUser(user) ||
      this.hasAnyPermission(user, SMART_REPAIR_MUTATION_PERMS);
    const canReveal =
      (this.hasLockRevealRole(user) && hasMutationPermission) ||
      scope.technicianId === user?.id ||
      hasUserPermission(user, 'action.service.edit');
    if (!canReveal) {
      throw new ForbiddenException('Order ini tidak ditugaskan kepada Anda');
    }
    return this.serviceOrdersService.revealLock(id, user?.id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'service.order.my',
  )
  async findById(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const scope = await this.assertOrderAccess(req, id, {
      enforceTechOwnership: true,
      allowCreatorRead: true,
    });
    const user = req.user as any;
    // Include password for elevated roles (with service mutation access),
    // assigned technician, or holders of action.service.edit.
    const includePassword =
      (this.hasLockRevealRole(user) &&
        (isGlobalBranchUser(user) ||
          this.hasAnyPermission(user, SMART_REPAIR_MUTATION_PERMS))) ||
      scope.technicianId === user?.id ||
      hasUserPermission(user, 'action.service.edit');

    return this.serviceOrdersService.findById(id, includePassword);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async update(
    @Param('id') id: string,
    @Body() dto: Partial<CreateServiceOrderDto>,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    if (!this.mandatoryRules) {
      return this.serviceOrdersService.update(id, dto, req.user.id);
    }
    const receivedDateLocked = await this.isReceivedDateLocked(req.user);
    return this.serviceOrdersService.update(id, dto, req.user.id, {
      receivedDateLocked,
    });
  }

  @Post(':id/assign')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async assignTechnician(
    @Param('id') id: string,
    @Body() dto: AssignTechnicianDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.assignTechnician(id, dto, req.user.id);
  }

  @Post(':id/status')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.updateStatus(id, dto, req.user.id);
  }

  /** IGDERP-134: Tambah Waktu — extend estimasi/SLA due & log (In Progress only) */
  @Post(':id/add-time')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async addServiceTime(
    @Param('id') id: string,
    @Body() dto: AddServiceTimeDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.addTime(id, dto, req.user.id);
  }

  /** IGDERP-136: Tambah Layanan — one row at In Progress (CS/teknisi) */
  @Post(':id/layanan')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async addLayanan(
    @Param('id') id: string,
    @Body() dto: AddLayananDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.addLayanan(id, dto, req.user.id);
  }

  @Post(':id/parts')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async addParts(
    @Param('id') id: string,
    @Body() dto: AddPartsDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.addParts(id, dto, req.user.id);
  }

  @Patch(':id/warranty')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async updateWarranty(
    @Param('id') id: string,
    @Body() dto: UpdateOrderWarrantyDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.updateWarranty(id, dto, req.user.id);
  }

  @Patch(':id/parts/:partId/warranty')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async updatePartWarranty(
    @Param('id') id: string,
    @Param('partId') partId: string,
    @Body() dto: UpdatePartWarrantyDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.updatePartWarranty(
      id,
      partId,
      dto,
      req.user.id,
    );
  }

  @Delete(':id/parts/:partId')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async removePart(
    @Param('id') id: string,
    @Param('partId') partId: string,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.removePart(id, partId, req.user.id);
  }

  @Delete(':id/layanan/:rowId')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async removeLayanan(
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.removeLayanan(id, rowId, req.user.id);
  }

  /** IGDERP-137: final tag mapping per layanan row — Ready only */
  @Patch(':id/layanan/:rowId')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async updateLayanan(
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() dto: UpdateLayananDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.updateLayananTags(
      id,
      rowId,
      dto.notes,
      req.user.id,
    );
  }

  @Post(':id/photos')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async uploadPhotos(
    @Param('id') id: string,
    @Body() dto: UploadPhotosDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.uploadPhotos(id, dto, req.user.id);
  }

  // IGDERP-136 detail round: direct file upload per documentation stage
  // (multipart files[] + photoType; max 5 × 1MB images; volume-backed /uploads serve)
  @Post(':id/photos/upload')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  @UseInterceptors(FilesInterceptor('files', 5))
  async uploadPhotoFiles(
    @Param('id') id: string,
    @UploadedFiles()
    files: Array<{
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    }>,
    @Body() body: { photoType?: string; description?: string },
    @Request() req: any,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Minimal satu file foto wajib diunggah');
    }
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.uploadPhotoFiles(
      id,
      files,
      body?.photoType || 'repair',
      body?.description,
      req.user.id,
    );
  }

  @Public()
  @Get('track/:serviceNumber')
  async trackService(@Param('serviceNumber') serviceNumber: string) {
    return this.serviceOrdersService.trackService(serviceNumber);
  }

  @Public()
  @Post(':id/feedback')
  async collectFeedback(
    @Param('id') id: string,
    @Body() dto: CustomerFeedbackDto,
  ) {
    return this.serviceOrdersService.collectFeedback(id, dto);
  }

  @Post(':id/payment')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async processPayment(
    @Param('id') id: string,
    @Body() dto: ProcessPaymentDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    return this.serviceOrdersService.processPayment(
      id,
      dto,
      req.user.id,
      req.user?.roles ?? [],
    );
  }

  // IGDERP-171: void mistaken payment — caller must hold the SERVICE_PAYMENT_VOID
  // approver role (asserted in service against Admin approval settings).
  @Post(':id/payment/void')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  )
  async voidPayment(
    @Param('id') id: string,
    @Body() dto: VoidPaymentDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requirePermissions: SMART_REPAIR_MUTATION_PERMS,
    });
    const roles: string[] = (req.user as any)?.roles || [];
    return this.serviceOrdersService.voidPayment(
      id,
      dto,
      (req.user as any)?.id,
      roles,
    );
  }
}
