import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Res,
  Request,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ContractsService } from './services/contracts.service';
import { ContractsImportService } from './services/contracts-import.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { CreateContractDto } from './dto/create-contract.dto';
import { UpdateContractDto } from './dto/update-contract.dto';
import { IntakeContractDto } from './dto/intake-contract.dto';

interface ExpressRequest extends Request {
  user: {
    id: string;
    roles: string[];
    branchIds?: string[] | null;
    permissions?: string[];
  };
}

const CONTRACT_PERMISSIONS = [
  'hr.contract.view',
  'hr.employee.view',
  'hr.employee.create',
  'hr.employee.edit',
  'hr.*.view',
] as const;

/**
 * Contracts Controller (IGDERP-270)
 * Contract master + stage chain + single HR intake.
 */
@Controller('contracts')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions(...CONTRACT_PERMISSIONS)
export class ContractsController {
  constructor(
    private readonly svc: ContractsService,
    private readonly importSvc: ContractsImportService,
  ) {}

  @Get()
  async findAll(
    @Request() req: ExpressRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('employeeId') employeeId?: string,
    @Query('branchId') branchId?: string,
  ) {
    const filter = resolveBranchFilter(req, branchId);
    const allowedBranchIds = filter.all
      ? undefined
      : filter.branchId
        ? [filter.branchId]
        : filter.branchIds;
    const result: any = await this.svc.findAll({
      page: page ? parseInt(page) : 1,
      limit: limit ? parseInt(limit) : 20,
      search,
      type,
      status,
      employeeId,
      ...(allowedBranchIds ? { branchIds: allowedBranchIds } : {}),
    } as any);
    if (!allowedBranchIds) return result;
    const rows = (result?.data ?? []).filter((row: any) =>
      (row?.contractBranches ?? []).some((cb: any) =>
        allowedBranchIds.includes(cb?.branchId),
      ),
    );
    if (rows.length === (result?.data ?? []).length) return result;
    const limitNum = result?.meta?.limit ?? 20;
    return {
      ...result,
      data: rows,
      meta: {
        ...(result?.meta ?? {}),
        total: rows.length,
        totalPages: Math.ceil(rows.length / limitNum),
      },
    };
  }

  // Static routes above ':id' (Express matches in registration order).
  @Get('intake-suggest')
  async intakeSuggest(@Query('positionId') positionId: string) {
    return this.svc.intakeSuggest(positionId);
  }

  @Get('employee/:employeeId/chain')
  async chainByEmployee(@Param('employeeId') employeeId: string) {
    return this.svc.chainByEmployee(employeeId);
  }

  @Get('employee/:employeeId/tenure-anchor')
  async tenureAnchor(@Param('employeeId') employeeId: string) {
    return this.svc.tenureAnchor(employeeId);
  }

  // Static routes above ':id' (Express matches in registration order).
  @Get('import/template')
  async importTemplate(@Res() res: Response): Promise<void> {
    const buffer = await this.importSvc.buildImportTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-import-kontrak.xlsx"',
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @Post('import/dry-run')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.OK)
  async importDryRun(@UploadedFile() file: any) {
    if (!file?.buffer) throw new BadRequestException('File Excel wajib diunggah');
    return this.importSvc.dryRun(file.buffer);
  }

  @Post('import/commit')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  async importCommit(@UploadedFile() file: any, @Body() body: any) {
    if (!file?.buffer) throw new BadRequestException('File Excel wajib diunggah');
    // Chunked commit (dev2-346): multipart field `rowNumbers` (JSON array of
    // dry-run rowNumbers) limits the commit to one batch. Absent = whole file.
    return this.importSvc.commit(file.buffer, parseCommitRowNumbers(body?.rowNumbers));
  }

  @Post('intake')
  @HttpCode(HttpStatus.CREATED)
  async intake(@Body() dto: IntakeContractDto) {
    return this.svc.intake(dto);
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateContractDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateContractDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    await this.svc.remove(id);
  }
}

/**
 * Parse the multipart `rowNumbers` chunk filter (dev2-346). FormData fields
 * arrive as strings, so accept a JSON array string or a real array.
 * Returns undefined when absent/unparseable (= commit the whole file).
 */
function parseCommitRowNumbers(value: any): number[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  try {
    const arr = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(arr)) return undefined;
    const nums = arr.map((n) => Number(n)).filter((n) => Number.isFinite(n));
    return nums.length > 0 ? nums : undefined;
  } catch {
    return undefined;
  }
}
