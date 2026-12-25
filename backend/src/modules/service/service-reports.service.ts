import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { BranchFilter } from '../../common/branch-access.util';
import {
  SERVICE_REPORT_STATUS_BUCKETS,
  ServiceReportNoteRow,
  ServiceReportNotesQuery,
  ServiceReportNotesResponse,
  ServiceReportPeriod,
  ServiceReportStatusBucket,
  ServiceReportTechnicianRow,
  ServiceReportTechniciansResponse,
} from './dto/service-reports.dto';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu',
  diagnosed: 'Diagnosa',
  'in-progress': 'Sedang Dikerjakan',
  qc: 'Quality Control',
  ready: 'Siap Diambil',
  'ready-cancel': 'Batal Siap Diambil',
  done: 'Selesai',
  cancelled: 'Dibatalkan',
};

const CHANNEL_MEDIA: Record<string, string> = {
  in_app: 'In-App',
  push: 'Push',
  email: 'Email',
  whatsapp: 'WhatsApp',
};

const KOMPLAIN_ACTIVE_STATUSES = ['pending', 'approved'];

@Injectable()
export class ServiceReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private emptyCounts(): Record<ServiceReportStatusBucket, number> {
    return SERVICE_REPORT_STATUS_BUCKETS.reduce(
      (acc, bucket) => {
        acc[bucket] = 0;
        return acc;
      },
      {} as Record<ServiceReportStatusBucket, number>,
    );
  }

  classifyStatusBucket(order: {
    status: string;
    serviceReturns?: Array<{ status?: string | null }> | null;
  }): ServiceReportStatusBucket {
    const returns = Array.isArray(order.serviceReturns) ? order.serviceReturns : [];

    if (returns.some((r) => KOMPLAIN_ACTIVE_STATUSES.includes(r?.status as string))) {
      return ServiceReportStatusBucket.KOMPLAIN;
    }
    if (returns.some((r) => r?.status === 'resolved')) {
      return ServiceReportStatusBucket.KOMPLAIN_DIAMBIL;
    }

    switch (order.status) {
      case 'pending':
      case 'diagnosed':
      case 'in-progress':
      case 'qc':
        return ServiceReportStatusBucket.ON_PROSES;
      case 'ready':
        return ServiceReportStatusBucket.READY;
      case 'ready-cancel':
        return ServiceReportStatusBucket.CANCEL;
      case 'cancelled':
        return ServiceReportStatusBucket.CANCEL_DIAMBIL;
      case 'done':
        return ServiceReportStatusBucket.SELESAI_DIAMBIL;
      default:
        return ServiceReportStatusBucket.ON_PROSES;
    }
  }

  private resolvePeriod(from?: string, to?: string): ServiceReportPeriod & {
    start: Date;
    end: Date;
  } {
    const wibNow = new Date(Date.now() + WIB_OFFSET_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = wibNow.getUTCFullYear();
    const month = pad(wibNow.getUTCMonth() + 1);
    const day = pad(wibNow.getUTCDate());

    const effectiveFrom = from?.trim() || `${year}-${month}-01`;
    const effectiveTo = to?.trim() || `${year}-${month}-${day}`;

    if (!DATE_PATTERN.test(effectiveFrom) || !DATE_PATTERN.test(effectiveTo)) {
      throw new BadRequestException('Format tanggal harus YYYY-MM-DD');
    }

    const start = new Date(`${effectiveFrom}T00:00:00.000+07:00`);
    const end = new Date(`${effectiveTo}T23:59:59.999+07:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Format tanggal harus YYYY-MM-DD');
    }

    return {
      from: effectiveFrom,
      to: effectiveTo,
      start,
      end,
    };
  }

  private buildBranchWhere(branchFilter?: BranchFilter): any {
    if (branchFilter?.branchId) {
      return branchFilter.branchId;
    }
    if (branchFilter?.branchIds?.length) {
      return { in: branchFilter.branchIds };
    }
    return undefined;
  }

  private async attachCreators<T extends { createdBy?: string | null }>(orders: T[]) {
    const ids = [...new Set(orders.map((o) => o.createdBy).filter((v): v is string => !!v))];
    if (ids.length === 0) {
      return orders.map((o) => ({ ...o, creator: null as { id: string; fullName: string | null; email: string | null } | null }));
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return orders.map((o) => ({
      ...o,
      creator: (o.createdBy && byId.get(o.createdBy)) || null,
    }));
  }

  async getTechniciansMonitoring(
    branchFilter?: BranchFilter,
    from?: string,
    to?: string,
  ): Promise<ServiceReportTechniciansResponse> {
    const period = this.resolvePeriod(from, to);
    const where: any = {
      receivedDate: { gte: period.start, lte: period.end },
    };
    const branchWhere = this.buildBranchWhere(branchFilter);
    if (branchWhere !== undefined) {
      where.branchId = branchWhere;
    }

    const orders = await this.prisma.serviceOrder.findMany({
      where,
      select: {
        id: true,
        status: true,
        finalPrice: true,
        totalPrice: true,
        estimatedCost: true,
        assignedTechnicianId: true,
        assignedTechnician: {
          select: { id: true, fullName: true },
        },
        partsUsed: {
          select: { totalCost: true },
        },
        serviceReturns: {
          select: { status: true, refundAmount: true },
        },
      },
    });

    const summaryCounts = this.emptyCounts();
    const rowMap = new Map<
      string,
      ServiceReportTechnicianRow
    >();

    for (const order of orders as any[]) {
      const bucket = this.classifyStatusBucket(order);
      summaryCounts[bucket] += 1;

      const technicianId = order.assignedTechnicianId ?? 'unassigned';
      const technicianName =
        order.assignedTechnician?.fullName ?? 'Belum Ditugaskan';

      let row = rowMap.get(technicianId);
      if (!row) {
        row = {
          technicianId,
          technicianName,
          counts: this.emptyCounts(),
          omset: 0,
          spp: 0,
          laba: 0,
        };
        rowMap.set(technicianId, row);
      }
      row.counts[bucket] += 1;

      if (order.status === 'done') {
        const grossOmset = Number(
          order.finalPrice ?? order.totalPrice ?? order.estimatedCost ?? 0,
        );
        const resolvedRefund = (order.serviceReturns ?? [])
          .filter((ret: any) => ret?.status === 'resolved')
          .reduce(
            (sum: number, ret: any) => sum + Number(ret?.refundAmount ?? 0),
            0,
          );
        const omset = grossOmset - resolvedRefund;
        const spp = (order.partsUsed ?? []).reduce(
          (sum: number, part: any) => sum + Number(part.totalCost ?? 0),
          0,
        );
        const laba = omset - spp;
        row.omset += omset;
        row.spp += spp;
        row.laba += laba;
      }
    }

    const rows = Array.from(rowMap.values())
      .map((row) => ({
        ...row,
        omset: this.roundMoney(row.omset),
        spp: this.roundMoney(row.spp),
        laba: this.roundMoney(row.laba),
      }))
      .sort((a, b) => {
        const aUnassigned = a.technicianName === 'Belum Ditugaskan';
        const bUnassigned = b.technicianName === 'Belum Ditugaskan';
        if (aUnassigned && !bUnassigned) return 1;
        if (!aUnassigned && bUnassigned) return -1;
        return a.technicianName.localeCompare(b.technicianName, 'id', {
          sensitivity: 'base',
        });
      });

    const totalOmset = rows.reduce((sum, row) => sum + row.omset, 0);
    const totalSpp = rows.reduce((sum, row) => sum + row.spp, 0);
    const totalLaba = rows.reduce((sum, row) => sum + row.laba, 0);

    return {
      period: { from: period.from, to: period.to },
      branchId: branchFilter?.branchId ?? null,
      summary: {
        totalOmset: this.roundMoney(totalOmset),
        totalSpp: this.roundMoney(totalSpp),
        totalLaba: this.roundMoney(totalLaba),
        statusCounts: summaryCounts,
      },
      rows,
    };
  }

  async exportTechniciansMonitoring(
    branchFilter?: BranchFilter,
    from?: string,
    to?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const report = await this.getTechniciansMonitoring(branchFilter, from, to);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';
    const ws = wb.addWorksheet('Monitoring Teknisi');

    ws.columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Nama Teknisi', key: 'technicianName', width: 28 },
      { header: 'On Proses', key: 'onProses', width: 12 },
      { header: 'Cancel', key: 'cancel', width: 10 },
      { header: 'Ready', key: 'ready', width: 10 },
      { header: 'Komplain', key: 'komplain', width: 12 },
      { header: 'Selesai Diambil', key: 'selesaiDiambil', width: 16 },
      { header: 'Komplain Diambil', key: 'komplainDiambil', width: 17 },
      { header: 'Cancel Diambil', key: 'cancelDiambil', width: 15 },
      { header: 'Omset', key: 'omset', width: 16 },
      { header: 'SPP', key: 'spp', width: 16 },
      { header: 'Laba', key: 'laba', width: 16 },
    ];
    ws.getRow(1).font = { bold: true };

    report.rows.forEach((row, index) => {
      ws.addRow({
        no: index + 1,
        technicianName: row.technicianName,
        onProses: row.counts[ServiceReportStatusBucket.ON_PROSES],
        cancel: row.counts[ServiceReportStatusBucket.CANCEL],
        ready: row.counts[ServiceReportStatusBucket.READY],
        komplain: row.counts[ServiceReportStatusBucket.KOMPLAIN],
        selesaiDiambil: row.counts[ServiceReportStatusBucket.SELESAI_DIAMBIL],
        komplainDiambil: row.counts[ServiceReportStatusBucket.KOMPLAIN_DIAMBIL],
        cancelDiambil: row.counts[ServiceReportStatusBucket.CANCEL_DIAMBIL],
        omset: row.omset,
        spp: row.spp,
        laba: row.laba,
      });
    });

    const totalRow = ws.addRow({
      no: '',
      technicianName: 'Total',
      onProses: report.summary.statusCounts[ServiceReportStatusBucket.ON_PROSES],
      cancel: report.summary.statusCounts[ServiceReportStatusBucket.CANCEL],
      ready: report.summary.statusCounts[ServiceReportStatusBucket.READY],
      komplain: report.summary.statusCounts[ServiceReportStatusBucket.KOMPLAIN],
      selesaiDiambil:
        report.summary.statusCounts[ServiceReportStatusBucket.SELESAI_DIAMBIL],
      komplainDiambil:
        report.summary.statusCounts[ServiceReportStatusBucket.KOMPLAIN_DIAMBIL],
      cancelDiambil:
        report.summary.statusCounts[ServiceReportStatusBucket.CANCEL_DIAMBIL],
      omset: report.summary.totalOmset,
      spp: report.summary.totalSpp,
      laba: report.summary.totalLaba,
    });
    totalRow.font = { bold: true };

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer,
      filename: `monitoring-teknisi-${report.period.from}-sd-${report.period.to}.xlsx`,
    };
  }

  async getNotesLedger(
    branchFilter: BranchFilter | undefined,
    query: ServiceReportNotesQuery = {},
  ): Promise<ServiceReportNotesResponse> {
    const period = this.resolvePeriod(query.from, query.to);
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 10)));

    const where: any = {
      receivedDate: { gte: period.start, lte: period.end },
    };
    const branchWhere = this.buildBranchWhere(branchFilter);
    if (branchWhere !== undefined) {
      where.branchId = branchWhere;
    }

    const rawTechnicianId = query.technicianId?.trim();
    const technicianFilter =
      rawTechnicianId && rawTechnicianId !== 'all' ? rawTechnicianId : undefined;
    if (technicianFilter) {
      where.assignedTechnicianId =
        technicianFilter === 'unassigned' ? null : technicianFilter;
    }

    const branchIdForMeta =
      branchFilter?.branchId ??
      (branchFilter?.branchIds?.length === 1 ? branchFilter.branchIds[0] : null);
    const techNeedsLookup =
      technicianFilter && technicianFilter !== 'unassigned';

    const [orders, branchMeta, technicianUser] = await Promise.all([
      this.prisma.serviceOrder.findMany({
        where,
        include: {
          assignedTechnician: {
            select: { id: true, fullName: true },
          },
          statusHistory: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: {
              changedByUser: {
                select: { id: true, fullName: true },
              },
            },
          },
          serviceReturns: {
            select: { status: true, refundAmount: true },
          },
        },
        orderBy: { receivedDate: 'desc' },
      }),
      this.resolveBranchName(branchIdForMeta),
      techNeedsLookup ? this.resolveUserName(technicianFilter!) : Promise.resolve(null),
    ]);

    const withCreators = await this.attachCreators(orders as any[]);

    const rawStatusBucket = query.statusBucket?.trim();
    const statusBucketFilter =
      rawStatusBucket && rawStatusBucket !== 'ALL' ? rawStatusBucket : undefined;
    const searchTerm = query.search?.trim().toLowerCase();

    const mapped = withCreators.map((order: any) => {
      const statusBucket = this.classifyStatusBucket(order);
      const csName = order.creator?.fullName || '—';
      const latestHistory = Array.isArray(order.statusHistory)
        ? order.statusHistory[0]
        : undefined;
      const lastUserUpdate =
        latestHistory?.changedByUser?.fullName || csName || '—';
      const outDateValue = order.completedAt ?? null;
      const row: ServiceReportNoteRow = {
        id: order.id,
        serviceNumber: order.serviceNumber,
        status: order.status,
        statusBucket,
        customerName: order.customerName ?? '',
        customerPhone: order.customerPhone ?? '',
        receivedDate: order.receivedDate
          ? new Date(order.receivedDate).toISOString()
          : '',
        outDate: outDateValue ? new Date(outDateValue).toISOString() : null,
        csName,
        lastUserUpdate,
        deviceUnit: order.deviceUnit ?? '',
        imeiSerial:
          [order.deviceImei, order.deviceSerial].filter(Boolean).join(' / ') || '',
        complaint: order.complaint ?? '',
        technicianId: order.assignedTechnicianId ?? null,
        technicianName:
          order.assignedTechnician?.fullName ?? 'Belum Ditugaskan',
      };
      return { row, csName };
    });

    let filtered = mapped;
    if (statusBucketFilter) {
      filtered = filtered.filter(
        (item) => item.row.statusBucket === statusBucketFilter,
      );
    }
    if (searchTerm) {
      filtered = filtered.filter((item) => {
        const row = item.row;
        const fields = [
          row.serviceNumber,
          row.customerName,
          row.customerPhone,
          row.deviceUnit,
          row.imeiSerial,
          row.complaint,
          item.csName,
          row.lastUserUpdate,
        ];
        return fields.some((value) =>
          String(value ?? '').toLowerCase().includes(searchTerm),
        );
      });
    }

    const total = filtered.length;
    const totalPages = Math.ceil(total / limit);
    const startIndex = (page - 1) * limit;
    const data = filtered
      .slice(startIndex, startIndex + limit)
      .map((item) => item.row);

    const fallbackTechName = technicianFilter
      ? withCreators.find(
          (o: any) => o.assignedTechnicianId === technicianFilter,
        )?.assignedTechnician?.fullName
      : null;

    const technicianName =
      technicianFilter === 'unassigned'
        ? 'Belum Ditugaskan'
        : technicianUser ?? fallbackTechName ?? null;

    return {
      period: { from: period.from, to: period.to },
      filterMeta: {
        technicianName,
        branchName: branchMeta,
        statusBucket: statusBucketFilter ?? null,
      },
      data,
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  private async resolveBranchName(branchId?: string | null): Promise<string | null> {
    if (!branchId) return null;
    try {
      const branch = await (this.prisma as any).branch?.findUnique?.({
        where: { id: branchId },
        select: { name: true },
      });
      return branch?.name ?? null;
    } catch {
      return null;
    }
  }

  private async resolveUserName(userId?: string | null): Promise<string | null> {
    if (!userId) return null;
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { fullName: true },
      });
      return user?.fullName ?? null;
    } catch {
      return null;
    }
  }

  private async findNoteOrder(id: string, args: { select?: any; include?: any }): Promise<any> {
    let order: any = null;
    try {
      order = await this.prisma.serviceOrder.findUnique({
        where: { id },
        ...args,
      });
    } catch {
      order = null;
    }
    if (!order) {
      order = await this.prisma.serviceOrder.findUnique({
        where: { serviceNumber: id },
        ...args,
      });
    }
    if (!order) {
      throw new NotFoundException('Service order not found');
    }
    return order;
  }

  async getNoteAccessScope(
    id: string,
  ): Promise<{ id: string; branchId: string | null }> {
    const order = await this.findNoteOrder(id, {
      select: { id: true, branchId: true },
    });
    return {
      id: order.id,
      branchId: order.branchId ?? null,
    };
  }

  async getNoteDetail(id: string) {
    const order = await this.findNoteOrder(id, {
      include: {
        branch: true,
        customer: true,
        serviceType: true,
        layanan: true,
        assignedTechnician: {
          select: { id: true, fullName: true, email: true },
        },
        partsUsed: {
          include: { product: true },
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          include: {
            changedByUser: {
              select: { id: true, fullName: true, email: true },
            },
          },
        },
        serviceReturns: {
          orderBy: { returnedAt: 'desc' },
        },
      },
    });

    let notifications: any[] = [];
    try {
      notifications =
        (await this.prisma.notification.findMany({
          where: { entityId: order.id },
        })) ?? [];
    } catch {
      notifications = [];
    }

    const notifIds = notifications.map((n) => n.id).filter(Boolean);
    let deliveryLogs: any[] = [];
    if (notifIds.length > 0) {
      try {
        deliveryLogs =
          (await this.prisma.notificationDeliveryLog.findMany({
            where: { notificationId: { in: notifIds } },
            include: {
              user: { select: { fullName: true } },
            },
          })) ?? [];
      } catch {
        deliveryLogs = [];
      }
    }

    const confirmations: Array<{
      id: string;
      status: string;
      media: string;
      message: string;
      timestamp: string;
      csName: string;
    }> = [];

    for (const history of order.statusHistory ?? []) {
      confirmations.push({
        id: history.id,
        status: STATUS_LABELS[history.status] || history.status || 'Update',
        media: 'Sistem',
        message:
          history.notes ||
          STATUS_LABELS[history.status] ||
          history.status ||
          'Status diperbarui',
        timestamp: history.createdAt
          ? new Date(history.createdAt).toISOString()
          : new Date(0).toISOString(),
        csName: history.changedByUser?.fullName || 'Sistem',
      });
    }

    const notificationById = new Map(notifications.map((n) => [n.id, n]));
    const loggedNotificationIds = new Set<string>();
    for (const log of deliveryLogs) {
      if (log.notificationId) loggedNotificationIds.add(log.notificationId);
      const notif: any = log.notificationId
        ? notificationById.get(log.notificationId)
        : null;
      const message = notif
        ? [notif.title, notif.body].filter(Boolean).join(': ') || 'Notifikasi'
        : log.eventType || log.status || 'Notifikasi';
      confirmations.push({
        id: log.id,
        status: log.status || 'sent',
        media: CHANNEL_MEDIA[log.channel] ?? log.channel ?? 'Sistem',
        message,
        timestamp: log.createdAt
          ? new Date(log.createdAt).toISOString()
          : new Date(0).toISOString(),
        csName: log.user?.fullName || 'Sistem',
      });
    }

    for (const notif of notifications) {
      if (loggedNotificationIds.has(notif.id)) continue;
      confirmations.push({
        id: notif.id,
        status: notif.readAt ? 'Dibaca' : 'Terkirim',
        media: 'In-App',
        message: [notif.title, notif.body].filter(Boolean).join(': ') || 'Notifikasi',
        timestamp: notif.createdAt
          ? new Date(notif.createdAt).toISOString()
          : new Date(0).toISOString(),
        csName: 'Sistem',
      });
    }

    confirmations.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );

    const parts: Array<{
      id: string;
      purchaseType: 'internal' | 'external';
      productId: string;
      itemName: string;
      quantity: number;
      unitCost: number;
      totalCost: number;
    }> = (order.partsUsed ?? []).map((part: any) => ({
      id: part.id,
      purchaseType:
        part.purchaseType === 'external'
          ? ('external' as const)
          : ('internal' as const),
      productId: part.productId,
      itemName: part.product?.name ?? part.notes ?? 'Sparepart',
      quantity: Number(part.quantity ?? 0),
      unitCost: Number(part.unitCost ?? 0),
      totalCost: Number(part.totalCost ?? 0),
    }));

    const internal = this.roundMoney(
      parts
        .filter((p) => p.purchaseType === 'internal')
        .reduce((sum, p) => sum + p.totalCost, 0),
    );
    const external = this.roundMoney(
      parts
        .filter((p) => p.purchaseType === 'external')
        .reduce((sum, p) => sum + p.totalCost, 0),
    );
    const totalParts = this.roundMoney(internal + external);
    const serviceFee = Number(
      order.finalPrice ?? order.totalPrice ?? order.estimatedCost ?? 0,
    );

    const completenessItems = Array.isArray(order.completenessItems)
      ? order.completenessItems
      : [];
    const checkedCompleteness = completenessItems
      .filter((item: any) => item?.checked)
      .map((item: any) =>
        typeof item === 'string' ? item : item?.name ?? '',
      )
      .filter(Boolean);
    const accessories = Array.isArray(order.accessoriesIncluded)
      ? order.accessoriesIncluded
      : [];
    const kelengkapan =
      checkedCompleteness.length > 0
        ? checkedCompleteness.join(', ')
        : accessories
            .map((item: any) =>
              typeof item === 'string' ? item : item?.name ?? '',
            )
            .filter(Boolean)
            .join(', ');

    const layananNames = (order.layanan ?? [])
      .map((l: any) => l?.name)
      .filter(Boolean)
      .join(', ');

    const outDateValue = order.completedAt ?? null;

    const serviceReturns = (order.serviceReturns ?? []).map((ret: any) => ({
      ...ret,
      refundAmount:
        ret?.refundAmount === null || ret?.refundAmount === undefined
          ? null
          : Number(ret.refundAmount),
    }));

    const detailOrder = {
      id: order.id,
      serviceNumber: order.serviceNumber,
      status: order.status,
      statusBucket: this.classifyStatusBucket(order),
      branchId: order.branchId,
      customerPhone: order.customerPhone ?? '',
      customerName: order.customerName ?? '',
      deviceUnit: order.deviceUnit ?? '',
      imeiSerial:
        [order.deviceImei, order.deviceSerial].filter(Boolean).join(' / ') || '',
      kerusakan:
        order.serviceType?.name || layananNames || order.complaint || '',
      keterangan: order.complaint || order.diagnosis || '',
      kelengkapan,
      kondisiUnit: order.deviceCondition ?? '',
      note: order.workNotes || order.internalNotes || order.customerNotes || '',
      technicianName:
        order.assignedTechnician?.fullName ?? 'Belum Ditugaskan',
      estimasiBiaya: Number(
        order.estimatedCost ?? order.finalPrice ?? order.totalPrice ?? 0,
      ),
      garansi: `${order.warrantyDays ?? 0} Hari`,
      tanggalMasuk: order.receivedDate
        ? new Date(order.receivedDate).toISOString()
        : '',
      tanggalKeluar: outDateValue
        ? new Date(outDateValue).toISOString()
        : null,
      namaPengambil: order.pickedUpBy || null,
    };

    return {
      order: detailOrder,
      confirmations,
      parts,
      sparepartSummary: {
        internal,
        external,
        total: totalParts,
        serviceFee: this.roundMoney(serviceFee),
        laba: this.roundMoney(serviceFee - totalParts),
      },
      serviceReturns,
    };
  }
}
