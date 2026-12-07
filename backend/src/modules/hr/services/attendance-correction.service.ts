import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreateAttendanceCorrectionDto } from '../dto/attendance-correction.dto';

/**
 * IGDERP-373: presensi correction requests.
 * Employee files date + corrected clock times + reason; a manager approve
 * writes the times onto the attendance record (find-or-create), reject
 * closes with a reason. Only one pending correction per employee+date.
 */
@Injectable()
export class AttendanceCorrectionService {
  constructor(private readonly prisma: PrismaService) {}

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
    const date = new Date(dto.date);
    date.setHours(0, 0, 0, 0);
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
    return (this.prisma as any).attendanceCorrection.create({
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
      await this.prisma.attendance.update({ where: { id: c.attendanceId }, data });
    } else {
      const existing = await this.prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId: c.employeeId, date: c.date } },
      });
      if (existing) {
        await this.prisma.attendance.update({ where: { id: (existing as any).id }, data });
      } else {
        await this.prisma.attendance.create({
          data: {
            employeeId: c.employeeId,
            date: c.date,
            branchId: c.employee.branchId,
            clockIn: c.correctClockIn ?? null,
            clockOut: c.correctClockOut ?? null,
            status: 'present',
            approvalStatus: 'approved',
            adjustedBy: deciderId,
            adjustmentReason: c.reason,
          } as any,
        });
      }
    }
    return (this.prisma as any).attendanceCorrection.update({
      where: { id },
      data: { status: 'approved', decidedBy: deciderId, decidedAt: new Date() },
    });
  }

  async reject(id: string, deciderId: string, reason: string) {
    const c = await (this.prisma as any).attendanceCorrection.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Koreksi tidak ditemukan');
    if (c.status !== 'pending') throw new BadRequestException('Koreksi sudah diproses');
    if (!reason?.trim()) throw new BadRequestException('Alasan penolakan wajib diisi');
    return (this.prisma as any).attendanceCorrection.update({
      where: { id },
      data: { status: 'rejected', decidedBy: deciderId, decidedAt: new Date(), rejectReason: reason },
    });
  }

  assertManager(roles: string[] = []) {
    const ok = ['OWNER', 'CFO', 'CHR', 'HS', 'SPV', 'SUPERADMIN'].some((r) => roles.includes(r));
    if (!ok) throw new ForbiddenException('Hanya atasan yang dapat memproses koreksi');
  }
}
