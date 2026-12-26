import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { CreateCashTransferDto } from './dto/create-cash-transfer.dto';
import { ReverseJournalEntryDto } from './dto/reverse-journal-entry.dto';
import { CashTransfersService } from './services/cash-transfers.service';

@Controller('cash-transfers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CashTransfersController {
  constructor(private readonly cashTransfersService: CashTransfersService) {}

  @Get()
  @Permissions(
    'finance.cash_transfer.view',
    'finance.cash_transfer.create',
    'finance.journal.view',
    'finance.journal.create',
    'finance.*.view',
  )
  async findAll(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.cashTransfersService.findAll({
      startDate,
      endDate,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post()
  @Permissions('finance.cash_transfer.create', 'finance.journal.create')
  async create(@Body() dto: CreateCashTransferDto, @Request() req: any) {
    return this.cashTransfersService.create(dto, req.user?.id);
  }

  @Post(':id/reverse')
  @Permissions('finance.cash_transfer.create', 'finance.journal.create')
  async reverse(
    @Param('id') id: string,
    @Body() dto: ReverseJournalEntryDto,
    @Request() req: any,
  ) {
    return this.cashTransfersService.reverse(id, dto, req.user?.id);
  }
}
