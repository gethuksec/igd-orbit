import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { MobileDetailService } from './mobile-detail.service';

/** IGDERP-373: unified mobile detail payload per kind + access gate. */
describe('MobileDetailService (IGDERP-373)', () => {
  let service: MobileDetailService;
  let prisma: any;
  const emp = {
    fullName: 'Budi Santoso',
    employeeCode: 'EMP001',
    position: { name: 'Staf Operasional' },
    division: { name: 'Operasional' },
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
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [MobileDetailService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<MobileDetailService>(MobileDetailService);
  });

  it('cuti detail: header, rows, timeline, owner can cancel', async () => {
    prisma.leaveRequest.findUnique.mockResolvedValue({
      id: 'l-1',
      startDate: '2026-12-14',
      endDate: '2026-12-15',
      totalDays: 2,
      reason: 'Keluarga',
      status: 'pending',
      requestedBy: 'u-1',
      attachmentUrl: null,
      createdAt: '2026-12-07T09:40:00Z',
      employee: emp,
      leaveType: { name: 'Cuti Tahunan' },
    });
    const d: any = await service.detail('cuti', 'l-1', 'u-1', ['STAFF']);
    expect(d.title).toBe('Cuti Tahunan');
    expect(d.rows.map((r: any) => r.label)).toEqual(
      expect.arrayContaining(['Aktivitas', 'Tanggal', 'Durasi', 'Keterangan']),
    );
    expect(d.timeline[0]).toMatchObject({ state: 'done', title: 'Pengajuan Dibuat' });
    expect(d.timeline[1]).toMatchObject({ state: 'wait' });
    expect(d.actions).toMatchObject({ canApprove: false, canCancel: true });
  });

  it('manager sees approve actions on pending cuti', async () => {
    prisma.leaveRequest.findUnique.mockResolvedValue({
      id: 'l-1',
      startDate: new Date('2026-12-14T00:00:00Z'),
      endDate: new Date('2026-12-15T00:00:00Z'),
      totalDays: 2,
      status: 'pending',
      requestedBy: 'u-1',
      createdAt: '2026-12-07T09:40:00Z',
      employee: emp,
      leaveType: { name: 'Cuti Tahunan' },
    });
    const d: any = await service.detail('cuti', 'l-1', 'mgr-1', ['SPV']);
    expect(d.actions).toMatchObject({ canApprove: true, canReject: true, canCancel: false });
    expect(d.rows.find((r: any) => r.label === 'Tanggal').value).toBe('14 Des 2026 – 15 Des 2026');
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
    expect(d.rows.find((r: any) => r.label === 'Koreksi Clock In').value).toBe('08:00');
    expect(d.timeline[1]).toMatchObject({ state: 'done', title: 'Disetujui Atasan' });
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
    prisma.leaveRequest.findUnique.mockResolvedValue({
      id: 'x',
      status: 'pending',
      requestedBy: 'u-9',
      createdAt: '2026-12-07T00:00:00Z',
      employee: emp,
      leaveType: null,
    });
    await expect(service.detail('cuti', 'x', 'u-1', ['STAFF'])).rejects.toBeInstanceOf(ForbiddenException);
  });
});
