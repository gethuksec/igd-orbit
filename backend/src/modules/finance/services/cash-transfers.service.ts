import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../shared/services/prisma.service';
import { StorageService } from '../../../shared/services/storage.service';
import { FileTokenService } from '../../../shared/services/file-token.service';
import { assertFileMagic } from '../../../shared/utils/file-magic';
import {
  assertBranchAllowed,
  BranchFilter,
  toPrismaBranchWhere,
} from '../../../common/branch-access.util';
import { CreateCashTransferDto } from '../dto/create-cash-transfer.dto';
import { ReverseJournalEntryDto } from '../dto/reverse-journal-entry.dto';
import { JournalEntriesService } from './journal-entries.service';
import { CoaBalancesService } from './coa-balances.service';

const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;
const ATTACHMENT_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

@Injectable()
export class CashTransfersService {
  constructor(
    private prisma: PrismaService,
    private journalEntriesService: JournalEntriesService,
    private coaBalancesService: CoaBalancesService = new CoaBalancesService(
      prisma,
    ),
    private storage: StorageService = new StorageService(),
    private fileTokens: FileTokenService = new FileTokenService(),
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

  private toNullableNumber(value: any): number | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return value;
    if (typeof value?.toNumber === 'function') return value.toNumber();
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private getLineBalance(
    line: any,
    key: 'balanceBefore' | 'balanceAfter',
  ): number | null {
    if (!line) return null;
    const snakeKey = key === 'balanceBefore' ? 'balance_before' : 'balance_after';
    return this.toNullableNumber(line[key] ?? line[snakeKey]);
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
    const attachmentPath = entry?.attachmentPath ?? null;

    return {
      id: entry.id,
      entryNumber: entry.entryNumber,
      transferDate: entry.entryDate,
      fromAccount: accountShape(fromAccount),
      toAccount: accountShape(toAccount),
      amount,
      fromBalanceBefore: this.getLineBalance(creditLine, 'balanceBefore'),
      fromBalanceAfter: this.getLineBalance(creditLine, 'balanceAfter'),
      toBalanceBefore: this.getLineBalance(debitLine, 'balanceBefore'),
      toBalanceAfter: this.getLineBalance(debitLine, 'balanceAfter'),
      description: entry.description,
      notes: entry.notes,
      status: entry.status,
      journalEntryId: entry.id,
      createdAt: entry.createdAt,
      attachmentFileName: entry?.attachmentFileName ?? null,
      attachmentMimeType: entry?.attachmentMimeType ?? null,
      attachmentContentUrl: attachmentPath
        ? this.fileTokens.contentUrl('cash-transfer', entry.id)
        : null,
    };
  }

  async getBalancePreview(
    accountId: string,
    asOfDate: string,
    branchFilter?: string | BranchFilter,
  ) {
    const normalizedAccountId = accountId?.trim();
    if (!normalizedAccountId) {
      throw new BadRequestException('accountId wajib diisi');
    }
    const normalizedDate = asOfDate?.trim();
    if (!normalizedDate) {
      throw new BadRequestException('asOfDate wajib diisi');
    }
    const parsedDate = new Date(normalizedDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new BadRequestException('asOfDate tidak valid');
    }

    const account = await this.prisma.chartOfAccount.findUnique({
      where: { id: normalizedAccountId },
    });
    if (!account) {
      throw new NotFoundException('Akun tidak ditemukan');
    }

    const balance = await this.coaBalancesService.getAccountBalanceAtDate(
      normalizedAccountId,
      parsedDate,
      branchFilter,
    );
    const branchId =
      typeof branchFilter === 'string'
        ? branchFilter
        : branchFilter?.branchId ?? null;

    return {
      accountId: normalizedAccountId,
      asOfDate: normalizedDate,
      branchId,
      balance,
    };
  }

  async create(
    dto: CreateCashTransferDto,
    userId: string,
    fallbackBranchId?: string,
  ) {
    if (dto.from_account_id === dto.to_account_id) {
      throw new BadRequestException(
        'Akun sumber dan tujuan tidak boleh sama',
      );
    }

    const branchId =
      dto.branch_id?.trim() || fallbackBranchId?.trim() || undefined;

    return this.prisma.$transaction(async (tx) => {
      const [fromAccount, toAccount] = await Promise.all([
        tx.chartOfAccount.findUnique({
          where: { id: dto.from_account_id },
        }),
        tx.chartOfAccount.findUnique({
          where: { id: dto.to_account_id },
        }),
      ]);

      this.assertValidTransferAccount(fromAccount, 'sumber');
      this.assertValidTransferAccount(toAccount, 'tujuan');

      const asOfDate = new Date(dto.transfer_date);
      if (Number.isNaN(asOfDate.getTime())) {
        throw new BadRequestException('Tanggal transfer tidak valid');
      }

      const [fromBeforeRaw, toBeforeRaw] = await Promise.all([
        this.coaBalancesService.getAccountBalanceAtDate(
          dto.from_account_id,
          asOfDate,
          branchId,
          tx,
        ),
        this.coaBalancesService.getAccountBalanceAtDate(
          dto.to_account_id,
          asOfDate,
          branchId,
          tx,
        ),
      ]);

      const amountDecimal = new Decimal(dto.amount);
      const fromBefore = new Decimal(fromBeforeRaw);
      const toBefore = new Decimal(toBeforeRaw);
      const fromAfter = fromBefore.minus(amountDecimal);
      const toAfter = toBefore.plus(amountDecimal);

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
              branch_id: branchId,
              balance_before: toBefore.toNumber(),
              balance_after: toAfter.toNumber(),
            },
            {
              account_id: dto.from_account_id,
              debit_amount: 0,
              credit_amount: dto.amount,
              line_description: dto.description,
              branch_id: branchId,
              balance_before: fromBefore.toNumber(),
              balance_after: fromAfter.toNumber(),
            },
          ] as any,
        },
        userId,
        tx,
      );

