import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { MobileDetailService } from './mobile-detail.service';

/** IGDERP-373: unified mobile detail payload per kind + access gate.
 *  IGDERP-391: access is entitlement-based (owner / admin / line title /
 *  HR finalizer / direct N+1), never an exact role-code allowlist — role
 *  codes are hyphenated position titles (AS-SE, SPV-HRD) that the old list
 *  missed, so approvers got "Detail tidak ditemukan" on their own queue. */
describe('MobileDetailService (IGDERP-373)', () => {
  let service: MobileDetailService;
  let prisma: any;
  const emp = {
    fullName: 'Budi Santoso',
    nip: 'EMP001',
    position: { name: 'Staf Operasional' },
    division: { name: 'Operasional' },
  };

  const leaveFixture = (over: Record<string, any> = {}) => ({
    id: 'l-1',
    startDate: '2026-12-14',
    endDate: '2026-12-15',
    totalDays: 2,
    reason: 'Keluarga',
    status: 'pending',
    requestedBy: 'u-1',
    employeeId: 'e-1',
    attachmentUrl: null,
    createdAt: '2026-12-07T09:40:00Z',
    employee: emp,
    leaveType: { name: 'Cuti Tahunan' },
    ...over,
  });

  /** position chain: employee e-1 (SE) reports to position 'pos-as-se'. */
  const n1Chain = () => {
    prisma.employee.findUnique.mockImplementation(({ where }: any) => {
      if (where.id === 'e-1') {
        return Promise.resolve({ branchId: 'b-1', position: { parentPositionId: 'pos-as-se' } });
      }
      if (where.userId) {
        return Promise.resolve({ positionId: 'pos-as-se', branchId: 'b-1', isActive: true });
      }
      return Promise.resolve(null);
    });
  };

  beforeEach(async () => {
    prisma = {
      leaveRequest: { findUnique: jest.fn() },
      overtimeRequest: { findUnique: jest.fn() },
      shiftSwapRequest: { findUnique: jest.fn() },
      liburRequest: { findUnique: jest.fn() },
      attendanceCorrection: { findUnique: jest.fn() },
      attendance: { findUnique: jest.fn() },
      purchaseOrder: { findUnique: jest.fn() },
      goodsReceipt: { findUnique: jest.fn() },
      employee: { findUnique: jest.fn().mockResolvedValue(null) },
      userBranch: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [MobileDetailService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<MobileDetailService>(MobileDetailService);
  });

  it('cuti detail: header, rows, timeline, owner can cancel', async () => {
    prisma.leaveRequest.findUnique.mockResolvedValue(leaveFixture());
    const d: any = await service.detail('cuti', 'l-1', 'u-1', ['STAFF']);
    expect(d.title).toBe('Cuti Tahunan');
    expect(d.rows.map((r: any) => r.label)).toEqual(
      expect.arrayContaining(['Aktivitas', 'Tanggal', 'Durasi', 'Keterangan']),
    );
    expect(d.timeline[0]).toMatchObject({ state: 'done', title: 'Pengajuan Dibuat' });
    expect(d.timeline[1]).toMatchObject({ state: 'wait' });
    expect(d.actions).toMatchObject({ canApprove: false, canCancel: true });
  });

  it('direct N+1 with a hyphenated title (AS-SE) sees the pending cuti and may decide', async () => {
    n1Chain();
    prisma.leaveRequest.findUnique.mockResolvedValue(
      leaveFixture({
        startDate: new Date('2026-12-14T00:00:00Z'),
        endDate: new Date('2026-12-15T00:00:00Z'),
      }),
    );
    const d: any = await service.detail('cuti', 'l-1', 'u-asse', ['AS-SE']);
    expect(d.actions).toMatchObject({ canApprove: true, canReject: true, canCancel: false });
    expect(d.rows.find((r: any) => r.label === 'Tanggal').value).toBe('14 Des 2026 – 15 Des 2026');
  });

  it('a non-manager title wins visibility only through the N+1 chain', async () => {
    // 'KEPALA-UNIT' matches no line-role list — the employee chain is the
    // only reason this caller may read the request.
    n1Chain();
    prisma.leaveRequest.findUnique.mockResolvedValue(leaveFixture());
    const d: any = await service.detail('cuti', 'l-1', 'u-kepala', ['KEPALA-UNIT']);
    expect(d.actions.canApprove).toBe(true);

    // Same title, but the caller holds a non-parent position → 403.
    prisma.employee.findUnique.mockImplementation(({ where }: any) =>
      where.id === 'e-1'
        ? Promise.resolve({ branchId: 'b-1', position: { parentPositionId: 'pos-as-se' } })
        : Promise.resolve({ positionId: 'pos-other', branchId: 'b-1', isActive: true }),
    );
    await expect(service.detail('cuti', 'l-1', 'u-kepala', ['KEPALA-UNIT'])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('HR finalizer (SPV-HRD) sees a manager_approved cuti and may finalize it', async () => {
    prisma.employee.findUnique.mockResolvedValue(null); // not the requester's atasan
    prisma.leaveRequest.findUnique.mockResolvedValue(
      leaveFixture({ status: 'manager_approved', managerApprovedAt: '2026-12-08T02:00:00Z' }),
    );
    const d: any = await service.detail('cuti', 'l-1', 'u-hrd', ['SPV-HRD']);
    expect(d.status).toBe('manager_approved');
    expect(d.timeline[1]).toMatchObject({ state: 'done', title: 'Disetujui Atasan' });
    expect(d.actions).toMatchObject({ canApprove: true, canReject: true });

    // …but not step 1: a pending request belongs to the N+1.
    prisma.leaveRequest.findUnique.mockResolvedValue(leaveFixture({ status: 'pending' }));
    const p: any = await service.detail('cuti', 'l-1', 'u-hrd', ['SPV-HRD']);
    expect(p.actions.canApprove).toBe(false);
  });

  it('presensi correction detail shows corrected times', async () => {
    prisma.attendanceCorrection.findUnique.mockResolvedValue({
      id: 'c-1',
      date: '2026-12-05',
      correctClockIn: '2026-12-05T08:00:00Z',
      correctClockOut: null,
      reason: 'Lupa',
      status: 'approved',
      requestedBy: 'u-1',
      decidedAt: '2026-12-06T10:00:00Z',
      createdAt: '2026-12-05T20:00:00Z',
      employee: emp,
    });
    const d: any = await service.detail('presensi', 'c-1', 'mgr-1', ['SPV']);
    expect(d.title).toBe('Koreksi Presensi');
    // 08:00 UTC is 15:00 WIB (Asia/Jakarta).
    expect(d.rows.find((r: any) => r.label === 'Koreksi Clock In').value).toBe('15:00');
    expect(d.timeline[1]).toMatchObject({ state: 'done', title: 'Disetujui Atasan' });
  });

  it('attendance detail formats clock times in WIB and date in WIB', async () => {
    prisma.attendance.findUnique.mockResolvedValue({
      id: 'a-1',
      employeeId: 'e-1',
      date: '2026-12-05',
      clockIn: '2026-12-05T00:30:00Z', // 07:30 WIB
      clockOut: '2026-12-05T08:00:00Z', // 15:00 WIB
      approvalStatus: 'none',
      clockInLocation: null,
      clockOutLocation: null,
      employee: { ...emp, userId: 'u-1' },
      createdAt: '2026-12-05T00:30:00Z',
    });
    const d: any = await service.detail('attendance', 'a-1', 'mgr-1', ['SPV']);
    expect(d.sub).toBe('5 Des 2026 · 07:30–15:00');
    expect(d.rows.find((r: any) => r.label === 'Clock In').value).toBe('07:30');
    expect(d.rows.find((r: any) => r.label === 'Clock Out').value).toBe('15:00');
  });

  it('po detail needs PO approver role; gr detail exposes cancel for owner', async () => {
    prisma.purchaseOrder.findUnique.mockResolvedValue({
      id: 'p-1',
      poNumber: 'PO-1',
      status: 'pending',
      totalAmount: 80000,
      supplier: { name: 'CV HP' },
      items: [{ quantity: 2, unitPrice: 40000, product: { name: 'Case' } }],
      createdAt: '2026-12-01T00:00:00Z',
    });
    const view: any = await service.detail('po', 'p-1', 'mgr-1', ['SPV']);
    expect(view.actions.canApprove).toBe(false);
    const denied: any = await service.detail('po', 'p-1', 'u-x', ['STAFF']).catch((e: any) => e);
    expect(denied).toBeInstanceOf(ForbiddenException);
    const ok: any = await service.detail('po', 'p-1', 'mgr-1', ['CFO']);
    expect(ok.actions.canApprove).toBe(true);
    prisma.goodsReceipt.findUnique.mockResolvedValue({
      id: 'g-1',
      grNumber: 'GR-1',
      status: 'received',
      receiptDate: '2026-12-02',
      items: [],
      purchaseOrder: { poNumber: 'PO-1' },
      createdBy: 'u-1',
      createdAt: '2026-12-02T00:00:00Z',
    });
    const g: any = await service.detail('gr', 'g-1', 'u-1', ['STAFF']);
    expect(g.actions.canCancel).toBe(true);
  });

  it('unknown kind 404s, missing record 404s, outsider 403s', async () => {
    await expect(service.detail('nope', 'x', 'u-1', [])).rejects.toBeInstanceOf(NotFoundException);
    prisma.leaveRequest.findUnique.mockResolvedValue(null);
    await expect(service.detail('cuti', 'x', 'u-1', [])).rejects.toBeInstanceOf(NotFoundException);
    prisma.leaveRequest.findUnique.mockResolvedValue(
      leaveFixture({ id: 'x', requestedBy: 'u-9', leaveType: null }),
    );
    await expect(service.detail('cuti', 'x', 'u-1', ['STAFF'])).rejects.toBeInstanceOf(ForbiddenException);
  });
});
