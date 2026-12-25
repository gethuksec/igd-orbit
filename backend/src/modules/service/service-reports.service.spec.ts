import { Decimal } from '@prisma/client/runtime/library';
import { ServiceReportsService } from './service-reports.service';
import { ServiceReportStatusBucket } from './dto/service-reports.dto';

describe('ServiceReportsService', () => {
  let service: ServiceReportsService;
  let prisma: any;

  const baseOrder = (over: any = {}) => ({
    id: 'so-1',
    serviceNumber: 'SRV-20261201-0001',
    status: 'pending',
    finalPrice: null,
    totalPrice: null,
    estimatedCost: null,
    assignedTechnicianId: null,
    assignedTechnician: null,
    partsUsed: [],
    serviceReturns: [],
    ...over,
  });

  beforeEach(() => {
    prisma = {
      serviceOrder: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      branch: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      notification: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      notificationDeliveryLog: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    service = new ServiceReportsService(prisma);
    jest.clearAllMocks();
  });

  describe('status bucket classification', () => {
    const cases: Array<[string, any, ServiceReportStatusBucket]> = [
      ['pending -> ON PROSES', { status: 'pending' }, ServiceReportStatusBucket.ON_PROSES],
      ['diagnosed -> ON PROSES', { status: 'diagnosed' }, ServiceReportStatusBucket.ON_PROSES],
      ['in-progress -> ON PROSES', { status: 'in-progress' }, ServiceReportStatusBucket.ON_PROSES],
      ['qc -> ON PROSES', { status: 'qc' }, ServiceReportStatusBucket.ON_PROSES],
      ['unknown fallback -> ON PROSES', { status: 'unknown' }, ServiceReportStatusBucket.ON_PROSES],
      ['ready -> READY', { status: 'ready' }, ServiceReportStatusBucket.READY],
      ['ready-cancel -> CANCEL', { status: 'ready-cancel' }, ServiceReportStatusBucket.CANCEL],
      ['cancelled -> CANCEL DIAMBIL', { status: 'cancelled' }, ServiceReportStatusBucket.CANCEL_DIAMBIL],
      ['done -> SELESAI DIAMBIL', { status: 'done' }, ServiceReportStatusBucket.SELESAI_DIAMBIL],
      [
        'return pending -> KOMPLAIN',
        { status: 'done', serviceReturns: [{ status: 'pending' }] },
        ServiceReportStatusBucket.KOMPLAIN,
      ],
      [
        'return investigating is retired -> falls through to order status',
        { status: 'done', serviceReturns: [{ status: 'investigating' }] },
        ServiceReportStatusBucket.SELESAI_DIAMBIL,
      ],
      [
        'return approved -> KOMPLAIN',
        { status: 'done', serviceReturns: [{ status: 'approved' }] },
        ServiceReportStatusBucket.KOMPLAIN,
      ],
      [
        'return resolved -> KOMPLAIN DIAMBIL',
        { status: 'done', serviceReturns: [{ status: 'resolved' }] },
        ServiceReportStatusBucket.KOMPLAIN_DIAMBIL,
      ],
      [
        'return rejected falls through to order status',
        { status: 'ready', serviceReturns: [{ status: 'rejected' }] },
        ServiceReportStatusBucket.READY,
      ],
    ];

    it.each(cases)('%s', (_label, order, expected) => {
      expect(service.classifyStatusBucket(order)).toBe(expected);
    });

    it('return KOMPLAIN takes precedence over resolved and order status', () => {
      const order = {
        status: 'cancelled',
        serviceReturns: [{ status: 'resolved' }, { status: 'pending' }],
      };
      expect(service.classifyStatusBucket(order)).toBe(
        ServiceReportStatusBucket.KOMPLAIN,
      );
    });
  });

  describe('technicians monitoring', () => {
    it('groups by technician, counts buckets, sums done-only financials, unassigned last', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([
        baseOrder({
          id: 'o1',
          status: 'done',
          finalPrice: 100000,
          assignedTechnicianId: 'tech-a',
          assignedTechnician: { id: 'tech-a', fullName: 'Ahmad' },
          partsUsed: [{ totalCost: 30000 }, { totalCost: 10000 }],
        }),
        baseOrder({
          id: 'o2',
          status: 'ready',
          finalPrice: 999999,
          assignedTechnicianId: 'tech-a',
          assignedTechnician: { id: 'tech-a', fullName: 'Ahmad' },
        }),
        baseOrder({
          id: 'o3',
          status: 'pending',
          assignedTechnicianId: 'tech-b',
          assignedTechnician: { id: 'tech-b', fullName: 'Budi' },
          serviceReturns: [{ status: 'pending' }],
        }),
        baseOrder({
          id: 'o4',
          status: 'done',
          estimatedCost: 50000,
          finalPrice: null,
          totalPrice: null,
          partsUsed: [{ totalCost: 5000 }],
        }),
        baseOrder({
          id: 'o5',
          status: 'in-progress',
          assignedTechnicianId: 'tech-a',
          assignedTechnician: { id: 'tech-a', fullName: 'Ahmad' },
        }),
      ]);

      const result = await service.getTechniciansMonitoring(
        { branchId: 'br-1', all: false },
        '2026-12-01',
        '2026-12-31',
      );

      expect(prisma.serviceOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            branchId: 'br-1',
            receivedDate: {
              gte: new Date('2026-12-01T00:00:00.000+07:00'),
              lte: new Date('2026-12-31T23:59:59.999+07:00'),
            },
          },
        }),
      );
      expect(result.period).toEqual({ from: '2026-12-01', to: '2026-12-31' });
      expect(result.branchId).toBe('br-1');
      expect(result.rows.map((r) => r.technicianName)).toEqual([
        'Ahmad',
        'Budi',
        'Belum Ditugaskan',
      ]);
      const ahmad = result.rows[0];
      expect(ahmad.counts[ServiceReportStatusBucket.SELESAI_DIAMBIL]).toBe(1);
      expect(ahmad.counts[ServiceReportStatusBucket.READY]).toBe(1);
      expect(ahmad.counts[ServiceReportStatusBucket.ON_PROSES]).toBe(1);
      expect(ahmad.omset).toBe(100000);
      expect(ahmad.spp).toBe(40000);
      expect(ahmad.laba).toBe(60000);

      const unassigned = result.rows[2];
      expect(unassigned.technicianId).toBe('unassigned');
      expect(unassigned.omset).toBe(50000);
      expect(unassigned.spp).toBe(5000);
      expect(unassigned.laba).toBe(45000);

      expect(result.summary.statusCounts[ServiceReportStatusBucket.KOMPLAIN]).toBe(1);
      expect(result.summary.statusCounts[ServiceReportStatusBucket.ON_PROSES]).toBe(1);
      expect(result.summary.totalOmset).toBe(150000);
      expect(result.summary.totalSpp).toBe(45000);
      expect(result.summary.totalLaba).toBe(105000);
    });

    it('nets resolved return refunds out of omset and laba only', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([
        baseOrder({
          id: 'o-refund',
          status: 'done',
          finalPrice: 100000,
          assignedTechnicianId: 'tech-a',
          assignedTechnician: { id: 'tech-a', fullName: 'Ahmad' },
          partsUsed: [{ totalCost: 30000 }],
          serviceReturns: [
            { status: 'resolved', refundAmount: 20000 },
            { status: 'resolved', refundAmount: 5000 },
            { status: 'pending', refundAmount: 99999 },
            { status: 'rejected', refundAmount: 10000 },
          ],
        }),
      ]);

      const result = await service.getTechniciansMonitoring(
        undefined,
        '2026-12-01',
        '2026-12-31',
      );

      expect(result.rows[0].omset).toBe(75000);
      expect(result.rows[0].spp).toBe(30000);
      expect(result.rows[0].laba).toBe(45000);
      expect(result.summary.totalOmset).toBe(75000);
      expect(result.summary.totalLaba).toBe(45000);
    });

    it('omits unassigned row when every order has a technician', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([
        baseOrder({
          assignedTechnicianId: 'tech-a',
          assignedTechnician: { id: 'tech-a', fullName: 'Ahmad' },
        }),
      ]);
      const result = await service.getTechniciansMonitoring(undefined, '2026-12-01', '2026-12-01');
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].technicianName).toBe('Ahmad');
      expect(result.branchId).toBeNull();
    });

    it('exports an xlsx buffer with expected filename', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([
        baseOrder({
          status: 'done',
          finalPrice: 75000,
          assignedTechnicianId: 'tech-a',
          assignedTechnician: { id: 'tech-a', fullName: 'Ahmad' },
        }),
      ]);
      const result = await service.exportTechniciansMonitoring(
        { branchId: 'br-1', all: true },
        '2026-12-01',
        '2026-12-02',
      );
      expect(Buffer.isBuffer(result.buffer)).toBe(true);
      expect(result.buffer.length).toBeGreaterThan(0);
      expect(result.filename).toBe('monitoring-teknisi-2026-12-01-sd-2026-12-02.xlsx');
    });
  });

  describe('notes ledger', () => {
    const makeNoteOrder = (over: any = {}) => ({
      id: 'so-1',
      serviceNumber: 'SRV-20261201-0001',
      status: 'pending',
      customerName: 'Ahmad',
      customerPhone: '081234',
      receivedDate: new Date('2026-12-05T03:00:00.000Z'),
      completedAt: null,
      createdBy: 'cs-1',
      deviceUnit: 'Samsung A52',
      deviceImei: '35811',
      deviceSerial: null,
      complaint: 'Layar pecah',
      assignedTechnicianId: 'tech-1',
      assignedTechnician: { id: 'tech-1', fullName: 'Teknisi Satu' },
      statusHistory: [
        {
          createdAt: new Date('2026-12-05T04:00:00.000Z'),
          changedByUser: { id: 'u-1', fullName: 'CS Andi' },
        },
      ],
      serviceReturns: [],
      ...over,
    });

    it('filters by branch/date/technician and maps paginated rows', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([
        makeNoteOrder({ id: 'so-1', serviceNumber: 'SRV-001' }),
        makeNoteOrder({
          id: 'so-2',
          serviceNumber: 'SRV-002',
          status: 'done',
          completedAt: new Date('2026-12-06T05:00:00.000Z'),
          createdBy: 'cs-2',
          assignedTechnicianId: 'tech-2',
          assignedTechnician: { id: 'tech-2', fullName: 'Teknisi Dua' },
          statusHistory: [],
        }),
      ]);
      prisma.user.findMany.mockResolvedValue([
        { id: 'cs-1', fullName: 'CS Andi', email: 'andi@x.id' },
        { id: 'cs-2', fullName: 'CS Budi', email: 'budi@x.id' },
      ]);
      prisma.branch.findUnique.mockResolvedValue({ name: 'Cabang Jember' });
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Teknisi Satu' });

      const result = await service.getNotesLedger(
        { branchId: 'br-1', all: false },
        {
          from: '2026-12-01',
          to: '2026-12-31',
          technicianId: 'tech-1',
          page: '1',
          limit: '1',
        },
      );

      expect(prisma.serviceOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            branchId: 'br-1',
            assignedTechnicianId: 'tech-1',
            receivedDate: {
              gte: new Date('2026-12-01T00:00:00.000+07:00'),
              lte: new Date('2026-12-31T23:59:59.999+07:00'),
            },
          },
        }),
      );
      expect(result.filterMeta).toEqual({
        technicianName: 'Teknisi Satu',
        branchName: 'Cabang Jember',
        statusBucket: null,
      });
      expect(result.meta).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toEqual(
        expect.objectContaining({
          id: 'so-1',
          serviceNumber: 'SRV-001',
          statusBucket: ServiceReportStatusBucket.ON_PROSES,
          csName: 'CS Andi',
          lastUserUpdate: 'CS Andi',
          outDate: null,
          imeiSerial: '35811',
          technicianId: 'tech-1',
          technicianName: 'Teknisi Satu',
        }),
      );
    });

    it('maps unassigned technician filter to assignedTechnicianId null', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([]);
      const result = await service.getNotesLedger(
        { branchId: 'br-1', all: false },
        {
          from: '2026-12-01',
          to: '2026-12-31',
          technicianId: 'unassigned',
        },
      );
      expect(prisma.serviceOrder.findMany.mock.calls[0][0].where.assignedTechnicianId).toBeNull();
      expect(result.filterMeta.technicianName).toBe('Belum Ditugaskan');
    });

    it('filters statusBucket and search (customer/CS case-insensitive) before pagination', async () => {
      prisma.serviceOrder.findMany.mockResolvedValue([
        makeNoteOrder({
          id: 'so-1',
          serviceNumber: 'SRV-001',
          status: 'ready',
          createdBy: 'cs-1',
        }),
        makeNoteOrder({
          id: 'so-2',
          serviceNumber: 'SRV-002',
          status: 'pending',
          customerName: 'Budi Santoso',
          complaint: 'Baterai drop',
          createdBy: 'cs-2',
        }),
        makeNoteOrder({
          id: 'so-3',
          serviceNumber: 'SRV-003',
          status: 'pending',
          customerName: 'Citra',
          createdBy: 'cs-2',
        }),
      ]);
      prisma.user.findMany.mockResolvedValue([
        { id: 'cs-1', fullName: 'CS Andi', email: 'andi@x.id' },
        { id: 'cs-2', fullName: 'CS Budi', email: 'budi@x.id' },
      ]);

      const byBucket = await service.getNotesLedger(
        { branchId: 'br-1', all: false },
        {
          from: '2026-12-01',
          to: '2026-12-31',
          statusBucket: ServiceReportStatusBucket.READY,
        },
      );
      expect(byBucket.data.map((r) => r.id)).toEqual(['so-1']);
      expect(byBucket.filterMeta.statusBucket).toBe('READY');
      expect(byBucket.meta.total).toBe(1);

      const byCsSearch = await service.getNotesLedger(
        { branchId: 'br-1', all: false },
        {
          from: '2026-12-01',
          to: '2026-12-31',
          statusBucket: 'ALL',
          search: 'budi',
        },
      );
      expect(byCsSearch.data.map((r) => r.id)).toEqual(['so-2', 'so-3']);
      expect(byCsSearch.filterMeta.statusBucket).toBeNull();

      const customerSearch = await service.getNotesLedger(
        { branchId: 'br-1', all: false },
        {
          from: '2026-12-01',
          to: '2026-12-31',
          search: 'santoso',
        },
      );
      expect(customerSearch.data.map((r) => r.id)).toEqual(['so-2']);
      expect(customerSearch.meta.total).toBe(1);

      const pageTwo = await service.getNotesLedger(
        { branchId: 'br-1', all: false },
        {
          from: '2026-12-01',
          to: '2026-12-31',
          search: 'budi',
          page: '2',
          limit: '1',
        },
      );
      expect(pageTwo.data.map((r) => r.id)).toEqual(['so-3']);
      expect(pageTwo.meta).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    });
  });

  describe('note detail', () => {
    const makeDetailOrder = (over: any = {}) => ({
      id: 'so-1',
      serviceNumber: 'SRV-20261201-0001',
      status: 'done',
      branchId: 'br-1',
      customerName: 'Ahmad',
      customerPhone: '081234',
      deviceUnit: 'Samsung A52',
      deviceImei: '35811',
      deviceSerial: 'SN123',
      deviceCondition: 'Layar retak',
      complaint: 'Layar pecah',
      diagnosis: 'LCD rusak',
      workNotes: 'Ganti LCD',
      internalNotes: 'Catatan internal',
      customerNotes: 'Catatan customer',
      completenessItems: [
        { name: 'Charger', checked: true },
        { name: 'SIM', checked: false },
      ],
      accessoriesIncluded: ['Box'],
      warrantyDays: 30,
      receivedDate: new Date('2026-12-01T02:00:00.000Z'),
      completedAt: new Date('2026-12-08T02:00:00.000Z'),
      pickedUpBy: 'Siti',
      estimatedCost: 120000,
      finalPrice: 150000,
      totalPrice: 160000,
      createdBy: 'cs-1',
      branch: { id: 'br-1', name: 'Cabang Jember' },
      customer: { id: 'cust-1' },
      serviceType: { id: 'st-1', name: 'Ganti LCD' },
      layanan: [{ name: 'Ganti LCD' }],
      assignedTechnician: { id: 'tech-1', fullName: 'Teknisi Satu', email: 't@x.id' },
      partsUsed: [
        {
          id: 'p-1',
          productId: 'prod-1',
          purchaseType: 'internal',
          quantity: 1,
          unitCost: 50000,
          totalCost: 50000,
          notes: null,
          product: { name: 'LCD Original' },
        },
        {
          id: 'p-2',
          productId: 'prod-2',
          purchaseType: 'external',
          quantity: 2,
          unitCost: 10000,
          totalCost: 20000,
          notes: 'Flex',
          product: null,
        },
      ],
      statusHistory: [
        {
          id: 'h-1',
          status: 'pending',
          notes: 'Diterima',
          createdAt: new Date('2026-12-01T02:05:00.000Z'),
          changedByUser: { fullName: 'CS Andi' },
        },
        {
          id: 'h-2',
          status: 'done',
          notes: null,
          createdAt: new Date('2026-12-08T02:05:00.000Z'),
          changedByUser: { fullName: 'CS Budi' },
        },
      ],
      serviceReturns: [],
      ...over,
    });

    it('builds detail, parts summary, and merged newest-first confirmations', async () => {
      const order = makeDetailOrder();
      prisma.serviceOrder.findUnique.mockResolvedValue(order);
      prisma.notification.findMany.mockResolvedValue([
        {
          id: 'n-1',
          title: 'Order Selesai',
          body: 'Pesanan selesai',
          createdAt: new Date('2026-12-08T02:10:00.000Z'),
        },
        {
          id: 'n-2',
          title: 'Info',
          body: 'Tanpa log',
          createdAt: new Date('2026-12-08T02:08:00.000Z'),
        },
      ]);
      prisma.notificationDeliveryLog.findMany.mockResolvedValue([
        {
          id: 'log-1',
          notificationId: 'n-1',
          channel: 'whatsapp',
          eventType: 'service.done',
          status: 'sent',
          createdAt: new Date('2026-12-08T02:11:00.000Z'),
          user: { fullName: 'Sistem WA' },
        },
        {
          id: 'log-2',
          notificationId: 'n-1',
          channel: 'in_app',
          eventType: 'service.done',
          status: 'sent',
          createdAt: new Date('2026-12-08T02:09:00.000Z'),
          user: { fullName: 'CS Budi' },
        },
      ]);

      const result = await service.getNoteDetail('so-1');

      expect(prisma.notification.findMany).toHaveBeenCalledWith({
        where: { entityId: 'so-1' },
      });
      expect(prisma.notificationDeliveryLog.findMany).toHaveBeenCalledWith({
        where: { notificationId: { in: ['n-1', 'n-2'] } },
        include: { user: { select: { fullName: true } } },
      });

      expect(result.order).toEqual({
        id: 'so-1',
        serviceNumber: 'SRV-20261201-0001',
        status: 'done',
        statusBucket: ServiceReportStatusBucket.SELESAI_DIAMBIL,
        branchId: 'br-1',
        customerPhone: '081234',
        customerName: 'Ahmad',
        deviceUnit: 'Samsung A52',
        imeiSerial: '35811 / SN123',
        kerusakan: 'Ganti LCD',
        keterangan: 'Layar pecah',
        kelengkapan: 'Charger',
        kondisiUnit: 'Layar retak',
        note: 'Ganti LCD',
        technicianName: 'Teknisi Satu',
        estimasiBiaya: 120000,
        garansi: '30 Hari',
        tanggalMasuk: '2026-12-01T02:00:00.000Z',
        tanggalKeluar: '2026-12-08T02:00:00.000Z',
        namaPengambil: 'Siti',
      });

      expect(result.parts).toEqual([
        {
          id: 'p-1',
          purchaseType: 'internal',
          productId: 'prod-1',
          itemName: 'LCD Original',
          quantity: 1,
          unitCost: 50000,
          totalCost: 50000,
        },
        {
          id: 'p-2',
          purchaseType: 'external',
          productId: 'prod-2',
          itemName: 'Flex',
          quantity: 2,
          unitCost: 10000,
          totalCost: 20000,
        },
      ]);
      expect(result.sparepartSummary).toEqual({
        internal: 50000,
        external: 20000,
        total: 70000,
        serviceFee: 150000,
        laba: 80000,
      });

      expect(result.confirmations.map((c) => c.id)).toEqual([
        'log-1',
        'log-2',
        'n-2',
        'h-2',
        'h-1',
      ]);
      expect(result.confirmations[0]).toEqual(
        expect.objectContaining({
          status: 'sent',
          media: 'WhatsApp',
          message: 'Order Selesai: Pesanan selesai',
          timestamp: '2026-12-08T02:11:00.000Z',
          csName: 'Sistem WA',
        }),
      );
      expect(result.confirmations[1]).toEqual(
        expect.objectContaining({
          status: 'sent',
          media: 'In-App',
          timestamp: '2026-12-08T02:09:00.000Z',
        }),
      );
      expect(result.confirmations[2]).toEqual(
        expect.objectContaining({
          status: 'Terkirim',
          media: 'In-App',
          message: 'Info: Tanpa log',
          timestamp: '2026-12-08T02:08:00.000Z',
          csName: 'Sistem',
        }),
      );
      expect(result.confirmations[3]).toEqual(
        expect.objectContaining({
          status: 'Selesai',
          media: 'Sistem',
          message: 'Selesai',
          timestamp: '2026-12-08T02:05:00.000Z',
          csName: 'CS Budi',
        }),
      );
      expect(result.confirmations[4]).toEqual(
        expect.objectContaining({
          status: 'Menunggu',
          media: 'Sistem',
          message: 'Diterima',
          timestamp: '2026-12-01T02:05:00.000Z',
          csName: 'CS Andi',
        }),
      );
    });

    it('falls back to serviceNumber when id lookup misses and handles empty notifications', async () => {
      const order = makeDetailOrder({ id: 'so-2', serviceNumber: 'SRV-FALLBACK' });
      prisma.serviceOrder.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(order);
      prisma.notification.findMany.mockResolvedValue([]);

      const result = await service.getNoteDetail('SRV-FALLBACK');

      expect(prisma.serviceOrder.findUnique).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ where: { id: 'SRV-FALLBACK' } }),
      );
      expect(prisma.serviceOrder.findUnique).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ where: { serviceNumber: 'SRV-FALLBACK' } }),
      );
      expect(prisma.notificationDeliveryLog.findMany).not.toHaveBeenCalled();
      expect(result.order.id).toBe('so-2');
      expect(result.confirmations).toHaveLength(2);
    });

    it('includes serviceReturns with normalized refund amounts in detail response', async () => {
      const order = makeDetailOrder({
        serviceReturns: [
          {
            id: 'sr-1',
            returnNumber: 'RET-SRV-1',
            status: 'resolved',
            resolutionType: 'refund',
            refundAmount: new Decimal(25000),
            returnedAt: new Date('2026-12-09T02:00:00.000Z'),
          },
        ],
      });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);
      prisma.notification.findMany.mockResolvedValue([]);

      const result = await service.getNoteDetail('so-1');

      expect(result.serviceReturns).toHaveLength(1);
      expect(result.serviceReturns[0]).toEqual(
        expect.objectContaining({
          id: 'sr-1',
          returnNumber: 'RET-SRV-1',
          status: 'resolved',
          refundAmount: 25000,
        }),
      );
    });
  });
});
