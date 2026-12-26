import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { NotificationsService, RecipientResolverService } from '../../notifications';
import { StorageService } from '../../../shared/services/storage.service';
import { assertFileMagic } from '../../../shared/utils/file-magic';
import { extname } from 'path';
import { resolveTenureAnchor } from '../../contracts/services/contracts.service';
import { LeaveRequestDto } from '../dto/leave-request.dto';
import { ApproveLeaveDto } from '../dto/approve-leave.dto';
import { RejectLeaveDto } from '../dto/reject-leave.dto';
import { CancelLeaveDto } from '../dto/cancel-leave.dto';
import { assertN1Approver } from './n1-approver';
import { wibDateOnly } from '../utils/wib-time.util';

@Injectable()
export class LeaveService {
  private readonly storage = new StorageService();

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly recipientResolver?: RecipientResolverService,
  ) {}

  private formatDate(date: Date | string): string {
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  private notifyLeave(
    eventType: string,
    resolveRecipients: (resolver: RecipientResolverService) => Promise<string[]>,
    input: {
      actorId: string;
      title: string;
      body: string;
      leaveId: string;
      branchId?: string | null;
    },
  ): void {
    if (!this.notifications || !this.recipientResolver) return;
    void (async () => {
      try {
        const recipientUserIds = await resolveRecipients(this.recipientResolver!);
        await this.notifications!.dispatch({
          eventType,
          recipientUserIds,
          actorId: input.actorId,
          title: input.title,
          body: input.body,
          actionUrl: '/hr/leave',
          mobileUrl: `/m/cuti/${input.leaveId}`,
          entityType: 'leave_request',
          entityId: input.leaveId,
          branchId: input.branchId ?? null,
        });
      } catch {
        // Notification side effects must never break leave flows.
      }
    })();
  }

  /**
   * IGDERP-275: leave supporting-document upload (sick note, etc.).
   * Returns the public URL to send as attachment_url. Max 2MB, images + PDF.
   */
  async uploadAttachment(
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    userId: string,
  ) {
    if (!file || !file.buffer || file.size === 0) {
      throw new BadRequestException('File lampiran wajib diunggah');
    }
    const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowed.includes(file.mimetype || '')) {
      throw new BadRequestException('Lampiran wajib JPG, PNG, atau PDF');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new BadRequestException('Maksimal 2MB per lampiran');
    }
    assertFileMagic(file.buffer, file.mimetype, file.originalname || 'lampiran');
    const ext = (extname(file.originalname || '').toLowerCase() || '.jpg').replace(/[^a-z0-9.]/g, '') || '.jpg';
    const name = `leave-${userId}-${Date.now()}${ext}`;
    const url = this.storage.save('leave-attachments', name, file.buffer);
    return { url };
  }

  /**
   * Calculate working days between two dates
   */
  private calculateWorkingDays(startDate: Date, endDate: Date): number {
    let count = 0;
    const current = new Date(startDate);
    while (current <= endDate) {
      const dayOfWeek = current.getDay();
      // Exclude weekends (Saturday = 6, Sunday = 0)
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        count++;
      }
      current.setDate(current.getDate() + 1);
    }
    return count;
  }

  /**
   * Legacy leave_type strings mapped to seeded master codes (IGDERP-261).
   * Transitional: FE now sends master codes, old clients still send these.
   */
  private legacyTypeMap: Record<string, string> = {
    annual: 'CUTI-TAHUNAN',
    sick: 'SAKIT',
    emergency: 'DARURAT',
    unpaid: 'TANPA-GAJI',
  };

  /**
   * Resolve a leave type code (master code or legacy string) to its master row.
   */
  async resolveLeaveType(code: string) {
    const masterCode = this.legacyTypeMap[code] ?? code;
    const leaveType = await this.prisma.leaveType.findFirst({
      where: { code: masterCode, deletedAt: null },
    });
    if (!leaveType) {
      throw new NotFoundException(`Leave type '${code}' not found`);
    }
    if (!leaveType.isActive) {
      throw new BadRequestException(`Leave type '${leaveType.name}' is inactive`);
    }
    return leaveType;
  }

  /**
   * Get leave balance for employee — quotas read from leave_types master.
   * Returns legacy keys (annual/sick/emergency) for existing FE plus a
   * dynamic `types` array for the new master-driven UI.
   */
  async getLeaveBalance(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const currentYear = new Date().getFullYear();
    const yearStart = new Date(currentYear, 0, 1);
    const yearEnd = new Date(currentYear, 11, 31, 23, 59, 59);

    // Get approved leave requests for current year
    const approvedLeaves = await this.prisma.leaveRequest.findMany({
      where: {
        employeeId,
        status: 'approved',
        startDate: {
          gte: yearStart,
          lte: yearEnd,
        },
      },
      include: { leaveType: true },
    });

    const masters = await this.prisma.leaveType.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: { code: 'asc' },
    });

    const types = masters.map((t) => {
      const used = approvedLeaves
        .filter((l) => l.leaveTypeId === t.id)
        .reduce((sum, l) => sum + l.totalDays, 0);
      return {
        code: t.code,
        name: t.name,
        isPaid: t.isPaid,
        quota: t.isPaid ? t.quotaDays : 0,
        used,
        remaining: t.isPaid ? t.quotaDays - used : 0,
        minTenureMonths: t.minTenureMonths ?? null,
      };
    });

    const byCode = (code: string) =>
      types.find((t) => t.code === code) ?? { quota: 0, used: 0, remaining: 0 };

    const annual = byCode('CUTI-TAHUNAN');
    const sick = byCode('SAKIT');
    const emergency = byCode('DARURAT');
    const unpaidUsed = approvedLeaves
      .filter((l) => l.leaveType?.code === 'TANPA-GAJI')
      .reduce((sum, l) => sum + l.totalDays, 0);

    return {
      employeeId,
      year: currentYear,
      annual: {
        quota: annual.quota,
        used: annual.used,
        remaining: annual.remaining,
      },
      sick: {
        quota: sick.quota,
        used: sick.used,
        remaining: sick.remaining,
      },
      emergency: {
        quota: emergency.quota,
        used: emergency.used,
        remaining: emergency.remaining,
      },
      unpaid: {
        used: unpaidUsed,
      },
      types,
    };
  }

  /**
   * Request leave
   */
  async requestLeave(dto: LeaveRequestDto, userId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { userId },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const startDate = new Date(dto.start_date);
    const endDate = new Date(dto.end_date);

    if (endDate < startDate) {
      throw new BadRequestException('End date must be after start date');
    }

    // Calculate total days (working days)
    const totalDays = this.calculateWorkingDays(startDate, endDate);
    if (totalDays < 1) {
      throw new BadRequestException('Total working days must be at least 1');
    }

    // Resolve leave type against leave_types master (IGDERP-261)
    const leaveType = await this.resolveLeaveType(dto.leave_type);

    // Minimum working time — anchored to the earliest start of the unbroken
    // contract chain (IGDERP-270 renewals never reset it; only a real service
    // gap does), falling back to hireDate for pre-contract employees.
    const tenureAnchor = await resolveTenureAnchor(this.prisma, employee.id, employee.hireDate ?? null);
    if (leaveType.minTenureMonths !== null && leaveType.minTenureMonths !== undefined && tenureAnchor) {
      const monthsWorked =
        (startDate.getFullYear() - tenureAnchor.getFullYear()) * 12 +
        (startDate.getMonth() - tenureAnchor.getMonth());
      if (monthsWorked < leaveType.minTenureMonths) {
        throw new BadRequestException(
          `Leave type '${leaveType.name}' requires at least ${leaveType.minTenureMonths} months of employment`,
        );
      }
    }

    // Advance-notice rule: standard 3 days, unless the master allows
    // same-day filing (maxApplyDelayDays = 0, e.g. SAKIT max pengajuan hari H)
    if (leaveType.maxApplyDelayDays === null || leaveType.maxApplyDelayDays === undefined) {
      const daysUntilStart = Math.floor((startDate.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
      if (daysUntilStart < 3) {
        throw new BadRequestException('Leave request must be submitted at least 3 days in advance');
      }
    } else {
      const filingDelayDays = Math.floor((new Date().getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
      if (filingDelayDays > leaveType.maxApplyDelayDays) {
        throw new BadRequestException(
          `Leave type '${leaveType.name}' must be filed within ${leaveType.maxApplyDelayDays} day(s) of start date`,
        );
      }
    }

    // Monthly frequency cap (e.g. SAKIT sebulan 1x)
    if (leaveType.maxRequestsPerMonth !== null && leaveType.maxRequestsPerMonth !== undefined) {
      const monthStart = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
      const monthEnd = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0, 23, 59, 59);
      const thisMonth = await this.prisma.leaveRequest.count({
        where: {
          employeeId: employee.id,
          leaveTypeId: leaveType.id,
          status: { in: ['pending', 'approved'] },
          startDate: { gte: monthStart, lte: monthEnd },
        },
      });
      if (thisMonth >= leaveType.maxRequestsPerMonth) {
        throw new BadRequestException(
          `Leave type '${leaveType.name}' is limited to ${leaveType.maxRequestsPerMonth}x per month`,
        );
      }
    }

    // Check leave balance (paid types only; unpaid skips quota)
    if (leaveType.isPaid) {
      const balance = await this.getLeaveBalance(employee.id);
      const entry = balance.types.find((t) => t.code === leaveType.code);
      if (entry && entry.remaining < totalDays) {
        throw new BadRequestException(`Insufficient ${leaveType.name} balance`);
      }
    }

    // Check for conflicting leave
    const conflictingLeave = await this.prisma.leaveRequest.findFirst({
      where: {
        employeeId: employee.id,
        status: { in: ['pending', 'approved'] },
        OR: [
          {
            startDate: { lte: endDate },
            endDate: { gte: startDate },
          },
        ],
      },
    });

    if (conflictingLeave) {
      throw new BadRequestException('Conflicting leave request found');
    }

    // Require attachment when the master says so (e.g. sick/emergency)
    if (leaveType.requiresAttachment && !dto.attachment_url) {
      throw new BadRequestException(`Attachment is required for ${leaveType.name} leave`);
    }

    // Create leave request
    const leaveRequest = await this.prisma.leaveRequest.create({
      data: {
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        startDate: startDate,
        endDate: endDate,
        totalDays: totalDays,
        reason: dto.reason,
        attachmentUrl: dto.attachment_url,
        requestedBy: userId,
        status: 'pending',
      },
      include: {
        employee: {
          include: { user: true },
        },
        leaveType: true,
      },
    });

    const requesterName = leaveRequest.employee?.user?.fullName ?? 'Karyawan';
    this.notifyLeave(
      'hr.leave.submitted',
      (resolver) => resolver.resolveN1Approvers(employee.id),
      {
        actorId: userId,
        title: 'Pengajuan Cuti',
        body: `${requesterName} mengajukan ${leaveType.name} tanggal ${this.formatDate(startDate)} s/d ${this.formatDate(endDate)} (${totalDays} hari).`,
        leaveId: leaveRequest.id,
        branchId: employee.branchId ?? leaveRequest.employee?.branchId ?? null,
      },
    );

    return leaveRequest;
  }

  /**
   * Approve leave — step 1 (direct atasan, N+1).
   * pending → manager_approved. Final approval is step 2 (CHR).
   */
  async approveLeave(leaveId: string, _dto: ApproveLeaveDto, userId: string, userRoles: string[]) {
    const leaveRequest = await this.prisma.leaveRequest.findUnique({
      where: { id: leaveId },
      include: { employee: true },
    });

    if (!leaveRequest) {
      throw new NotFoundException('Leave request not found');
    }

    if (leaveRequest.status !== 'pending') {
      throw new BadRequestException('Leave request is not pending');
    }

    if (leaveRequest.requestedBy === userId) {
      throw new ForbiddenException('Requester cannot approve their own leave');
    }

    // N+1: only the requester's direct parent title in the same branch
    // (or SUPERADMIN/OWNER bypass) may take step 1.
    await assertN1Approver(this.prisma, leaveRequest.employeeId, userId, userRoles);

    const updated = await this.prisma.leaveRequest.update({
      where: { id: leaveId },
      data: {
        status: 'manager_approved',
        managerApprovedBy: userId,
        managerApprovedAt: new Date(),
      },
      include: {
        employee: {
          include: { user: true },
        },
      },
    });

    const requesterUserId = leaveRequest.requestedBy;
    const requesterName = updated.employee?.user?.fullName ?? 'Karyawan';
    this.notifyLeave(
      'hr.leave.manager_approved',
      async (resolver) => [
        ...(await resolver.resolveHrFinalizers(leaveRequest.employee?.branchId ?? null)),
        ...(requesterUserId ? [requesterUserId] : []),
      ],
      {
        actorId: userId,
        title: 'Cuti Disetujui Atasan',
        body: `Pengajuan cuti ${requesterName} tanggal ${this.formatDate(leaveRequest.startDate)} s/d ${this.formatDate(leaveRequest.endDate)} telah disetujui atasan dan menunggu persetujuan HR.`,
        leaveId: leaveRequest.id,
        branchId: leaveRequest.employee?.branchId ?? null,
      },
    );

    return updated;
  }

  /**
   * Approve leave — step 2 / final (HR: CHR, or SPV-HRD as HR head —
   * IGDERP-314 follow-up: no CHR user exists on prod, so the HR-head
   * role finalizes; CHR keeps access for when the title is staffed).
   * IGDERP-275: manager_approved → approved + attendance placeholders.
   */
  async approveLeaveHr(leaveId: string, userId: string, userRoles: string[]) {
    const hasPermission = ['CHR', 'SPV-HRD'].some((role) => userRoles.includes(role));
    if (!hasPermission) {
      throw new ForbiddenException('Only CHR or SPV-HRD can finalize leave approval (step 2)');
    }

    const leaveRequest = await this.prisma.leaveRequest.findUnique({
      where: { id: leaveId },
      include: { employee: true },
    });

    if (!leaveRequest) {
      throw new NotFoundException('Leave request not found');
    }

    if (leaveRequest.status !== 'manager_approved') {
      throw new BadRequestException('Leave request needs manager approval first');
    }

    // Update leave request
    const approved = await this.prisma.leaveRequest.update({
      where: { id: leaveId },
      data: {
        status: 'approved',
        hrApprovedBy: userId,
        hrApprovedAt: new Date(),
        approvedBy: userId,
        approvedAt: new Date(),
      },
      include: {
        employee: {
          include: { user: true },
        },
      },
    });

    // Create attendance placeholders for leave days (WIB date-only days)
    const startDay = wibDateOnly(new Date(leaveRequest.startDate));
    const endDay = wibDateOnly(new Date(leaveRequest.endDate));
    const current = new Date(startDay);
    while (current <= endDay) {
      const dayOfWeek = current.getUTCDay();
      // Only create for weekdays
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        const day = new Date(current);
        await this.prisma.attendance.upsert({
          where: {
            employeeId_date: {
              employeeId: leaveRequest.employeeId,
              date: day,
            },
          },
          update: {
            status: 'leave',
          },
          create: {
            employeeId: leaveRequest.employeeId,
            date: day,
            branchId: leaveRequest.employee.branchId || '',
            status: 'leave',
          },
        });
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    const requesterUserId = leaveRequest.requestedBy;
    const requesterName = approved.employee?.user?.fullName ?? 'Karyawan';
    this.notifyLeave(
      'hr.leave.decided',
      async () => (requesterUserId ? [requesterUserId] : []),
      {
        actorId: userId,
        title: 'Cuti Disetujui',
        body: `Pengajuan cuti ${requesterName} tanggal ${this.formatDate(leaveRequest.startDate)} s/d ${this.formatDate(leaveRequest.endDate)} telah disetujui HR.`,
        leaveId: leaveRequest.id,
        branchId: leaveRequest.employee?.branchId ?? null,
      },
    );

    return approved;
  }

  /**
   * Reject leave — step 1 rejects `pending` (direct atasan N+1), step 2
   * rejects `manager_approved` (CHR, or SPV-HRD as HR head — IGDERP-314
   * follow-up). SUPERADMIN/OWNER bypass either step.
   */
  async rejectLeave(leaveId: string, dto: RejectLeaveDto, userId: string, userRoles: string[]) {
    // IGDERP-314 follow-up: the step-2 finalizer role (CHR, or SPV-HRD
    // as HR head) rejects manager_approved.
    const isHr = ['CHR', 'SPV-HRD'].some((role) => userRoles.includes(role));

    const leaveRequest = await this.prisma.leaveRequest.findUnique({
      where: { id: leaveId },
    });

    if (!leaveRequest) {
      throw new NotFoundException('Leave request not found');
    }

    if (leaveRequest.status === 'pending') {
      // N+1: only the direct atasan (or bypass) may reject at step 1.
      await assertN1Approver(this.prisma, leaveRequest.employeeId, userId, userRoles);
    } else if (leaveRequest.status === 'manager_approved') {
      if (!isHr) {
        throw new ForbiddenException('Only CHR or SPV-HRD can reject after manager approval');
      }
    } else {
      throw new BadRequestException('Leave request is not awaiting your decision');
    }

    const rejected = await this.prisma.leaveRequest.update({
      where: { id: leaveId },
      data: {
        status: 'rejected',
        rejectedBy: userId,
        rejectedAt: new Date(),
        rejectionReason: dto.reason,
      },
      include: {
        employee: {
          include: { user: true },
        },
      },
    });

    const requesterUserId = leaveRequest.requestedBy;
    const requesterName = rejected.employee?.user?.fullName ?? 'Karyawan';
    this.notifyLeave(
      'hr.leave.decided',
      async () => (requesterUserId ? [requesterUserId] : []),
      {
        actorId: userId,
        title: 'Cuti Ditolak',
        body: `Pengajuan cuti ${requesterName} tanggal ${this.formatDate(leaveRequest.startDate)} s/d ${this.formatDate(leaveRequest.endDate)} ditolak. Alasan: ${dto.reason ?? '-'}`,
        leaveId: leaveRequest.id,
        branchId: rejected.employee?.branchId ?? null,
      },
    );

    return rejected;
  }

  /**
   * Cancel leave
   */
  async cancelLeave(leaveId: string, dto: CancelLeaveDto, userId: string) {
    const leaveRequest = await this.prisma.leaveRequest.findUnique({
      where: { id: leaveId },
      include: { employee: true },
    });

    if (!leaveRequest) {
      throw new NotFoundException('Leave request not found');
    }

    // Check if user owns this leave request
    if (leaveRequest.requestedBy !== userId) {
      throw new ForbiddenException('You can only cancel your own leave requests');
    }

    if (leaveRequest.status !== 'approved') {
      throw new BadRequestException('Only approved leave can be cancelled');
    }

    // Check if leave has started
    if (new Date() >= leaveRequest.startDate) {
      throw new BadRequestException('Cannot cancel leave that has already started');
    }

    const previousStatus: string = leaveRequest.status;
    const wasPending = previousStatus === 'pending';
    // Update leave request
    const cancelled = await this.prisma.leaveRequest.update({
      where: { id: leaveId },
      data: {
        status: 'cancelled',
        cancelledBy: userId,
        cancelledAt: new Date(),
        cancellationReason: dto.reason,
      },
      include: {
        employee: {
          include: { user: true },
        },
      },
    });

    // Remove attendance placeholders (WIB date-only days)
    const startDay = wibDateOnly(new Date(leaveRequest.startDate));
    const endDay = wibDateOnly(new Date(leaveRequest.endDate));
    const current = new Date(startDay);
    while (current <= endDay) {
      const dayOfWeek = current.getUTCDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        await this.prisma.attendance.deleteMany({
          where: {
            employeeId: leaveRequest.employeeId,
            date: new Date(current),
            status: 'leave',
          },
        });
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    const requesterName = cancelled.employee?.user?.fullName ?? 'Karyawan';
    this.notifyLeave(
      'hr.leave.cancelled',
      (resolver) =>
        wasPending
          ? resolver.resolveN1Approvers(leaveRequest.employeeId)
          : resolver.resolveHrFinalizers(leaveRequest.employee?.branchId ?? null),
      {
        actorId: userId,
        title: 'Cuti Dibatalkan',
        body: `Pengajuan cuti ${requesterName} tanggal ${this.formatDate(leaveRequest.startDate)} s/d ${this.formatDate(leaveRequest.endDate)} dibatalkan. Alasan: ${dto.reason ?? '-'}`,
        leaveId: leaveRequest.id,
        branchId: leaveRequest.employee?.branchId ?? null,
      },
    );

    return cancelled;
  }

  /**
   * List leave requests
   */
  async findAll(employeeId?: string, status?: string, startDate?: Date, endDate?: Date) {
    const where: any = {};

    if (employeeId) {
      where.employeeId = employeeId;
    }

    if (status) {
      where.status = status;
    }

    if (startDate || endDate) {
      where.OR = [];
      if (startDate && endDate) {
        where.OR.push({
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        });
      }
    }

    const [data, total] = await Promise.all([
      this.prisma.leaveRequest.findMany({
        where,
        include: {
          employee: {
            include: { user: true },
          },
          leaveType: true,
        },
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.leaveRequest.count({ where }),
    ]);

    return {
      data,
      total,
    };
  }
}

