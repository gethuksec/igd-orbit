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
  UseGuards,
  Request,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { StockOpnameService } from './stock-opname.service';
import { StartOpnameDto } from './dto/start-opname.dto';
import { RecordCountDto } from './dto/record-count.dto';
import { AddOpnameItemDto } from './dto/add-opname-item.dto';
import { AddAssignmentDto } from './dto/add-assignment.dto';
import { RemoveAssignmentDto } from './dto/remove-assignment.dto';
import { LogExceptionDto } from './dto/log-exception.dto';
import { UpsertApproverSettingDto } from './dto/upsert-approver-setting.dto';

@Controller('inventory/opname')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StockOpnameController {
  constructor(private readonly opnameService: StockOpnameService) {}

  @Post()
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async startOpname(@Body() dto: StartOpnameDto, @Request() req: any) {
    resolveBranchFilter(req, dto.branchId);
    return this.opnameService.startOpname(dto, req.user.id, req);
  }

  @Get()
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async findAll(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const filter = resolveBranchFilter(req, branchId);
    const scopedBranchId = filter.branchId ?? (filter.all ? branchId : undefined);
    const scopedBranchIds = filter.all ? undefined : filter.branchIds;
    // IGDERP-234 (OP2): blind list rows for counters.
    return this.opnameService.findAll(
      scopedBranchId,
      status,
      scopedBranchIds,
      { roles: req.user.roles, permissions: req.user.permissions },
      startDate,
      endDate,
    );
  }

  @Get('code/:code')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async findByCode(@Param('code') code: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.findByCode(
      code,
      { roles: req.user.roles, permissions: req.user.permissions },
      req,
    );
  }

  // IGDERP-236 (OP4): single-segment statics must stay above ':id' or Express
  // matches them as an id. (Same reason 'code/:code' lives up here.)
  /** Approver setting (Administrator → General). */
  @Get('approver-setting')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async getApproverSetting(@Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.getApproverSetting();
  }

  /** Update the approver setting (global role or per-outlet person). */
  @Put('approver-setting')
  @Permissions('inventory.opname.approve')
  async upsertApproverSetting(@Body() dto: UpsertApproverSettingDto, @Request() req: any) {
    resolveBranchFilter(req, dto.outletId ?? undefined);
    return this.opnameService.upsertApproverSetting(dto, req.user.id);
  }

  /** Approver candidates for an outlet (start-form prefill). */
  @Get('approver-candidates')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async getApproverCandidates(@Query('outletId') outletId: string, @Request() req: any) {
    resolveBranchFilter(req, outletId);
    return this.opnameService.getApproverCandidates(outletId);
  }

  /** IGDERP-234 (OP2): counter-facing count view (scoped + blind). */
  @Get(':id/count-view')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async getCountView(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.getCountView(id, req.user, req);
  }

  /** IGDERP-234 (OP2): resolve a scanned barcode/SKU (identity only). */
  @Get(':id/resolve')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async resolveBarcode(
    @Param('id') id: string,
    @Query('barcode') barcode: string,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    return this.opnameService.resolveBarcode(id, barcode, req.user, req);
  }

  /** IGDERP-234 (OP2): session progress — who counted what. */
  @Get(':id/progress')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async getProgress(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.getProgress(id, req);
  }

  /** IGDERP-234 (OP2): assignment roster. */
  @Get(':id/assignments')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async listAssignments(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.listAssignments(id, req);
  }

  /** IGDERP-234 (OP2): assign a counter to categories (addable mid-session). */
  @Post(':id/assignments')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async addAssignments(@Param('id') id: string, @Body() dto: AddAssignmentDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.addAssignments(id, dto, req);
  }

  /** IGDERP-260: remove a member row (counts/scans stay). */
  @Delete(':id/assignments')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async removeAssignment(@Param('id') id: string, @Body() dto: RemoveAssignmentDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.removeAssignment(id, dto.userId, dto.categoryId, req);
  }

  /** IGDERP-234 (OP2): unknown-barcode exception log. */
  @Get(':id/exceptions')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async listExceptions(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.listExceptions(id, req);
  }

  /** IGDERP-234 (OP2): log an unknown-barcode scan (never a count line). */
  @Post(':id/exceptions')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async logException(@Param('id') id: string, @Body() dto: LogExceptionDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.logException(id, dto.barcode, req.user.id, req);
  }

  /** IGDERP-235 (OP3): variance review (selisih-first for the C2 layout). */
  @Get(':id/review')
  @Permissions('inventory.opname.approve')
  async getReview(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.getReview(
      id,
      { roles: req.user.roles, permissions: req.user.permissions },
      req,
    );
  }

  @Get(':id')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    // IGDERP-234 (OP2): blind detail for counters.
    return this.opnameService.findById(
      id,
      { roles: req.user.roles, permissions: req.user.permissions },
      req,
    );
  }

  /** IGDERP-177: result document download (.xlsx). */
  @Get(':id/export')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async exportOpname(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    resolveBranchFilter(req);
    const { buffer, filename } = await this.opnameService.exportOpname(id, req);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  /** Draft model: add a product to the ongoing opname. */
  @Post(':id/items/add')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async addItem(@Param('id') id: string, @Body() dto: AddOpnameItemDto, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.addItem(id, dto.productId, req.user, req);
  }

  /** Draft model: remove a row from the ongoing opname (IGDERP-175: item id). */
  @Delete(':id/items/:itemId')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async removeItem(@Param('id') id: string, @Param('itemId') itemId: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.removeItem(id, itemId, req.user, req);
  }

  @Post(':id/items')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async recordCount(
    @Param('id') id: string,
    @Body() dto: RecordCountDto,
    @Request() req: any,
  ) {
    resolveBranchFilter(req);
    return this.opnameService.recordCount(
      id,
      dto,
      req.user.id,
      req.user.roles,
      req.user.permissions,
      req,
    );
  }

  @Post(':id/cancel')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async cancelOpname(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.cancelOpname(id, req.user.id, req);
  }

  @Post(':id/complete')
  @Permissions('inventory.opname.create', 'inventory.opname.approve')
  async completeOpname(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.completeOpname(id, req.user.id, req);
  }

  @Post(':id/approve')
  @Permissions('inventory.opname.approve')
  async approveOpname(@Param('id') id: string, @Request() req: any, @Body() body?: { note?: string }) {
    resolveBranchFilter(req);
    // IGDERP-236 (OP4): assigned-approver enforcement happens in the service (403).
    return this.opnameService.approveOpname(
      id,
      req.user.id,
      req.user.roles,
      body?.note,
      req,
    );
  }

  /** IGDERP-236 (OP4): approval history (append-only). */
  @Get(':id/approvals')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async listApprovals(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.listApprovals(id, req);
  }

  /** IGDERP-236 (OP4): correction history (append-only). */
  @Get(':id/corrections')
  @Permissions('inventory.opname.view', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.*.view')
  async listCorrections(@Param('id') id: string, @Request() req: any) {
    resolveBranchFilter(req);
    return this.opnameService.listCorrections(id, req);
  }
}
