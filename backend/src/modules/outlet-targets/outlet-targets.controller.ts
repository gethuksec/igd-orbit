import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Query,
  Request,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request as ExpressRequest, Response } from 'express';
import { assertBranchAllowed, resolveBranchFilter } from '../../common/branch-access.util';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { OutletTargetsIoService } from './outlet-targets-io.service';
import type { ImportPreviewResult } from './outlet-targets-io.service';
import { OutletTargetsReportService } from './outlet-targets-report.service';
import {
  ImportConfirmDto,
  ImportTemplateQueryDto,
  OutletTargetReportQueryDto,
  UpsertOutletTargetsDto,
} from './dto/outlet-targets.dto';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { memoryStorage } = require('multer');

const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Controller('outlet-targets')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OutletTargetsController {
  constructor(
    private readonly reportService: OutletTargetsReportService,
    private readonly ioService: OutletTargetsIoService,
  ) {}

  @Get('report')
  @Permissions('report.outlet.view', 'report.*.view')
  async getReport(
    @Request() req: ExpressRequest & { user: any },
    @Query() query: OutletTargetReportQueryDto,
  ) {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    return this.reportService.getReport(branchFilter, query);
  }

  @Get('report/export')
  @Permissions('report.outlet.view', 'report.*.view')
  async exportReport(
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
    @Query() query: OutletTargetReportQueryDto,
  ): Promise<void> {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    const report = await this.reportService.getReport(branchFilter, query);
    const { buffer, filename } = await this.ioService.exportReport(report);
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }

  @Put('targets')
  @Permissions('report.outlet.manage')
  async upsertTargets(
    @Request() req: ExpressRequest & { user: any },
    @Body() dto: UpsertOutletTargetsDto,
  ) {
    assertBranchAllowed(req, dto.branchId);
    return this.ioService.upsertTargets(
      dto,
      req.user?.id ?? req.user?.userId,
    );
  }

  @Get('import/template')
  @Permissions('report.outlet.manage')
  async downloadTemplate(
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
    @Query() query: ImportTemplateQueryDto,
  ): Promise<void> {
    assertBranchAllowed(req, query.branchId);
    const { buffer, filename } = await this.ioService.generateTemplate(
      query.branchId,
      Number(query.year),
    );
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }

  @Post('import/preview')
  @Permissions('report.outlet.manage')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  @HttpCode(HttpStatus.OK)
  async previewImport(
    @Request() req: ExpressRequest & { user: any },
    @UploadedFile() file: any,
    @Body() body: { branchId?: string; year?: string | number },
  ): Promise<ImportPreviewResult> {
    if (!file?.buffer) {
      throw new BadRequestException('File Excel wajib diunggah');
    }
    const branchId = body?.branchId;
    if (!branchId) {
      throw new BadRequestException('branchId wajib diisi');
    }
    const year = Number(body?.year);
    if (!Number.isInteger(year)) {
      throw new BadRequestException('Tahun tidak valid');
    }
    assertBranchAllowed(req, branchId);
    return this.ioService.previewImport(file.buffer, branchId, year);
  }

  @Post('import/confirm')
  @Permissions('report.outlet.manage')
  @HttpCode(HttpStatus.OK)
  async confirmImport(
    @Request() req: ExpressRequest & { user: any },
    @Body() dto: ImportConfirmDto,
  ) {
    assertBranchAllowed(req, dto.branchId);
    return this.ioService.confirmImport(
      dto,
      req.user?.id ?? req.user?.userId,
    );
  }
}
