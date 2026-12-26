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
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request as ExpressRequest, Response } from 'express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { Public } from '../../shared/decorators/public.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import * as branchAccessUtil from '../../common/branch-access.util';
import { hasUserPermission } from '../../shared/utils/permissions.util';
import { ServiceOrdersService } from './service-orders.service';

// GLOBAL_ROLES is module-local in branch-access.util today; consume it if exported
// later, otherwise keep the same ['SUPERADMIN', 'OWNER', 'CFO'] catalog locally.
const GLOBAL_ROLES: string[] = (branchAccessUtil as any).GLOBAL_ROLES ?? [
  'SUPERADMIN',
  'OWNER',
  'CFO',
];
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

@Controller('service-orders')
export class ServiceOrdersController {
  constructor(private readonly serviceOrdersService: ServiceOrdersService) {}

  private isGlobalUser(user: any): boolean {
    const roles: string[] = [
      ...(Array.isArray(user?.roles) ? user.roles : []),
      ...(user?.role?.code ? [user.role.code] : []),
    ];
    return roles.some((role) => GLOBAL_ROLES.includes(role));
  }

  private hasConfiguredSmartRepairPermissions(user: any): boolean {
    return (
      Array.isArray(user?.permissions) &&
      user.permissions.some((p: string) => p.startsWith('action.service.smart_repair.'))
    );
  }

  private assertSmartRepairPermission(user: any, requiredKey: string): void {
    if (this.isGlobalUser(user) || hasUserPermission(user, requiredKey)) {
      return;
    }
    if (this.hasConfiguredSmartRepairPermissions(user)) {
      throw new ForbiddenException('Anda tidak memiliki izin Smart Repair untuk aksi ini');
    }
    // Option-1 rollout fallback: role permissions not yet migrated in live DB.
    // Controller @Roles guard already checked the role.
  }

  private canAccessAllQueue(user: any): boolean {
    if (this.isGlobalUser(user)) {
      return true;
    }
    if (
      hasUserPermission(user, 'action.service.smart_repair.queue_all') ||
      hasUserPermission(user, 'service.order.view')
    ) {
      return true;
    }
    if (!this.hasConfiguredSmartRepairPermissions(user)) {
      const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
      return roles.some((role) =>
        ['CS', 'HS', 'SPV', 'CMO', 'CHR', 'MGR', 'CR'].includes(role),
      );
    }
    return false;
  }

