import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { NotificationsService, RecipientResolverService } from '../../notifications';
import { CreateAttendanceCorrectionDto } from '../dto/attendance-correction.dto';
import { wibDateOnly } from '../utils/wib-time.util';
import { computeTotalHours } from './attendance.service';
import { isGlobalBranchUser } from '../../../common/branch-access.util';
import { hasAnyUserPermission } from '../../../shared/utils/permissions.util';

/**
 * IGDERP-373: presensi correction requests.
 * Employee files date + corrected clock times + reason; a manager approve
 * writes the times onto the attendance record (find-or-create), reject
 * closes with a reason. Only one pending correction per employee+date.
 */
@Injectable()
export class AttendanceCorrectionService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly recipientResolver?: RecipientResolverService,
  ) {}

  private formatDate(date: Date | string): string {
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  private notifyCorrection(
    eventType: string,
    resolveRecipients: (resolver: RecipientResolverService) => Promise<string[]>,
    input: {
      actorId: string;
      title: string;
      body: string;
      correctionId: string;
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
          actionUrl: '/hr/attendance',
          mobileUrl: `/m/presensi/${input.correctionId}`,
          entityType: 'attendance_correction',
          entityId: input.correctionId,
          branchId: input.branchId ?? null,
        });
      } catch {
        // Notification side effects must never break correction flows.
      }
    })();
  }

  private async ownEmployee(userId: string) {
    const employee = await this.prisma.employee.findUnique({ where: { userId } });
    if (!employee) throw new NotFoundException('Employee not found');
    if (!(employee as any).isActive) throw new BadRequestException('Employee is not active');
    return employee as any;
  }

  async create(userId: string, dto: CreateAttendanceCorrectionDto) {
    const employee = await this.ownEmployee(userId);
    if (!dto.correctClockIn && !dto.correctClockOut) {
      throw new BadRequestException('Isi koreksi Clock In dan/atau Clock Out');
    }
    const date = wibDateOnly(new Date(dto.date));
    const dup = await (this.prisma as any).attendanceCorrection.findFirst({
      where: { employeeId: employee.id, date, status: 'pending' },
    });
    if (dup) throw new BadRequestException('Sudah ada koreksi menunggu untuk tanggal ini');
    let attendanceId: string | null = dto.attendanceId ?? null;
    if (attendanceId) {
      const att = await this.prisma.attendance.findUnique({ where: { id: attendanceId } });
      if (!att || (att as any).employeeId !== employee.id) {
        throw new BadRequestException('Data absensi tidak ditemukan');
      }
    } else {
      const att = await this.prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId: employee.id, date } },
      });
      attendanceId = att ? (att as any).id : null;
    }
    const created = await (this.prisma as any).attendanceCorrection.create({
      data: {
        attendanceId,
        employeeId: employee.id,
        date,
        correctClockIn: dto.correctClockIn ? new Date(dto.correctClockIn) : null,
        correctClockOut: dto.correctClockOut ? new Date(dto.correctClockOut) : null,
        reason: dto.reason,
        photoUrl: dto.photoUrl ?? null,
        requestedBy: userId,
      },
    });

    const requesterName = employee.user?.fullName ?? 'Karyawan';
    this.notifyCorrection(
      'hr.attendance_correction.submitted',
      async (resolver) => [
        ...(await resolver.resolveN1Approvers(employee.id)),
        ...(await resolver.resolveHrFinalizers(employee.branchId ?? null)),
      ],
      {
        actorId: userId,
        title: 'Pengajuan Koreksi Absensi',
        body: `${requesterName} mengajukan koreksi absensi tanggal ${this.formatDate(date)}. Alasan: ${dto.reason}`,
        correctionId: created.id,
        branchId: employee.branchId ?? null,
      },
    );

    return created;
  }

  async mine(userId: string) {
    const employee = await this.ownEmployee(userId);
    return (this.prisma as any).attendanceCorrection.findMany({
      where: { employeeId: employee.id },
      orderBy: { date: 'desc' },
      include: { attendance: true },
    });
  }

  async pending(branchIds?: string[]) {
    return (this.prisma as any).attendanceCorrection.findMany({
      where: {
        status: 'pending',
        ...(branchIds ? { employee: { branchId: { in: branchIds } } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      include: { employee: true, attendance: true },
    });
  }

  async approve(id: string, deciderId: string) {
    const c = await (this.prisma as any).attendanceCorrection.findUnique({
      where: { id },
      include: { employee: true },
    });
    if (!c) throw new NotFoundException('Koreksi tidak ditemukan');
    if (c.status !== 'pending') throw new BadRequestException('Koreksi sudah diproses');
    const data: any = { adjustedBy: deciderId, adjustmentReason: c.reason };
    if (c.correctClockIn) data.clockIn = c.correctClockIn;
    if (c.correctClockOut) data.clockOut = c.correctClockOut;
    if (c.attendanceId) {
      const existing = await this.prisma.attendance.findUnique({ where: { id: c.attendanceId } });
      const mergedIn = c.correctClockIn ?? (existing as any)?.clockIn ?? null;
      const mergedOut = c.correctClockOut ?? (existing as any)?.clockOut ?? null;
      if (mergedIn && mergedOut) {
        data.totalHours = computeTotalHours(
          new Date(mergedIn),
          new Date(mergedOut),
          (existing as any)?.breakTime,
        );
      }
      await this.prisma.attendance.update({ where: { id: c.attendanceId }, data });
    } else {
      const existing = await this.prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId: c.employeeId, date: c.date } },
      });
      if (existing) {
        const mergedIn = c.correctClockIn ?? (existing as any)?.clockIn ?? null;
        const mergedOut = c.correctClockOut ?? (existing as any)?.clockOut ?? null;
        if (mergedIn && mergedOut) {
          data.totalHours = computeTotalHours(
            new Date(mergedIn),
            new Date(mergedOut),
            (existing as any)?.breakTime,
          );
        }
        await this.prisma.attendance.update({ where: { id: (existing as any).id }, data });
      } else {
        const createData: any = {
          employeeId: c.employeeId,
          date: c.date,
          branchId: c.employee.branchId,
          clockIn: c.correctClockIn ?? null,
          clockOut: c.correctClockOut ?? null,
          status: 'present',
          approvalStatus: 'approved',
          adjustedBy: deciderId,
          adjustmentReason: c.reason,
        };
        if (c.correctClockIn && c.correctClockOut) {
          createData.totalHours = computeTotalHours(
            new Date(c.correctClockIn),
            new Date(c.correctClockOut),
            null,
          );
        }
        await this.prisma.attendance.create({ data: createData });
      }
    }
    const updated = await (this.prisma as any).attendanceCorrection.update({
      where: { id },
      data: { status: 'approved', decidedBy: deciderId, decidedAt: new Date() },
    });

    const requesterUserId = c.requestedBy;
    this.notifyCorrection(
      'hr.attendance_correction.decided',
      async () => (requesterUserId ? [requesterUserId] : []),
      {
        actorId: deciderId,
        title: 'Koreksi Absensi Disetujui',
        body: `Pengajuan koreksi absensi tanggal ${this.formatDate(c.date)} telah disetujui.`,
        correctionId: c.id,
        branchId: c.employee?.branchId ?? null,
      },
    );

    return updated;
  }

  async reject(id: string, deciderId: string, reason: string) {
    const c = await (this.prisma as any).attendanceCorrection.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Koreksi tidak ditemukan');
    if (c.status !== 'pending') throw new BadRequestException('Koreksi sudah diproses');
    if (!reason?.trim()) throw new BadRequestException('Alasan penolakan wajib diisi');
    const updated = await (this.prisma as any).attendanceCorrection.update({
      where: { id },
      data: { status: 'rejected', decidedBy: deciderId, decidedAt: new Date(), rejectReason: reason },
    });

    const requesterUserId = c.requestedBy;
    this.notifyCorrection(
      'hr.attendance_correction.decided',
      async () => (requesterUserId ? [requesterUserId] : []),
      {
        actorId: deciderId,
        title: 'Koreksi Absensi Ditolak',
        body: `Pengajuan koreksi absensi tanggal ${this.formatDate(c.date)} ditolak. Alasan: ${reason}`,
        correctionId: c.id,
      },
    );

    return updated;
  }

  assertManager(
    userOrRoles:
      | { roles?: string[]; permissions?: string[]; role?: { code?: string } }
      | string[] = [],
  ) {
    const user = Array.isArray(userOrRoles) ? { roles: userOrRoles } : userOrRoles;
    const ok =
      isGlobalBranchUser(user) ||
      hasAnyUserPermission(user, ['hr.attendance.approve']);
    if (!ok) throw new ForbiddenException('Hanya atasan yang dapat memproses koreksi');
  }
}
