import { Logger, NotFoundException } from '@nestjs/common';
import { AuditLogsService } from './audit-logs.service';

const ExcelJS = require('exceljs');

const EXPORT_HEADERS = [
  'Timestamp',
  'Actor',
  'Email',
  'Roles',
  'Module',
  'Action',
  'Method',
  'Path',
  'Entity ID',
  'Status Code',
  'Success',
  'IP Address',
  'Duration (ms)',
  'Error Message',
];

const makeLog = (overrides: Record<string, unknown> = {}) => ({
  id: 'log-1',
  createdAt: new Date('2026-01-15T10:20:30.000Z'),
  actorId: 'user-1',
  actorName: 'Alice',
  actorEmail: 'alice@example.com',
  actorRoles: ['ADMIN'],
  action: 'CREATE',
  module: 'inventory',
  method: 'POST',
  path: '/api/items',
  routePattern: '/api/items',
  entityId: 'item-1',
  statusCode: 201,
  success: true,
  errorMessage: null,
  requestPayload: null,
  queryParams: null,
  ipAddress: '127.0.0.1',
  userAgent: 'jest-agent',
  durationMs: 12,
  ...overrides,
});

describe('AuditLogsService', () => {
  let service: AuditLogsService;
  let prisma: {
    auditLog: {
      create: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let loggerErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    prisma = {
      auditLog: {
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    loggerErrorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    service = new AuditLogsService(prisma as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('record', () => {
    it('persists an audit log entry through prisma.auditLog.create', async () => {
      const input = {
        actorId: 'user-1',
        actorName: 'Alice',
        actorEmail: 'alice@example.com',
        actorRoles: ['ADMIN'],
        action: 'CREATE',
        module: 'inventory',
        method: 'POST',
        path: '/api/items',
        routePattern: '/api/items',
        entityId: 'item-1',
        statusCode: 201,
        success: true,
        errorMessage: null,
        requestPayload: { name: 'Widget' },
        queryParams: { page: 1 },
        ipAddress: '127.0.0.1',
        userAgent: 'jest-agent',
        durationMs: 12,
      };
      prisma.auditLog.create.mockResolvedValue({ id: 'log-1', ...input });

      await expect(service.record(input as any)).resolves.toBeUndefined();

      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
      expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: input });
    });

    it('swallows database errors and logs them through Logger', async () => {
      prisma.auditLog.create.mockRejectedValue(new Error('database down'));

      await expect(
        service.record({
          action: 'CREATE',
          module: 'inventory',
          method: 'POST',
          path: '/api/items',
          statusCode: 201,
          success: true,
        }),
      ).resolves.toBeUndefined();

      expect(loggerErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to record audit log'),
        expect.anything(),
      );
      expect(loggerErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('database down'),
        expect.anything(),
      );
    });
  });

  describe('findAll', () => {
    it('applies pagination and filters and returns meta', async () => {
      const logs = [makeLog()];
      prisma.auditLog.findMany.mockResolvedValue(logs);
      prisma.auditLog.count.mockResolvedValue(45);

      const result = await service.findAll({
        search: '  item  ',
        module: 'inventory',
        action: 'CREATE',
        method: 'post',
        actorId: 'user-1',
        status: 'success',
        dateFrom: '2026-01-01',
        dateTo: '2026-01-31',
        page: 2,
        limit: 10,
      } as any);

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith({
        where: {
          OR: [
            { actorName: { contains: 'item', mode: 'insensitive' } },
            { actorEmail: { contains: 'item', mode: 'insensitive' } },
            { path: { contains: 'item', mode: 'insensitive' } },
            { module: { contains: 'item', mode: 'insensitive' } },
            { action: { contains: 'item', mode: 'insensitive' } },
            { entityId: { contains: 'item', mode: 'insensitive' } },
            { errorMessage: { contains: 'item', mode: 'insensitive' } },
          ],
          actorId: 'user-1',
          module: 'inventory',
          action: 'CREATE',
          method: 'POST',
          success: true,
          createdAt: {
            gte: new Date('2026-01-01'),
            lte: new Date('2026-01-31T23:59:59.999Z'),
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: 10,
        take: 10,
      });
      expect(prisma.auditLog.count).toHaveBeenCalledWith({
        where: prisma.auditLog.findMany.mock.calls[0][0].where,
      });
      expect(result).toEqual({
        data: logs,
        meta: { page: 2, limit: 10, total: 45, totalPages: 5 },
      });
    });

    it.each([
      ['success', { success: true }],
      ['failed', { success: false }],
      ['denied', { statusCode: { in: [401, 403] } }],
    ])('maps status filter %s', async (status, expectedWhere) => {
      prisma.auditLog.findMany.mockResolvedValue([]);
      prisma.auditLog.count.mockResolvedValue(0);

      await service.findAll({ status } as any);

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expectedWhere }),
      );
    });
  });

  describe('findOne', () => {
    it('returns the audit log when found', async () => {
      const log = makeLog();
      prisma.auditLog.findUnique.mockResolvedValue(log);

      await expect(service.findOne('log-1')).resolves.toEqual(log);
      expect(prisma.auditLog.findUnique).toHaveBeenCalledWith({
        where: { id: 'log-1' },
      });
    });

    it('throws NotFoundException when the audit log is missing', async () => {
      prisma.auditLog.findUnique.mockResolvedValue(null);

      await expect(service.findOne('missing-id')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('getFilterMeta', () => {
    it('returns deduplicated and sorted modules, actions, and actors', async () => {
      prisma.auditLog.findMany.mockImplementation(async (args: any) => {
        const select = args?.select ?? {};
        if (select.module) {
          return [
            { module: 'inventory' },
            { module: 'auth' },
            { module: 'inventory' },
            { module: '' },
          ];
        }
        if (select.action) {
          return [
            { action: 'UPDATE' },
            { action: 'CREATE' },
            { action: 'UPDATE' },
          ];
        }
        if (select.actorId) {
          return [
            {
              actorId: 'u2',
              actorName: 'Bob',
              actorEmail: null,
            },
            {
              actorId: 'u1',
              actorName: 'Alice',
              actorEmail: 'alice@example.com',
            },
            {
              actorId: 'u2',
              actorName: 'Bob',
              actorEmail: null,
            },
            { actorId: null, actorName: 'Ghost', actorEmail: null },
          ];
        }
        return [];
      });

      await expect(service.getFilterMeta()).resolves.toEqual({
        modules: ['auth', 'inventory'],
        actions: ['CREATE', 'UPDATE'],
        actors: [
          { id: 'u1', name: 'Alice', email: 'alice@example.com' },
          { id: 'u2', name: 'Bob', email: null },
        ],
      });
    });
  });

  describe('exportLogs', () => {
    it('exports UTF-8 CSV with BOM, headers, and escaped commas and quotes', async () => {
      const log = makeLog({
        actorName: 'Doe, "John"',
        actorEmail: 'john@example.com',
        actorRoles: ['ADMIN', 'STAFF'],
        errorMessage: 'bad, "thing"',
      });
      prisma.auditLog.findMany.mockResolvedValue([log]);

      const result = await service.exportLogs({ format: 'csv' } as any);

      expect(result.contentType).toBe('text/csv; charset=utf-8');
      expect(result.filename).toMatch(
        /^activity-logs-\d{4}-\d{2}-\d{2}\.csv$/,
      );
      expect(Buffer.isBuffer(result.buffer)).toBe(true);

      const text = result.buffer.toString('utf8');
      expect(text.charCodeAt(0)).toBe(0xfeff);
      const lines = text.slice(1).split('\r\n');
      expect(lines[0]).toBe(EXPORT_HEADERS.join(','));
      expect(lines).toHaveLength(2);
      expect(lines[1]).toBe(
        [
          '2026-01-15T10:20:30.000Z',
          '"Doe, ""John"""',
          'john@example.com',
          '"ADMIN, STAFF"',
          'inventory',
          'CREATE',
          'POST',
          '/api/items',
          'item-1',
          '201',
          'true',
          '127.0.0.1',
          '12',
          '"bad, ""thing"""',
        ].join(','),
      );
    });

    it('exports a valid XLSX workbook by default with spreadsheetml contentType', async () => {
      prisma.auditLog.findMany.mockResolvedValue([makeLog()]);

      const result = await service.exportLogs({} as any);

      expect(result.contentType).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(result.filename).toMatch(
        /^activity-logs-\d{4}-\d{2}-\d{2}\.xlsx$/,
      );
      expect(Buffer.isBuffer(result.buffer)).toBe(true);
      expect(result.buffer.length).toBeGreaterThan(0);
      expect(result.buffer.subarray(0, 2).toString('ascii')).toBe('PK');

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(result.buffer as any);
      const sheet = workbook.getWorksheet('Audit Logs');
      expect(sheet).toBeDefined();
      const headers = (sheet!.getRow(1).values as any[]).slice(1);
      expect(headers).toEqual(EXPORT_HEADERS);
      expect(sheet!.rowCount).toBe(2);
    });
  });
});