      const posted = await this.journalEntriesService.post(
        created.id,
        userId,
        tx,
      );
      return this.normalizeTransfer(posted ?? created);
    });
  }

  private resolveBranchWhere(
    branchFilter?: BranchFilter | string,
  ): string | { in: string[] } | undefined {
    if (!branchFilter) return undefined;
    if (typeof branchFilter === 'string') {
      return branchFilter && branchFilter !== 'all' ? branchFilter : undefined;
    }
    return toPrismaBranchWhere(branchFilter);
  }

  async findAll(query: {
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: number;
    limit?: number;
    branchFilter?: BranchFilter | string;
  }) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      referenceType: 'cash_transfer',
    };

    const branchWhere = this.resolveBranchWhere(query.branchFilter);
    if (branchWhere !== undefined) {
      where.lines = { some: { branchId: branchWhere } };
    }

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
        {
          lines: {
            some: {
              account: { name: { contains: term, mode: 'insensitive' } },
            },
          },
        },
        {
          lines: {
            some: {
              account: { code: { contains: term, mode: 'insensitive' } },
            },
          },
        },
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

  private async findTransferEntry(id: string, includeLines = false) {
    const entry: any = await this.prisma.journalEntry.findUnique({
      where: { id },
      ...(includeLines
        ? { include: { lines: { select: { branchId: true } } } }
        : {}),
    });

    if (!entry) {
      throw new NotFoundException('Cash transfer not found');
    }
    if (entry.referenceType !== 'cash_transfer') {
      throw new BadRequestException('Journal entry is not a cash transfer');
    }
    return entry;
  }

  async assertTransferBranchAccess(
    id: string,
    req: { user?: any },
  ): Promise<void> {
    const entry = await this.findTransferEntry(id, true);
    const entryBranchId = (entry.lines ?? []).find(
      (line: any) =>
        typeof line?.branchId === 'string' && line.branchId.trim().length > 0,
    )?.branchId;
    assertBranchAllowed(req, entryBranchId);
  }

  async uploadAttachment(
    id: string,
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
  ) {
    const entry = await this.findTransferEntry(id);
    if (entry.status === 'reversed') {
      throw new BadRequestException(
        'Dokumen transfer tidak dapat diubah karena jurnal sudah di-reverse',
      );
    }
    if (!file || !file.buffer) {
      throw new BadRequestException('Attachment file is required');
    }
    if ((file.size ?? file.buffer.length) > MAX_ATTACHMENT_SIZE) {
      throw new BadRequestException('Attachment file must be 5MB or smaller');
    }
    const ext = ATTACHMENT_EXTENSIONS[file.mimetype];
    if (!ext) {
      throw new BadRequestException('Attachment must be JPEG, PNG, or PDF');
    }
    assertFileMagic(
      file.buffer,
      file.mimetype,
      file.originalname || 'attachment',
    );

    const filename = `${id}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.${ext}`;
    const storedPath = this.storage.save(
      'cash-transfer-docs',
      filename,
      file.buffer,
    );

    const updated: any = await this.prisma.journalEntry.update({
      where: { id },
      data: {
        attachmentPath: storedPath,
        attachmentFileName: file.originalname || filename,
        attachmentMimeType: file.mimetype,
      } as any,
      include: {
        lines: {
          include: {
            account: true,
          },
        },
      },
    });

    if (entry.attachmentPath && entry.attachmentPath !== storedPath) {
      try {
        this.storage.remove(entry.attachmentPath);
      } catch {
        // best-effort cleanup only
      }
    }

    return this.normalizeTransfer(updated);
  }

  async deleteAttachment(id: string) {
    const entry = await this.findTransferEntry(id);
    if (entry.status === 'reversed') {
      throw new BadRequestException(
        'Dokumen transfer tidak dapat dihapus karena jurnal sudah di-reverse',
      );
    }
    const previousPath = entry.attachmentPath ?? null;

    const updated: any = await this.prisma.journalEntry.update({
      where: { id },
      data: {
        attachmentPath: null,
        attachmentFileName: null,
        attachmentMimeType: null,
      } as any,
      include: {
        lines: {
          include: {
            account: true,
          },
        },
      },
    });

    if (previousPath) {
      try {
        this.storage.remove(previousPath);
      } catch {
        // best-effort cleanup only
      }
    }

    return this.normalizeTransfer(updated);
  }

  async reverse(id: string, dto: ReverseJournalEntryDto, userId: string) {
    await this.findTransferEntry(id);

    return this.journalEntriesService.reverse(id, dto, userId);
  }
}
