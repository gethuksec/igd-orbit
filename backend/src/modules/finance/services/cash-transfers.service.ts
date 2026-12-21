import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreateCashTransferDto } from '../dto/create-cash-transfer.dto';
import { ReverseJournalEntryDto } from '../dto/reverse-journal-entry.dto';
import { JournalEntriesService } from './journal-entries.service';

@Injectable()
export class CashTransfersService {
  constructor(
    private prisma: PrismaService,
    private journalEntriesService: JournalEntriesService,
  ) {}

  /**
   * Generate transfer number: TRF-YYYYMMDD-XXXXXX
   */
  private generateTransferNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `TRF-${dateStr}-${random}`;
  }

  private assertValidTransferAccount(account: any, label: string): void {
    if (!account) {
      throw new NotFoundException(`Akun ${label} tidak ditemukan`);
    }
    if (account.isActive !== true) {
      throw new BadRequestException(`Akun ${label} tidak aktif`);
    }
    if (account.isHeader !== false) {
      throw new BadRequestException(
        `Akun ${label} tidak boleh berupa akun header`,
      );
    }
    const code = String(account.code ?? '');
    const isCashOrBank =
      account.accountSubType === 'Kas/Bank' ||
      code.startsWith('1101') ||
      code.startsWith('1102');
    if (account.accountType !== 'ASSET' || !isCashOrBank) {
      throw new BadRequestException(
        `Akun ${label} harus berupa akun ASSET Kas/Bank`,
      );
    }
  }

  private getLineAmount(line: any, side: 'debit' | 'credit'): number {
    if (!line) return 0;
    const raw =
      side === 'debit'
        ? (line.debit_amount ?? line.debitAmount)
        : (line.credit_amount ?? line.creditAmount);
    if (typeof raw === 'number') return raw;
    if (raw && typeof raw.toNumber === 'function') return raw.toNumber();
    const value = Number(raw ?? 0);
    return Number.isFinite(value) ? value : 0;
  }

  private normalizeTransfer(entry: any) {
    const lines: any[] = entry?.lines ?? [];
    const debitLine =
      lines.find((line) => this.getLineAmount(line, 'debit') > 0) ?? lines[0];
    const creditLine =
      lines.find((line) => this.getLineAmount(line, 'credit') > 0) ?? lines[1];
    const amount =
      this.getLineAmount(debitLine, 'debit') ||
      this.getLineAmount(creditLine, 'credit');
    const toAccount = debitLine?.account;
    const fromAccount = creditLine?.account;
    const accountShape = (account: any) =>
      account
        ? { id: account.id, code: account.code, name: account.name }
        : null;

    return {
      id: entry.id,
      entryNumber: entry.entryNumber,
      transferDate: entry.entryDate,
      fromAccount: accountShape(fromAccount),
      toAccount: accountShape(toAccount),
      amount,
      description: entry.description,
      notes: entry.notes,
      status: entry.status,
      journalEntryId: entry.id,
      createdAt: entry.createdAt,
    };
  }

  async create(dto: CreateCashTransferDto, userId: string) {
    if (dto.from_account_id === dto.to_account_id) {
      throw new BadRequestException(
        'Akun sumber dan tujuan tidak boleh sama',
      );
    }

    const [fromAccount, toAccount] = await Promise.all([
      this.prisma.chartOfAccount.findUnique({
        where: { id: dto.from_account_id },
      }),
      this.prisma.chartOfAccount.findUnique({
        where: { id: dto.to_account_id },
      }),
    ]);

    this.assertValidTransferAccount(fromAccount, 'sumber');
    this.assertValidTransferAccount(toAccount, 'tujuan');

    const entryNumber = this.generateTransferNumber();
    const created = await this.journalEntriesService.create(
      {
        entry_number: entryNumber,
        entry_date: dto.transfer_date,
        entry_type: 'auto',
        description: dto.description,
        reference_type: 'cash_transfer',
        notes: dto.notes,
        lines: [
          {
            account_id: dto.to_account_id,
            debit_amount: dto.amount,
            credit_amount: 0,
            line_description: dto.description,
            branch_id: dto.branch_id,
          },
          {
            account_id: dto.from_account_id,
            debit_amount: 0,
            credit_amount: dto.amount,
            line_description: dto.description,
            branch_id: dto.branch_id,
          },
        ],
      },
      userId,
    );

    const posted = await this.journalEntriesService.post(created.id, userId);
    return this.normalizeTransfer(posted ?? created);
  }

  async findAll(query: {
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      referenceType: 'cash_transfer',
    };

    if (query.startDate || query.endDate) {
      where.entryDate = {};
      if (query.startDate) {
        where.entryDate.gte = new Date(query.startDate);
      }
      if (query.endDate) {
        where.entryDate.lte = new Date(query.endDate);
      }
    }

    if (query.search) {
      const term = query.search;
      where.OR = [
        { entryNumber: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [entries, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: {
          lines: {
            include: {
              account: true,
            },
          },
        },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    return {
      data: entries.map((entry: any) => this.normalizeTransfer(entry)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async reverse(id: string, dto: ReverseJournalEntryDto, userId: string) {
    const entry = await this.prisma.journalEntry.findUnique({
      where: { id },
    });

    if (!entry) {
      throw new NotFoundException('Cash transfer not found');
    }
    if (entry.referenceType !== 'cash_transfer') {
      throw new BadRequestException('Journal entry is not a cash transfer');
    }

    return this.journalEntriesService.reverse(id, dto, userId);
  }
}
