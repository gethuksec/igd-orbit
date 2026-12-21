import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../shared/services/prisma.service';
import { AuditLogRecordInput, AuditMetaResponse } from './audit-logs.types';
import {
  ExportAuditLogsDto,
  QueryAuditLogsDto,
} from './dto/query-audit-logs.dto';

const EXPORT_COLUMNS = [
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
] as const;

const EXPORT_COLUMN_WIDTHS = [
  24, 24, 30, 24, 20, 16, 10, 44, 38, 12, 10, 18, 14, 48,
];

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Append an audit log entry. Failures are logged and swallowed so that
   * audit recording never breaks the request being audited.
   */
  async record(input: AuditLogRecordInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          actorName: input.actorName ?? null,
          actorEmail: input.actorEmail ?? null,
          actorRoles: Array.from(
            new Set((input.actorRoles ?? []).filter(Boolean)),
          ),
          action: input.action,
          module: input.module,
          method: input.method,
          path: input.path,
          routePattern: input.routePattern ?? null,
          entityId: input.entityId ?? null,
          statusCode: input.statusCode,
          success: input.success,
          errorMessage: input.errorMessage ?? null,
          requestPayload:
            input.requestPayload === null || input.requestPayload === undefined
              ? undefined
              : (input.requestPayload as Prisma.InputJsonValue),
          queryParams:
            input.queryParams === null || input.queryParams === undefined
              ? undefined
              : (input.queryParams as Prisma.InputJsonValue),
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          durationMs: input.durationMs ?? null,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : undefined;
      this.logger.error(`Failed to record audit log: ${message}`, stack);
    }
  }

  buildWhere(query: QueryAuditLogsDto): Prisma.AuditLogWhereInput {
    const where: Prisma.AuditLogWhereInput = {};

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { actorName: { contains: search, mode: 'insensitive' } },
        { actorEmail: { contains: search, mode: 'insensitive' } },
        { path: { contains: search, mode: 'insensitive' } },
        { module: { contains: search, mode: 'insensitive' } },
        { action: { contains: search, mode: 'insensitive' } },
        { entityId: { contains: search, mode: 'insensitive' } },
        { errorMessage: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (query.actorId) where.actorId = query.actorId;
    if (query.module) where.module = query.module;
    if (query.action) where.action = query.action;
    if (query.method) where.method = query.method.toUpperCase();

    if (query.status === 'success') {
      where.success = true;
    } else if (query.status === 'denied') {
      where.statusCode = { in: [401, 403] };
    } else if (query.status === 'failed') {
      where.success = false;
    }

    const createdAt: Prisma.DateTimeFilter = {};
    if (query.dateFrom) {
      const from = new Date(query.dateFrom);
      if (!Number.isNaN(from.getTime())) {
        createdAt.gte = from;
      }
    }
    if (query.dateTo) {
      const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo);
      const to = dateOnly
        ? new Date(`${query.dateTo}T23:59:59.999Z`)
        : new Date(query.dateTo);
      if (!Number.isNaN(to.getTime())) {
        createdAt.lte = to;
      }
    }
    if (Object.keys(createdAt).length > 0) {
      where.createdAt = createdAt;
    }

    return where;
  }

  async findAll(query: QueryAuditLogsDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const where = this.buildWhere(query);

    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(id: string) {
    const log = await this.prisma.auditLog.findUnique({ where: { id } });
    if (!log) {
      throw new NotFoundException('Log aktivitas tidak ditemukan');
    }
    return log;
  }

  async getFilterMeta(): Promise<AuditMetaResponse> {
    const [moduleRows, actionRows, actorRows] = await Promise.all([
      this.prisma.auditLog.findMany({
        distinct: ['module'],
        select: { module: true },
        orderBy: { module: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        where: { actorId: { not: null } },
        distinct: ['actorId'],
        select: { actorId: true, actorName: true, actorEmail: true },
        orderBy: { actorName: 'asc' },
      }),
    ]);

    const modules = Array.from(
      new Set(
        moduleRows
          .map((row) => row.module)
          .filter((value): value is string => Boolean(value)),
      ),
    ).sort();

    const actions = Array.from(
      new Set(
        actionRows
          .map((row) => row.action)
          .filter((value): value is string => Boolean(value)),
      ),
    ).sort();

    const actorMap = new Map<
      string,
      { id: string; name: string; email: string | null }
    >();
    for (const row of actorRows) {
      if (!row.actorId || actorMap.has(row.actorId)) continue;
      actorMap.set(row.actorId, {
        id: row.actorId,
        name: row.actorName ?? '',
        email: row.actorEmail ?? null,
      });
    }
    const actors = Array.from(actorMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    return { modules, actions, actors };
  }

  async exportLogs(
    query: ExportAuditLogsDto,
  ): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    const logs = await this.prisma.auditLog.findMany({
      where: this.buildWhere(query),
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });

    const dateStamp = new Date().toISOString().slice(0, 10);

    if (query.format === 'csv') {
      const lines = [EXPORT_COLUMNS.join(',')];
      for (const log of logs) {
        const row = this.toExportRow(log);
        lines.push(
          row.map((value) => this.escapeCsv(this.csvValue(value))).join(','),
        );
      }
      const csv = `\uFEFF${lines.join('\r\n')}`;
      return {
        buffer: Buffer.from(csv, 'utf-8'),
        contentType: 'text/csv; charset=utf-8',
        filename: `activity-logs-${dateStamp}.csv`,
      };
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Audit Logs');
    worksheet.columns = EXPORT_COLUMNS.map((header, index) => ({
      header,
      key: `col${index}`,
      width: EXPORT_COLUMN_WIDTHS[index],
    }));
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.eachCell((cell) => {
      cell.font = { bold: true };
    });

    for (const log of logs) {
      worksheet.addRow(this.toExportRow(log));
    }

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return {
      buffer,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: `activity-logs-${dateStamp}.xlsx`,
    };
  }

  private toExportRow(log: {
    createdAt: Date;
    actorName: string | null;
    actorEmail: string | null;
    actorRoles: string[];
    module: string;
    action: string;
    method: string;
    path: string;
    entityId: string | null;
    statusCode: number;
    success: boolean;
    ipAddress: string | null;
    durationMs: number | null;
    errorMessage: string | null;
  }): (string | number | boolean)[] {
    return [
      log.createdAt instanceof Date
        ? log.createdAt.toISOString()
        : new Date(log.createdAt).toISOString(),
      log.actorName ?? '',
      log.actorEmail ?? '',
      Array.isArray(log.actorRoles) ? log.actorRoles.join(', ') : '',
      log.module,
      log.action,
      log.method,
      log.path,
      log.entityId ?? '',
      log.statusCode,
      log.success,
      log.ipAddress ?? '',
      log.durationMs ?? '',
      log.errorMessage ?? '',
    ];
  }

  private csvValue(value: string | number | boolean): string {
    if (value === null || value === undefined) return '';
    return String(value);
  }

  private escapeCsv(value: string): string {
    if (
      value.includes(',') ||
      value.includes('"') ||
      value.includes('\n') ||
      value.includes('\r')
    ) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }
}
