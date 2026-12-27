import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { JournalEntriesService } from './services/journal-entries.service';
import { CreateJournalEntryDto } from './dto/create-journal-entry.dto';
import { UpdateJournalEntryDto } from './dto/update-journal-entry.dto';
import { ReverseJournalEntryDto } from './dto/reverse-journal-entry.dto';

@Controller('journal-entries')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class JournalEntriesController {
  constructor(private readonly journalEntriesService: JournalEntriesService) {}

  /**
   * Create manual journal entry
   * POST /api/v1/journal-entries
   * Permissions: SUPERADMIN, OWNER, SPV-FO, AO
   */
  @Post()
  @Permissions('finance.journal.create')
  async create(@Body() dto: CreateJournalEntryDto, @Request() req: any) {
    return this.journalEntriesService.create(dto, req.user.id);
  }

  /**
   * List journal entries
   * GET /api/v1/journal-entries
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO
   */
  @Get()
  @Permissions('finance.journal.view', 'finance.journal.create', 'finance.*.view')
  async findAll(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('status') status?: string,
    @Query('entryType') entryType?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.journalEntriesService.findAll({
      startDate,
      endDate,
      status,
      entryType,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /**
   * Get journal entry detail
   * GET /api/v1/journal-entries/:id
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO
   */
  @Get(':id')
  @Permissions('finance.journal.view', 'finance.journal.create', 'finance.*.view')
  async findById(@Param('id') id: string) {
    return this.journalEntriesService.findById(id);
  }

  /**
   * Update journal entry (only if draft)
   * PUT /api/v1/journal-entries/:id
   * Permissions: SUPERADMIN, OWNER, SPV-FO, AO
   */
  @Put(':id')
  @Permissions('finance.journal.create')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateJournalEntryDto,
    @Request() req: any,
  ) {
    return this.journalEntriesService.update(id, dto, req.user.id);
  }

  /**
   * Delete journal entry (only if draft)
   * DELETE /api/v1/journal-entries/:id
   * Permissions: SUPERADMIN, OWNER, SPV-FO, AO
   */
  @Delete(':id')
  @Permissions('finance.journal.create')
  async delete(@Param('id') id: string) {
    return this.journalEntriesService.delete(id);
  }

  /**
   * Post journal entry to ledger
   * POST /api/v1/journal-entries/:id/post
   * Permissions: SUPERADMIN, OWNER, SPV-FO
   */
  @Post(':id/post')
  @Permissions('finance.journal.create')
  async post(@Param('id') id: string, @Request() req: any) {
    return this.journalEntriesService.post(id, req.user.id);
  }

  /**
   * Reverse journal entry
   * POST /api/v1/journal-entries/:id/reverse
   * Permissions: SUPERADMIN, OWNER, SPV-FO
   */
  @Post(':id/reverse')
  @Permissions('finance.journal.create')
  async reverse(
    @Param('id') id: string,
    @Body() dto: ReverseJournalEntryDto,
    @Request() req: any,
  ) {
    return this.journalEntriesService.reverse(id, dto, req.user.id);
  }
}

