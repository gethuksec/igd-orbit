import { Body, Controller, Get, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { LabelPrintingService } from './label-printing.service';
import { MarkLabelsPrintedDto, UpdateLabelSettingDto } from './dto/label-printing.dto';

const PRINT_PERMISSIONS = [
  'master_data.product.view',
  'inventory.stock.view',
  'admin.general.barcode.view',
] as const;
const SETTINGS_PERMISSIONS = ['admin.general.barcode.view'] as const;

@Controller('label-printing')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class LabelPrintingController {
  constructor(private readonly labelPrintingService: LabelPrintingService) {}

  @Get('settings')
  @Permissions(...SETTINGS_PERMISSIONS)
  getSettings() {
    return this.labelPrintingService.getSettings();
  }

  @Put('settings')
  @Permissions(...SETTINGS_PERMISSIONS)
  updateSettings(@Body() dto: UpdateLabelSettingDto, @Request() req: any) {
    return this.labelPrintingService.updateSettings(dto, req.user.id);
  }

  @Get('jobs')
  @Permissions(...PRINT_PERMISSIONS)
  listJobs(
    @Query('status') status?: string,
    @Query('goods_receipt_id') goodsReceiptId?: string,
    @Query('ids') ids?: string,
  ) {
    return this.labelPrintingService.listJobs({ status, goodsReceiptId, ids });
  }

  @Post('jobs/mark-printed')
  @Permissions(...PRINT_PERMISSIONS)
  markPrinted(@Body() dto: MarkLabelsPrintedDto, @Request() req: any) {
    return this.labelPrintingService.markPrinted(dto, req.user.id);
  }
}
