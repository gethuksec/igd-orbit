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
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { FINANCE_ROLES } from './constants/coa-chart.constant';
import { CreateCashTransferDto } from './dto/create-cash-transfer.dto';
import { ReverseJournalEntryDto } from './dto/reverse-journal-entry.dto';
import { CashTransfersService } from './services/cash-transfers.service';

@Controller('cash-transfers')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CashTransfersController {
  constructor(private readonly cashTransfersService: CashTransfersService) {}

  @Get()
  @Roles(...FINANCE_ROLES.VIEW)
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
  @Roles(...FINANCE_ROLES.MANAGE)
  async create(@Body() dto: CreateCashTransferDto, @Request() req: any) {
    return this.cashTransfersService.create(dto, req.user?.id);
  }

  @Post(':id/reverse')
  @Roles(...FINANCE_ROLES.MANAGE)
  async reverse(
    @Param('id') id: string,
    @Body() dto: ReverseJournalEntryDto,
    @Request() req: any,
  ) {
    return this.cashTransfersService.reverse(id, dto, req.user?.id);
  }
}