  private async assertOrderAccess(
    req: ExpressRequest & { user: any },
    orderId: string,
    opts?: { requireSmartRepairPerm?: string; enforceTechOwnership?: boolean },
  ): Promise<{ id: string; branchId: string | null; technicianId: string | null }> {
    const scope = await this.serviceOrdersService.getOrderAccessScope(orderId);
    const user = req.user as any;

    if (!this.isGlobalUser(user)) {
      if (
        !scope.branchId ||
        !Array.isArray(user?.branchIds) ||
        !user.branchIds.includes(scope.branchId)
      ) {
        throw new ForbiddenException('Anda tidak memiliki akses ke cabang order ini');
      }
    }

    if (opts?.requireSmartRepairPerm) {
      this.assertSmartRepairPermission(user, opts.requireSmartRepairPerm);
    }

    if (opts?.enforceTechOwnership && !this.canAccessAllQueue(user)) {
      if (scope.technicianId !== user?.id) {
        throw new ForbiddenException('Order ini tidak ditugaskan kepada Anda');
      }
    }

    return scope;
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN')
  async create(
    @Body() dto: CreateServiceOrderDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // Determine and validate branch based on user access
    // T21: global roles (SUPERADMIN/OWNER/CFO) may pass branchId from the form (selected outlet)
    const { branchId } = resolveBranchFilter(req, dto.branchId);
    if (!branchId) {
      throw new ForbiddenException('Branch ID is required');
    }
    if (dto.serviceSubType === 'quick' || dto.serviceSubType === 'inap') {
      this.assertSmartRepairPermission(req.user, 'action.service.smart_repair.create');
    }
    return this.serviceOrdersService.create(dto, req.user.id, branchId);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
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
    const effectiveTechnicianId = this.canAccessAllQueue(req.user)
      ? technicianId
      : req.user.id;
    return this.serviceOrdersService.findAll(
      branchFilter,
      status,
      effectiveTechnicianId,
      search,
      {
        code,
        customerId,
        penerima,
        createdBy,
        deviceUnit,
        partSearch,
        serial,
        receivedFrom,
        receivedTo,
      },
    );
  }

  @Get('tags/suggest')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
  async suggestTags(@Query('q') q?: string, @Query('take') take?: string) {
    return this.serviceOrdersService.suggestTags(q, take ? Number(take) : 5);
  }

  @Get('suggest/device-units')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
  async suggestDeviceUnits(@Query('q') q?: string, @Query('take') take?: string) {
    return this.serviceOrdersService.suggestDeviceUnits(
      q,
      take ? Number(take) : 20,
    );
  }

  @Get('export')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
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
    const canQueueAll = this.canAccessAllQueue(req.user);
    const effectiveTechnicianId =
      !canQueueAll || scope === 'mine' ? req.user.id : technicianId;
    const { buffer, filename } = await this.serviceOrdersService.exportQueue(
      branchFilter,
      status,
      effectiveTechnicianId,
      search,
      {
        code,
        customerId,
        penerima,
        createdBy,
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

  // IGDERP-185: lock credential reveal — TC/HS/SPV only (parity with findById password gate).
  // Detail page already passed the branch check; audit line lands in status history.
  @Get(':id/lock')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('TC', 'HS', 'SPV')
  async revealLock(@Param('id') id: string, @Request() req: ExpressRequest & { user: any }) {
    const scope = await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    const user = req.user as any;
    const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
    const elevated = roles.some((r) => ['HS', 'SPV', 'SUPERADMIN'].includes(r));
    if (roles.includes('TC') && !elevated && scope.technicianId !== user?.id) {
      throw new ForbiddenException('Order ini tidak ditugaskan kepada Anda');
    }
    return this.serviceOrdersService.revealLock(id, user?.id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
  async findById(@Param('id') id: string, @Request() req: ExpressRequest & { user: any }) {
    const scope = await this.assertOrderAccess(req, id, { enforceTechOwnership: true });
    const user = req.user as any;
    const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
    // Include password only for HS/SPV/SUPERADMIN or the assigned TC
    const includePassword =
      roles.some((r) => ['HS', 'SPV', 'SUPERADMIN'].includes(r)) ||
      (roles.includes('TC') && scope.technicianId === user?.id);

    return this.serviceOrdersService.findById(id, includePassword);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN')
  async update(
    @Param('id') id: string,
    @Body() dto: Partial<CreateServiceOrderDto>,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id);
    return this.serviceOrdersService.update(id, dto, req.user.id);
  }

  @Post(':id/assign')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HS', 'SPV', 'SUPERADMIN')
  async assignTechnician(
    @Param('id') id: string,
    @Body() dto: AssignTechnicianDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.assignTechnician(id, dto, req.user.id);
  }

  @Post(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('TC', 'HS', 'SPV', 'SUPERADMIN')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.updateStatus(id, dto, req.user.id);
  }

  /** IGDERP-134: Tambah Waktu — extend estimasi/SLA due & log (In Progress only) */
  @Post(':id/add-time')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('TC', 'HS', 'SPV', 'SUPERADMIN')
  async addServiceTime(
    @Param('id') id: string,
    @Body() dto: AddServiceTimeDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.addTime(id, dto, req.user.id);
  }

  /** IGDERP-136: Tambah Layanan — one row at In Progress (CS/teknisi) */
  @Post(':id/layanan')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN', 'TC')
  async addLayanan(
    @Param('id') id: string,
    @Body() dto: AddLayananDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.addLayanan(id, dto, req.user.id);
  }

  @Post(':id/parts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN')
  async addParts(
    @Param('id') id: string,
    @Body() dto: AddPartsDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.addParts(id, dto, req.user.id);
  }

  @Patch(':id/warranty')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'OWNER', 'SUPERADMIN')
  async updateWarranty(
    @Param('id') id: string,
    @Body() dto: UpdateOrderWarrantyDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.updateWarranty(id, dto, req.user.id);
  }

  @Patch(':id/parts/:partId/warranty')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'OWNER', 'SUPERADMIN')
  async updatePartWarranty(
    @Param('id') id: string,
    @Param('partId') partId: string,
    @Body() dto: UpdatePartWarrantyDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.updatePartWarranty(
      id,
      partId,
      dto,
      req.user.id,
    );
  }

  @Delete(':id/parts/:partId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HS', 'SPV', 'SUPERADMIN')
  async removePart(
    @Param('id') id: string,
    @Param('partId') partId: string,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.removePart(id, partId, req.user.id);
  }

  @Delete(':id/layanan/:rowId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN', 'TC')
  async removeLayanan(
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.removeLayanan(id, rowId, req.user.id);
  }

  /** IGDERP-137: final tag mapping per layanan row — Ready only */
  @Patch(':id/layanan/:rowId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN', 'TC')
  async updateLayanan(
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() dto: UpdateLayananDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.updateLayananTags(id, rowId, dto.notes, req.user.id);
  }

  @Post(':id/photos')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'SUPERADMIN')
  async uploadPhotos(
    @Param('id') id: string,
    @Body() dto: UploadPhotosDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.uploadPhotos(id, dto, req.user.id);
  }

  // IGDERP-136 detail round: direct file upload per documentation stage
  // (multipart files[] + photoType; max 5 × 1MB images; volume-backed /uploads serve)
  @Post(':id/photos/upload')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'SUPERADMIN')
  @UseInterceptors(FilesInterceptor('files', 5))
  async uploadPhotoFiles(
    @Param('id') id: string,
    @UploadedFiles() files: Array<{ originalname: string; mimetype: string; size: number; buffer: Buffer }>,
    @Body() body: { photoType?: string; description?: string },
    @Request() req: any,
  ) {
    if (!files || files.length === 0) throw new BadRequestException('Minimal satu file foto wajib diunggah');
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
      enforceTechOwnership: true,
    });
    return this.serviceOrdersService.uploadPhotoFiles(id, files, body?.photoType || 'repair', body?.description, req.user.id);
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
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'HS', 'SPV', 'CMO', 'CFO', 'OWNER', 'SUPERADMIN')
  async processPayment(
    @Param('id') id: string,
    @Body() dto: ProcessPaymentDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id, {
      requireSmartRepairPerm: 'action.service.smart_repair.work',
    });
    return this.serviceOrdersService.processPayment(id, dto, req.user.id, req.user?.roles ?? []);
  }

  // IGDERP-171: void mistaken payment — caller must hold the SERVICE_PAYMENT_VOID
  // approver role (asserted in service against Admin approval settings).
  @Post(':id/payment/void')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('CS', 'TC', 'HS', 'SPV', 'CMO', 'CFO', 'OWNER', 'SUPERADMIN')
  async voidPayment(
    @Param('id') id: string,
    @Body() dto: VoidPaymentDto,
    @Request() req: any,
  ) {
    await this.assertOrderAccess(req, id);
    const roles: string[] = (req.user as any)?.roles || [];
    return this.serviceOrdersService.voidPayment(id, dto, (req.user as any)?.id, roles);
  }
}



