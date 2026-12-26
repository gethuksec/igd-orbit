import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { AttendanceCorrectionService } from './attendance-correction.service';

/** IGDERP-373: presensi correction create → approve (applies times) / reject. */
describe('AttendanceCorrectionService (IGDERP-373)', () => {
  let service: AttendanceCorrectionService;
  let prisma: any;
  const emp = { id: 'emp-1', userId: 'u-1', isActive: true, branchId: 'b-1' };
  const corr = (over: any = {}) => ({
    id: 'c-1',
    employeeId: 'emp-1',
    date: new Date('2026-12-05T00:00:00Z'),
    correctClockIn: new Date('2026-12-05T08:00:00Z'),
    correctClockOut: null,
    reason: 'Lupa clock in, satpam jadi saksi',
    status: 'pending',
    requestedBy: 'u-1',
    employee: emp,
    ...over,
  });

  beforeEach(async () => {
    prisma = {
      employee: { findUnique: jest.fn().mockResolvedValue(emp) },
      attendanceCorrection: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn(),
        create: jest.fn(async ({ data }: any) => ({ id: 'c-1', status: 'pending', ...data })),
        findMany: jest.fn().mockResolvedValue([corr()]),
        update: jest.fn(async ({ data }: any) => ({ ...corr(), ...data })),
      },
      attendance: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn(async ({ data }: any) => ({ id: 'a-1', ...data })),
        create: jest.fn(async ({ data }: any) => ({ id: 'a-1', ...data })),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AttendanceCorrectionService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get<AttendanceCorrectionService>(AttendanceCorrectionService);
  });

  it('create links existing attendance record when present', async () => {
    prisma.attendance.findUnique.mockResolvedValue({ id: 'a-9', employeeId: 'emp-1' });
    const res = await service.create('u-1', {
      date: '2026-12-05',
      correctClockIn: '2026-12-05T08:00:00+07:00',
      reason: 'Lupa clock in',
    } as any);
    expect(res.attendanceId).toBe('a-9');
  });

  it('create rejects empty corrections and duplicates', async () => {
    await expect(
      service.create('u-1', { date: '2026-12-05', reason: 'x' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    prisma.attendanceCorrection.findFirst.mockResolvedValue(corr());
    await expect(
      service.create('u-1', { date: '2026-12-05', correctClockIn: '2026-12-05T08:00:00+07:00', reason: 'x' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('approve writes corrected times onto existing attendance', async () => {
    prisma.attendanceCorrection.findUnique.mockResolvedValue(corr({ attendanceId: 'a-9' }));
    const res = await service.approve('c-1', 'mgr-1');
    expect(prisma.attendance.update).toHaveBeenCalledWith({
      where: { id: 'a-9' },
      data: expect.objectContaining({ adjustedBy: 'mgr-1' }),
    });
    expect(res.status).toBe('approved');
  });

  it('approve creates an attendance row when none exists', async () => {
    prisma.attendanceCorrection.findUnique.mockResolvedValue(corr({ attendanceId: null }));
    await service.approve('c-1', 'mgr-1');
    expect(prisma.attendance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ employeeId: 'emp-1', approvalStatus: 'approved' }),
    });
  });

  it('approve/reject on processed correction fails; reject needs reason; non-manager blocked', async () => {
    prisma.attendanceCorrection.findUnique.mockResolvedValue(corr({ status: 'approved' }));
    await expect(service.approve('c-1', 'mgr-1')).rejects.toBeInstanceOf(BadRequestException);
    prisma.attendanceCorrection.findUnique.mockResolvedValue(corr());
    await expect(service.reject('c-1', 'mgr-1', '')).rejects.toBeInstanceOf(BadRequestException);
    const res = await service.reject('c-1', 'mgr-1', 'Jam tidak sesuai roster');
    expect(res.status).toBe('rejected');
    expect(() => service.assertManager({ roles: ['STAFF'] })).toThrow(ForbiddenException);
    expect(() =>
      service.assertManager({ roles: ['SPV'], permissions: ['hr.attendance.approve'] }),
    ).not.toThrow();
    prisma.attendanceCorrection.findUnique.mockResolvedValueOnce(null);
    await expect(service.approve('missing', 'mgr-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
