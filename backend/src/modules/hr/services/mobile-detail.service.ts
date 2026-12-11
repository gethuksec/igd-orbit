import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';

export type MobileRequestKind =
  | 'cuti'
  | 'lembur'
  | 'shift'
  | 'libur'
  | 'presensi'
  | 'attendance'
  | 'po'
  | 'gr';

export const MOBILE_REQUEST_KINDS: MobileRequestKind[] = [
  'cuti',
  'lembur',
  'shift',
  'libur',
  'presensi',
  'attendance',
  'po',
  'gr',
];

// Role codes are position-title codes carried via UserBranch (JWT roles).
// Exact matches alone missed every hyphenated title (AS-SE, SPV-HRD, SPV-MKT
// …), which locked the N+1 approver and the HR finalizer out of the detail of
// their own queue items (IGDERP-391) — so SPV*/AS-* match by prefix.
const ADMIN_ROLES = ['SUPERADMIN', 'OWNER'];
const HR_FINAL_ROLES = ['CHR', 'SPV-HRD', 'HR'];
const LINE_ROLES = ['MU', 'MM', 'MO', 'MS', 'MGR', 'HS', 'CFO', 'CSO', 'CHR'];
const LINE_ROLE_PREFIXES = ['SPV', 'AS-'];
const PO_APPROVER_ROLES = ['CSO', 'CFO', 'OWNER', 'SUPERADMIN'];

export interface MobileDetailAccess {
  owner: boolean;
  admin: boolean;
  line: boolean;
  hrFinal: boolean;
  n1: boolean;
}

export interface MobileDetailRow {
  label: string;
  value: string;
}
export interface MobileTimelineStep {
  state: 'done' | 'wait' | 'bad';
  title: string;
  actor?: string;
  at?: string;
}

/**
 * IGDERP-373: one normalized detail payload for every mobile request type.
 * Powers Detail Pengajuan (owner view) and Detail Approval (manager view).
 * The mutations stay on the existing endpoints — this is read-only, and the
 * action flags only hide/show buttons (each endpoint still enforces).
 */
@Injectable()
export class MobileDetailService {
  constructor(private readonly prisma: PrismaService) {}

