import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../shared/services/prisma.service';
import { FileTokenService } from '../../../shared/services/file-token.service';
import { ShiftsService } from '../../shifts/shifts.service';
import { AttendanceService, computeTotalHours } from './attendance.service';
import { AttendanceController } from '../attendance.controller';
import { formatWibTimeHHMM, wibDateKey, wibDateOnly } from '../utils/wib-time.util';

/**
 * Attendance WIB day bucket, scoping, total-hours consistency and
 * controller branch validation.
 */
describe('attendance WIB/time fix', () => {
  describe('wib-time util', () => {
    it('wibDateOnly maps 00:00-06:59 WIB to the WIB calendar date', () => {
      expect(wibDateOnly(new Date('2026-11-24T18:30:00Z')).toISOString()).toBe(
        '2026-11-25T00:00:00.000Z',
      );
      expect(wibDateOnly(new Date('2026-11-24T16:59:59Z')).toISOString()).toBe(
        '2026-11-24T00:00:00.000Z',
      );
    });

    it('formatWibTimeHHMM formats UTC instants in Asia/Jakarta 24h', () => {
      expect(formatWibTimeHHMM('2026-12-05T08:00:00Z')).toBe('15:00');
      expect(formatWibTimeHHMM('2026-12-05T17:05:00Z')).toBe('00:05');
      expect(formatWibTimeHHMM(null)).toBe('--:--');
      expect(formatWibTimeHHMM('not-a-date')).toBe('--:--');
    });

    it('wibDateKey keeps date-only values and shifts late-UTC instants', () => {
      expect(wibDateKey('2026-12-05')).toBe('2026-12-05');
      expect(wibDateKey(new Date('2026-12-05T00:00:00Z'))).toBe('2026-12-05');
      expect(wibDateKey('2026-12-05T20:00:00Z')).toBe('2026-12-06');
    });
  });

  describe('computeTotalHours', () => {
    const at = (iso: string) => new Date(iso);
    it('immediate and <=1h durations clamp to 0', () => {
      expect(computeTotalHours(at('2026-11-24T08:00:00Z'), at('2026-11-24T08:00:00Z')).toNumber()).toBe(0);
      expect(computeTotalHours(at('2026-11-24T08:00:00Z'), at('2026-11-24T08:30:00Z')).toNumber()).toBe(0);
      expect(computeTotalHours(at('2026-11-24T08:00:00Z'), at('2026-11-24T09:00:00Z')).toNumber()).toBe(0);
    });
    it('subtracts default 1h break when >1h and supports custom break', () => {
      expect(computeTotalHours(at('2026-11-24T08:00:00Z'), at('2026-11-24T18:00:00Z')).toNumber()).toBe(9);
      expect(
        computeTotalHours(at('2026-11-24T08:00:00Z'), at('2026-11-24T12:00:00Z'), new Decimal(0.5)).toNumber(),
      ).toBe(3.5);
      expect(computeTotalHours(at('2026-11-24T08:00:00Z'), at('2026-11-24T08:30:00Z'), 0.5).toNumber()).toBe(0);
    });
  });

  describe('AttendanceService clock + scoping', () => {
    let service: AttendanceService;
    let prisma: any;
    let resolveShift: jest.Mock;
    const employee = { id: 'emp-1', userId: 'u-1', isActive: true, branchId: 'b-1' };
    const branch = { id: 'b-1', operatingHours: null };

    beforeEach(async () => {
      resolveShift = jest.fn(async () => null);
      prisma = {
        employee: { findUnique: jest.fn().mockResolvedValue(employee), findMany: jest.fn() },
        branch: { findUnique: jest.fn().mockResolvedValue(branch) },
        attendance: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          upsert: jest.fn(async ({ create }: any) => ({ id: 'att-1', ...create })),
          update: jest.fn(async ({ data }: any) => ({ id: 'att-1', ...data })),
        },
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          AttendanceService,
          FileTokenService,
          { provide: PrismaService, useValue: prisma },
          { provide: ShiftsService, useValue: { resolveShiftForDate: resolveShift } },
        ],
      }).compile();
      service = module.get<AttendanceService>(AttendanceService);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('clockIn buckets 01:30 WIB into the WIB date and stores real now', async () => {
      const now = new Date('2026-11-24T18:30:00Z'); // 2026-11-25 01:30 WIB
      jest.useFakeTimers().setSystemTime(now);
      await service.clockIn('u-1', { method: 'manual', branch_id: 'b-1' } as any);
      const payload = prisma.attendance.upsert.mock.calls[0][0];
      expect(payload.where.employeeId_date.date.toISOString()).toBe('2026-11-25T00:00:00.000Z');
      expect(payload.create.date.toISOString()).toBe('2026-11-25T00:00:00.000Z');
      expect(payload.create.clockIn.toISOString()).toBe(now.toISOString());
      // Shift resolver receives the real instant; it normalizes WIB itself.
      expect(resolveShift).toHaveBeenCalledWith('emp-1', now);
    });

    it('clockOut falls back to latest open record when today record is missing', async () => {
      const now = new Date('2026-11-24T18:30:00Z');
      jest.useFakeTimers().setSystemTime(now);
      prisma.attendance.findUnique.mockResolvedValue(null);
      prisma.attendance.findFirst.mockResolvedValue({
        id: 'att-open',
        employeeId: 'emp-1',
        clockIn: new Date('2026-11-24T01:00:00Z'),
        clockOut: null,
        breakTime: null,
        internalNotes: null,
        branch: { operatingHours: null },
      });
      const res: any = await service.clockOut('u-1', { method: 'manual' } as any);
      expect(prisma.attendance.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { employeeId: 'emp-1', clockIn: { not: null }, clockOut: null },
          orderBy: { date: 'desc' },
        }),
      );
      const update = prisma.attendance.update.mock.calls[0][0];
      expect(update.where).toEqual({ id: 'att-open' });
      expect(update.data.clockOut.toISOString()).toBe(now.toISOString());
      expect(update.data.totalHours.toNumber()).toBe(16.5);
      expect(res.id).toBe('att-1');
    });

    it('manualAdjustment merges one changed side and clamps totalHours >= 0', async () => {
      prisma.attendance.findUnique.mockResolvedValue({
        id: 'att-1',
        clockIn: new Date('2026-11-24T01:00:00Z'),
        clockOut: new Date('2026-11-24T04:00:00Z'),
        breakTime: null,
      });
      await service.manualAdjustment(
        { attendance_id: 'att-1', reason: 'koreksi', clock_in: '2026-11-24T03:30:00Z' } as any,
        'u-mgr',
        ['HS'],
      );
      expect(prisma.attendance.update.mock.calls[0][0].data.totalHours.toNumber()).toBe(0);

      prisma.attendance.update.mockClear();
      await service.manualAdjustment(
        { attendance_id: 'att-1', reason: 'koreksi', clock_out: '2026-11-24T04:00:00Z' } as any,
        'u-mgr',
        ['HS'],
      );
      expect(prisma.attendance.update.mock.calls[0][0].data.totalHours.toNumber()).toBe(2);
    });

    it('findAll throws Forbidden for non-manager foreign employeeId', async () => {
      prisma.employee.findUnique.mockResolvedValue({ id: 'emp-1' });
      await expect(service.findAll('u-1', 'emp-2')).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.attendance.findMany).not.toHaveBeenCalled();
    });

    it('findAll scopes missing own employee to __none__ (no leak)', async () => {
      prisma.employee.findUnique.mockResolvedValue(null);
      await service.findAll('u-1');
      expect(prisma.attendance.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ employeeId: '__none__' }) }),
      );
    });

    it('findAll applies approvalStatus filter when provided and not all', async () => {
      await service.findAll(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'pending',
      );
      expect(prisma.attendance.findMany.mock.calls[0][0].where.approvalStatus).toBe('pending');
      await service.findAll(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'all',
      );
      expect(prisma.attendance.findMany.mock.calls[1][0].where.approvalStatus).toBeUndefined();
    });
  });

  describe('ShiftsService.resolveShiftForDate WIB day', () => {
    it('normalizes a WIB evening UTC instant to the next WIB date', async () => {
      const prisma: any = {
        employee: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'e1',
            position: { id: 'p1', rank: 6, defaultShiftId: null },
            defaultShift: null,
          }),
        },
        shiftRosterEntry: { findFirst: jest.fn().mockResolvedValue(null) },
        shiftAssignment: { findMany: jest.fn().mockResolvedValue([]) },
        shift: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const shifts = new ShiftsService(prisma);
      await shifts.resolveShiftForDate('e1', new Date('2026-11-24T18:30:00Z'));
      expect(prisma.shiftRosterEntry.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { employeeId: 'e1', date: new Date('2026-11-25T00:00:00.000Z') },
        }),
      );
      expect(prisma.shiftAssignment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ startDate: { lte: new Date('2026-11-25T00:00:00.000Z') } }),
        }),
      );
    });
  });

  describe('AttendanceController branch validation', () => {
    let service: any;
    let ctrl: AttendanceController;
    beforeEach(() => {
      service = {
        getRoster: jest.fn().mockResolvedValue({}),
        findAll: jest.fn().mockResolvedValue({}),
      };
      ctrl = new AttendanceController(service, {} as any);
    });

    it('staff supplied branchId is validated against accessible branches', async () => {
      const req = { user: { id: 'u-1', roles: ['HS'], branchIds: ['b-1'] } } as any;
      await expect(
        ctrl.findAll(req, undefined, undefined, undefined, undefined, undefined, 'b-2'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(ctrl.getRoster(req, undefined, 'b-2')).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('staff allowed branchId is passed through and approvalStatus forwarded', async () => {
      const req = { user: { id: 'u-1', roles: ['STAFF'], branchIds: ['b-1'] } } as any;
      await ctrl.findAll(
        req,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'b-1',
        'pending',
      );
      expect(service.findAll).toHaveBeenCalledWith(
        'u-1',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'b-1',
        undefined,
        'pending',
      );
    });
  });
});