  private poApprover(roles: string[] = []) {
    return roles.some((r) => PO_APPROVER_ROLES.includes(String(r).toUpperCase()));
  }
  private empName(e: any) {
    return e?.fullName || e?.name || e?.employeeCode || 'Karyawan';
  }
  private empRole(e: any) {
    const parts = [e?.division?.name, e?.position?.name].filter(Boolean);
    return parts.join(' • ') || undefined;
  }
  private iso(v: any) {
    if (!v) return undefined;
    try {
      return new Date(v).toISOString();
    } catch {
      return String(v);
    }
  }
  private shortRef(id: string) {
    return `#${String(id).slice(0, 8).toUpperCase()}`;
  }
  private fdate(v: any) {
    if (!v) return '-';
    try {
      const d = v instanceof Date ? v : new Date(v);
      const s = Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : d.toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
      const [y, m, day] = s.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      });
    } catch {
      return String(v).slice(0, 10);
    }
  }
  private ftime(v: any) {
    if (!v) return '--:--';
    try {
      const s = v instanceof Date ? v.toISOString() : String(v);
      const m = s.match(/(\d{2}):(\d{2})/);
      if (m) return `${m[1]}:${m[2]}`;
      return new Date(v).toISOString().slice(11, 16);
    } catch {
      return '--:--';
    }
  }

  async detail(kind: string, id: string, callerId: string, callerRoles: string[] = []) {
    if (!MOBILE_REQUEST_KINDS.includes(kind as MobileRequestKind)) {
      throw new NotFoundException('Jenis pengajuan tidak dikenal');
    }
    switch (kind) {
      case 'cuti':
        return this.cuti(id, callerId, callerRoles);
      case 'lembur':
        return this.lembur(id, callerId, callerRoles);
      case 'shift':
        return this.shift(id, callerId, callerRoles);
      case 'libur':
        return this.libur(id, callerId, callerRoles);
      case 'presensi':
        return this.presensi(id, callerId, callerRoles);
      case 'attendance':
        return this.attendance(id, callerId, callerRoles);
      case 'po':
        return this.po(id, callerId, callerRoles);
      default:
        return this.gr(id, callerId, callerRoles);
    }
  }

  /**
   * Direct-atasan (N+1) check mirroring n1-approver.assertN1Approver: the
   * caller must hold the requester's parent position, in the same branch
   * scope (null branch on either side = company-wide title).
   */
  private async isN1(requesterEmployeeId: string | undefined, callerId: string): Promise<boolean> {
    if (!requesterEmployeeId) return false;
    const requester = await (this.prisma as any).employee.findUnique({
      where: { id: requesterEmployeeId },
      select: { branchId: true, position: { select: { parentPositionId: true } } },
    });
    const parentId = requester?.position?.parentPositionId ?? null;
    if (!parentId) return false;
    const caller = await (this.prisma as any).employee.findUnique({
      where: { userId: callerId },
      select: { positionId: true, branchId: true, isActive: true },
    });
    if (!caller || caller.isActive === false || caller.positionId !== parentId) return false;
    const reqBranch = requester.branchId ?? null;
    const callerBranch = caller.branchId ?? null;
    if (reqBranch === null || callerBranch === null || callerBranch === reqBranch) return true;
    const rows: Array<{ branchId: string }> =
      (await (this.prisma as any).userBranch.findMany({
        where: { userId: callerId },
        select: { branchId: true },
      })) ?? [];
    return rows.some((r) => r.branchId === reqBranch);
  }

  /**
   * Visibility for one request. Allowed: the requester, an admin, a
   * line-manager title (exact, or SPV-…/AS-… prefix), the HR finalizer, or
   * requester's direct N+1. Anything else 403s (IGDERP-391).
   */
  private async access(args: {
    requesterUserId?: string | null;
    requesterEmployeeId?: string | null;
    callerId: string;
    callerRoles?: string[];
  }): Promise<MobileDetailAccess> {
    const roles = (args.callerRoles ?? []).map((r) => String(r).toUpperCase());
    const admin = roles.some((r) => ADMIN_ROLES.includes(r));
    const hrFinal = roles.some((r) => HR_FINAL_ROLES.includes(r));
    const line = roles.some(
      (r) => LINE_ROLES.includes(r) || LINE_ROLE_PREFIXES.some((p) => r.startsWith(p)),
    );
    const owner = !!args.requesterUserId && args.requesterUserId === args.callerId;
    const n1 =
      !owner && !admin ? await this.isN1(args.requesterEmployeeId ?? undefined, args.callerId) : false;
    if (!owner && !admin && !line && !hrFinal && !n1) {
      throw new ForbiddenException('Tidak berhak melihat detail ini');
    }
    return { owner, admin, line, hrFinal, n1 };
  }

  private wrap(args: {
    kind: MobileRequestKind;
    id: string;
    ref: string;
    title: string;
    sub?: string;
    status: string;
    requestedBy: { name: string; role?: string };
    requestedAt?: string;
    rows: MobileDetailRow[];
    attachment?: { name: string; mime?: string; size?: string; url: string };
    timeline: MobileTimelineStep[];
    ownerUserId?: string;
    callerId: string;
    cancellable: string[];
    canApprove?: boolean;
  }) {
    const st = String(args.status || 'pending').toLowerCase();
    const isPending = ['pending', 'manager_approved', 'received', 'inspected', 'submitted'].some((k) =>
      st.includes(k),
    );
    const decided = ['approve', 'disetujui', 'reject', 'ditolak', 'cancel', 'batal'].some((k) =>
      st.includes(k),
    );
    const canDecide =
      !!args.canApprove && isPending && (!args.ownerUserId || args.ownerUserId !== args.callerId);
    return {
      kind: args.kind,
      id: args.id,
      ref: args.ref,
      title: args.title,
      sub: args.sub,
      status: args.status,
      statusKey: decided ? st : isPending ? 'pending' : st,
      requestedBy: args.requestedBy,
      requestedAt: args.requestedAt,
      rows: args.rows,
      attachment: args.attachment,
      timeline: args.timeline,
      actions: {
        canApprove: canDecide,
        canReject: canDecide,
        canCancel:
          !!args.ownerUserId && args.ownerUserId === args.callerId && args.cancellable.some((k) => st.includes(k)),
      },
    };
  }

  private async cuti(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).leaveRequest.findUnique({
      where: { id },
      include: { employee: { include: { position: true, division: true } }, leaveType: true },
    });
    if (!r) throw new NotFoundException('Pengajuan cuti tidak ditemukan');
    const access = await this.access({
      requesterUserId: r.requestedBy,
      requesterEmployeeId: r.employeeId,
      callerId,
      callerRoles: roles,
    });
    const emp = r.employee ?? {};
    const type = r.leaveType?.name || 'Cuti';
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'Pengajuan Dibuat', actor: this.empName(emp), at: this.iso(r.createdAt) },
    ];
    const st = String(r.status || '');
    if (r.managerApprovedAt || ['manager_approved', 'approved', 'disetujui'].some((k) => st.toLowerCase().includes(k)) || r.hrApprovedAt) {
      timeline.push({ state: 'done', title: 'Disetujui Atasan', at: this.iso(r.managerApprovedAt) });
    } else if (!st.toLowerCase().includes('reject') && !st.toLowerCase().includes('cancel') && !st.toLowerCase().includes('tolak') && !st.toLowerCase().includes('batal')) {
      timeline.push({ state: 'wait', title: 'Menunggu Persetujuan Atasan' });
    }
    if (r.hrApprovedAt || ['approved', 'disetujui'].some((k) => st.toLowerCase().includes(k))) {
      timeline.push({ state: 'done', title: 'Disetujui HR', at: this.iso(r.hrApprovedAt ?? r.approvedAt) });
    }
    if (st.toLowerCase().includes('reject') || st.toLowerCase().includes('tolak')) {
      timeline.push({ state: 'bad', title: 'Ditolak', actor: r.rejectionReason ?? undefined, at: this.iso(r.rejectedAt) });
    }
    if (st.toLowerCase().includes('cancel') || st.toLowerCase().includes('batal')) {
      timeline.push({ state: 'bad', title: 'Dibatalkan', at: this.iso(r.cancelledAt) });
    }
    const step2 = st.toLowerCase().includes('manager_approved');
    const canApprove = step2 ? access.hrFinal || access.admin : access.n1 || access.admin;
    return this.wrap({
      kind: 'cuti', id, ref: this.shortRef(id), title: type,
      sub: `${this.fdate(r.startDate)} – ${this.fdate(r.endDate)}`,
      status: r.status ?? 'pending',
      requestedBy: { name: this.empName(emp), role: this.empRole(emp) },
      requestedAt: this.iso(r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Cuti' },
        { label: 'Jenis', value: type },
        { label: 'Tanggal', value: `${this.fdate(r.startDate)} – ${this.fdate(r.endDate)}` },
        { label: 'Durasi', value: `${r.totalDays ?? '-'} hari` },
        ...(r.reason ? [{ label: 'Keterangan', value: String(r.reason) }] : []),
      ],
      attachment: r.attachmentUrl
        ? { name: String(r.attachmentUrl).split('/').pop() || 'Lampiran', url: String(r.attachmentUrl) }
        : undefined,
      timeline, ownerUserId: r.requestedBy, callerId,
      cancellable: ['pending'], canApprove,
    });
  }

  private async lembur(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).overtimeRequest.findUnique({
      where: { id },
      include: { employee: { include: { position: true, division: true } } },
    });
    if (!r) throw new NotFoundException('Pengajuan lembur tidak ditemukan');
    const access = await this.access({
      requesterUserId: r.requestedBy,
      requesterEmployeeId: r.employeeId,
      callerId,
      callerRoles: roles,
    });
    const emp = r.employee ?? {};
    const st = String(r.status || '');
    const low = st.toLowerCase();
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'Pengajuan Dibuat', actor: this.empName(emp), at: this.iso(r.createdAt) },
    ];
    if (r.managerApprovedAt || low.includes('manager_approved') || low.includes('approved') || r.hrApprovedAt) {
      timeline.push({ state: 'done', title: 'Disetujui Atasan', at: this.iso(r.managerApprovedAt) });
    } else if (!low.includes('reject') && !low.includes('tolak')) {
      timeline.push({ state: 'wait', title: 'Menunggu Persetujuan Atasan' });
    }
    if (r.hrApprovedAt || low.includes('approved') || low.includes('disetujui')) {
      timeline.push({ state: 'done', title: 'Disetujui HR', at: this.iso(r.hrApprovedAt ?? r.approvedAt) });
    }
    if (low.includes('reject') || low.includes('tolak')) {
      timeline.push({ state: 'bad', title: 'Ditolak', actor: r.rejectionReason ?? undefined, at: this.iso(r.rejectedAt) });
    }
    const step2 = low.includes('manager_approved');
    const canApprove = step2 ? access.hrFinal || access.admin : access.n1 || access.admin;
    return this.wrap({
      kind: 'lembur', id, ref: this.shortRef(id), title: 'Lembur',
      sub: `${this.fdate(r.date)} · ${r.hours ?? '-'} jam`,
      status: r.status ?? 'pending',
      requestedBy: { name: this.empName(emp), role: this.empRole(emp) },
      requestedAt: this.iso(r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Lembur' },
        { label: 'Tanggal', value: this.fdate(r.date) },
        { label: 'Durasi', value: `${r.hours ?? '-'} jam` },
        ...(r.estimatedAmount ? [{ label: 'Estimasi', value: `Rp ${Number(r.estimatedAmount).toLocaleString('id-ID')}` }] : []),
        ...(r.reason ? [{ label: 'Keterangan', value: String(r.reason) }] : []),
      ],
      timeline, ownerUserId: r.requestedBy, callerId, canApprove,
      cancellable: [],
    });
  }

  private async shift(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).shiftSwapRequest.findUnique({
      where: { id },
      include: {
        employee: { include: { position: true, division: true } },
        targetEmployee: true,
        fromShift: true,
        toShift: true,
      },
    });
    if (!r) throw new NotFoundException('Pengajuan tukar shift tidak ditemukan');
    const access = await this.access({
      requesterUserId: r.requestedBy,
      requesterEmployeeId: r.employeeId,
      callerId,
      callerRoles: roles,
    });
    const emp = r.employee ?? {};
    const st = String(r.status || '');
    const low = st.toLowerCase();
    const fmtShift = (s: any) => (s ? `${s.name ?? s.code ?? ''} (${s.clockIn ?? ''}–${s.clockOut ?? ''})`.trim() : '-');
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'Pengajuan Dibuat', actor: this.empName(emp), at: this.iso(r.createdAt) },
    ];
    if (r.managerApprovedAt || low.includes('manager_approved') || low.includes('approved') || r.hrApprovedAt) {
      timeline.push({ state: 'done', title: 'Disetujui Atasan', at: this.iso(r.managerApprovedAt) });
    } else if (!low.includes('reject') && !low.includes('tolak') && !low.includes('cancel') && !low.includes('batal')) {
      timeline.push({ state: 'wait', title: 'Menunggu Persetujuan Atasan' });
    }
    if (r.hrApprovedAt || low.includes('approved') || low.includes('disetujui')) {
      timeline.push({ state: 'done', title: 'Disetujui HR', at: this.iso(r.hrApprovedAt ?? r.approvedAt) });
    }
    if (low.includes('reject') || low.includes('tolak')) {
      timeline.push({ state: 'bad', title: 'Ditolak', actor: r.rejectionReason ?? undefined, at: this.iso(r.rejectedAt) });
    }
    if (low.includes('cancel') || low.includes('batal')) {
      timeline.push({ state: 'bad', title: 'Dibatalkan', at: this.iso(r.cancelledAt) });
    }
    const step2 = low.includes('manager_approved');
    const canApprove = step2 ? access.hrFinal || access.admin : access.n1 || access.admin;
    return this.wrap({
      kind: 'shift', id, ref: this.shortRef(id), title: 'Tukar Shift',
      sub: `${this.fdate(r.date)} · dengan ${this.empName(r.targetEmployee)}`,
      status: r.status ?? 'pending',
      requestedBy: { name: this.empName(emp), role: this.empRole(emp) },
      requestedAt: this.iso(r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Tukar Shift' },
        { label: 'Tanggal Shift', value: this.fdate(r.date) },
        { label: 'Shift Awal', value: fmtShift(r.fromShift) },
        { label: 'Shift Tujuan', value: fmtShift(r.toShift) },
        { label: 'Rekan Pengganti', value: this.empName(r.targetEmployee) },
        ...(r.reason ? [{ label: 'Keterangan', value: String(r.reason) }] : []),
      ],
      timeline, ownerUserId: r.requestedBy, callerId,
      cancellable: ['pending'], canApprove,
    });
  }

  private async libur(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).liburRequest.findUnique({
      where: { id },
      include: { employee: { include: { position: true, division: true } } },
    });
    if (!r) throw new NotFoundException('Pengajuan libur tidak ditemukan');
    const access = await this.access({
      requesterUserId: r.requestedBy,
      requesterEmployeeId: r.employeeId,
      callerId,
      callerRoles: roles,
    });
    const emp = r.employee ?? {};
    const st = String(r.status || '');
    const low = st.toLowerCase();
    const atasan = String(r.atasanStatus || 'pending').toLowerCase();
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'Pengajuan Dibuat', actor: this.empName(emp), at: this.iso(r.createdAt) },
    ];
    if (atasan === 'approved' || low.includes('approv') || low.includes('disetujui')) {
      timeline.push({ state: 'done', title: 'Disetujui Atasan', at: this.iso(r.atasanDecidedAt) });
    } else if (atasan === 'rejected' || low.includes('reject') || low.includes('tolak')) {
      timeline.push({ state: 'bad', title: 'Ditolak Atasan', actor: r.atasanRejectReason ?? r.rejectReason ?? undefined, at: this.iso(r.atasanDecidedAt ?? r.decidedAt) });
    } else {
      timeline.push({ state: 'wait', title: 'Menunggu Persetujuan Atasan' });
    }
    const canApprove =
      atasan === 'approved' || low.includes('approv') || low.includes('disetujui')
        ? access.hrFinal || access.admin
        : access.n1 || access.admin;
    return this.wrap({
      kind: 'libur', id, ref: this.shortRef(id), title: 'Libur',
      sub: `${this.fdate(r.date)} · ${r.targetPeriod ?? ''}`.trim(),
      status: r.status ?? 'pending',
      requestedBy: { name: this.empName(emp), role: this.empRole(emp) },
      requestedAt: this.iso(r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Libur' },
        { label: 'Tanggal Libur', value: this.fdate(r.date) },
        ...(r.targetPeriod ? [{ label: 'Periode', value: String(r.targetPeriod) }] : []),
        { label: 'Jenis', value: r.kind === 'advance' ? 'Libur dimuka' : 'Libur berjalan' },
      ],
      timeline, ownerUserId: r.requestedBy, callerId, canApprove,
      cancellable: ['pending'],
    });
  }

  private async presensi(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).attendanceCorrection.findUnique({
      where: { id },
      include: { employee: { include: { position: true, division: true } }, attendance: true },
    });
    if (!r) throw new NotFoundException('Koreksi presensi tidak ditemukan');
    const access = await this.access({
      requesterUserId: r.requestedBy,
      requesterEmployeeId: r.employeeId,
      callerId,
      callerRoles: roles,
    });
    const emp = r.employee ?? {};
    const st = String(r.status || '');
    const low = st.toLowerCase();
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'Pengajuan Dibuat', actor: this.empName(emp), at: this.iso(r.createdAt) },
    ];
    if (low.includes('approv') || low.includes('disetujui')) {
      timeline.push({ state: 'done', title: 'Disetujui Atasan', at: this.iso(r.decidedAt) });
    } else if (low.includes('reject') || low.includes('tolak')) {
      timeline.push({ state: 'bad', title: 'Ditolak', actor: r.rejectReason ?? undefined, at: this.iso(r.decidedAt) });
    } else {
      timeline.push({ state: 'wait', title: 'Menunggu Persetujuan Atasan' });
    }
    const canApprove = access.line || access.admin;
    return this.wrap({
      kind: 'presensi', id, ref: this.shortRef(id), title: 'Koreksi Presensi',
      sub: this.fdate(r.date),
      status: r.status ?? 'pending',
      requestedBy: { name: this.empName(emp), role: this.empRole(emp) },
      requestedAt: this.iso(r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Presensi' },
        { label: 'Tanggal Presensi', value: this.fdate(r.date) },
        ...(r.correctClockIn ? [{ label: 'Koreksi Clock In', value: this.ftime(r.correctClockIn) }] : []),
        ...(r.correctClockOut ? [{ label: 'Koreksi Clock Out', value: this.ftime(r.correctClockOut) }] : []),
        ...(r.reason ? [{ label: 'Keterangan', value: String(r.reason) }] : []),
      ],
      attachment: r.photoUrl ? { name: 'Foto pendukung', url: String(r.photoUrl) } : undefined,
      timeline, ownerUserId: r.requestedBy, callerId, canApprove,
      cancellable: [],
    });
  }

  private async attendance(id: string, callerId: string, roles: string[]) {
    const r = await this.prisma.attendance.findUnique({
      where: { id },
      include: { employee: { include: { position: true, division: true } } } as any,
    } as any) as any;
    if (!r) throw new NotFoundException('Data presensi tidak ditemukan');
    const access = await this.access({
      requesterUserId: r.employee?.userId,
      requesterEmployeeId: r.employeeId,
      callerId,
      callerRoles: roles,
    });
    const emp = r.employee ?? {};
    const ap = String(r.approvalStatus || 'none').toLowerCase();
    const timeline: MobileTimelineStep[] = [];
    if (r.clockIn) timeline.push({ state: 'done', title: 'Clock In', at: this.iso(r.clockIn) });
    if (r.clockOut) timeline.push({ state: 'done', title: 'Clock Out', at: this.iso(r.clockOut) });
    if (ap === 'pending') timeline.push({ state: 'wait', title: 'Menunggu Persetujuan (Luar Lokasi)' });
    else if (ap === 'approved') timeline.push({ state: 'done', title: 'Disetujui', at: this.iso(r.approvedAt) });
    else if (ap === 'rejected') timeline.push({ state: 'bad', title: 'Ditolak', at: this.iso(r.approvedAt) });
    const canApprove = access.line || access.admin;
    return this.wrap({
      kind: 'attendance', id, ref: this.shortRef(id), title: 'Presensi',
      sub: `${this.fdate(r.date)} · ${this.ftime(r.clockIn)}–${this.ftime(r.clockOut)}`,
      status: ap === 'none' ? 'present' : r.approvalStatus,
      requestedBy: { name: this.empName(emp), role: this.empRole(emp) },
      requestedAt: this.iso(r.clockIn ?? r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Presensi' },
        { label: 'Tanggal', value: this.fdate(r.date) },
        { label: 'Clock In', value: `${this.ftime(r.clockIn)}${r.clockInLocation ? ` · ${r.clockInLocation}` : ''}` },
        { label: 'Clock Out', value: `${this.ftime(r.clockOut)}${r.clockOutLocation ? ` · ${r.clockOutLocation}` : ''}` },
        ...(r.isLate ? [{ label: 'Keterlambatan', value: `${r.lateMinutes ?? 0} mnt` }] : []),
        ...(r.receiptNotes ? [{ label: 'Keterangan', value: String(r.receiptNotes) }] : []),
      ],
      attachment: r.clockInPhotoUrl ? { name: 'Foto selfie', url: String(r.clockInPhotoUrl) } : undefined,
      timeline, ownerUserId: r.employee?.userId, callerId, canApprove,
      cancellable: [],
    });
  }

  private async po(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).purchaseOrder.findUnique({
      where: { id },
      include: { supplier: true, items: { include: { product: true } } },
    });
    if (!r) throw new NotFoundException('Purchase order tidak ditemukan');
    const access = await this.access({
      requesterUserId: (r as any).createdBy ?? (r as any).requestedBy,
      callerId,
      callerRoles: roles,
    });
    const canApprove = this.poApprover(roles) || access.admin;
    const st = String(r.status || 'pending');
    const low = st.toLowerCase();
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'PO Dibuat', at: this.iso(r.createdAt) },
    ];
    if (low.includes('approv')) timeline.push({ state: 'done', title: 'Disetujui', at: this.iso(r.updatedAt) });
    else if (low.includes('reject') || low.includes('tolak')) timeline.push({ state: 'bad', title: 'Ditolak', at: this.iso(r.updatedAt) });
    else timeline.push({ state: 'wait', title: 'Menunggu Persetujuan' });
    const items = (r.items ?? []) as any[];
    return this.wrap({
      kind: 'po', id, ref: r.poNumber || this.shortRef(id), title: 'Purchase Order',
      sub: `${r.supplier?.name ?? ''} · Rp ${Number(r.totalAmount ?? 0).toLocaleString('id-ID')}`.trim(),
      status: st,
      requestedBy: { name: r.supplier?.name || 'Supplier' },
      requestedAt: this.iso(r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Purchase Order' },
        { label: 'Nomor PO', value: r.poNumber || '-' },
        { label: 'Supplier', value: r.supplier?.name || '-' },
        { label: 'Jumlah Item', value: String(items.length) },
        { label: 'Estimasi Total', value: `Rp ${Number(r.totalAmount ?? 0).toLocaleString('id-ID')}` },
        ...items.slice(0, 5).map((it: any) => ({
          label: it.product?.name || 'Item',
          value: `${it.quantity ?? '-'} × Rp ${Number(it.unitPrice ?? 0).toLocaleString('id-ID')}`,
        })),
      ],
      timeline, callerId, canApprove,
      cancellable: [],
    });
  }

  private async gr(id: string, callerId: string, roles: string[]) {
    const r = await (this.prisma as any).goodsReceipt.findUnique({
      where: { id },
      include: { purchaseOrder: true, items: true },
    });
    if (!r) throw new NotFoundException('Good receipt tidak ditemukan');
    const access = await this.access({
      requesterUserId: (r as any).createdBy,
      callerId,
      callerRoles: roles,
    });
    const st = String(r.status || 'received');
    const low = st.toLowerCase();
    const timeline: MobileTimelineStep[] = [
      { state: 'done', title: 'Barang Diterima', at: this.iso(r.receiptDate ?? r.createdAt) },
    ];
    if (low.includes('inspect')) timeline.push({ state: 'done', title: 'Diperiksa', at: this.iso(r.updatedAt) });
    if (low.includes('approv')) timeline.push({ state: 'done', title: 'Disetujui', at: this.iso(r.updatedAt) });
    else if (low.includes('reject') || low.includes('tolak')) timeline.push({ state: 'bad', title: 'Ditolak', at: this.iso(r.updatedAt) });
    else timeline.push({ state: 'wait', title: 'Menunggu Persetujuan' });
    const canApprove = access.line || access.admin;
    const items = (r.items ?? []) as any[];
    return this.wrap({
      kind: 'gr', id, ref: r.grNumber || this.shortRef(id), title: 'Good Receipt',
      sub: `${r.purchaseOrder?.poNumber ? `PO ${r.purchaseOrder.poNumber} · ` : ''}${r.receiptDate ? this.fdate(r.receiptDate) : ''}`.trim(),
      status: st,
      requestedBy: { name: r.purchaseOrder?.poNumber ? `PO ${r.purchaseOrder.poNumber}` : 'Penerimaan' },
      requestedAt: this.iso(r.receiptDate ?? r.createdAt),
      rows: [
        { label: 'Aktivitas', value: 'Good Receipt' },
        { label: 'Nomor GR', value: r.grNumber || '-' },
        ...(r.purchaseOrder?.poNumber ? [{ label: 'Referensi', value: `PO ${r.purchaseOrder.poNumber}` }] : []),
        { label: 'Tanggal Terima', value: this.fdate(r.receiptDate) },
        { label: 'Jumlah Item', value: String(items.length) },
      ],
      timeline, ownerUserId: (r as any).createdBy, callerId, canApprove,
      cancellable: ['received', 'inspected'],
    });
  }
}
