import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CashTransfersService } from './cash-transfers.service';

describe('CashTransfersService', () => {
  const accounts = new Map<string, any>([
    [
      'acc-cash',
      {
        id: 'acc-cash',
        code: '1101-001',
        name: 'Kas Sparepart kalisat',
        accountType: 'ASSET',
        accountSubType: 'Kas/Bank',
        isActive: true,
        isHeader: false,
      },
    ],
    [
      'acc-bank',
      {
        id: 'acc-bank',
        code: '1102-001',
        name: 'IGD Bank SPP kalisat',
        accountType: 'ASSET',
        accountSubType: 'Kas/Bank',
        isActive: true,
        isHeader: false,
      },
    ],
    [
      'acc-ar',
      {
        id: 'acc-ar',
        code: '1103-001',
        name: 'Piutang Usaha',
        accountType: 'ASSET',
        accountSubType: 'Piutang Usaha',
        isActive: true,
        isHeader: false,
      },
    ],
  ]);

  let prisma: any;
  let journalEntries: any;
  let service: CashTransfersService;

  const baseDto = (overrides: any = {}) => ({
    transfer_date: '2026-12-21',
    from_account_id: 'acc-cash',
    to_account_id: 'acc-bank',
    amount: 250000,
    description: 'Setor kas ke bank',
    notes: 'transfer note',
    ...overrides,
  });

  const buildEntry = (dto: any, overrides: any = {}) => ({
    id: 'je-1',
    entryNumber: dto.entry_number,
    entryDate: new Date(dto.entry_date),
    entryType: dto.entry_type,
    description: dto.description,
    referenceType: dto.reference_type,
    notes: dto.notes,
    status: 'draft',
    createdAt: new Date('2026-12-21T01:02:03.000Z'),
    lines: dto.lines.map((line: any, index: number) => ({
      id: `jel-${index + 1}`,
      accountId: line.account_id,
      account: accounts.get(line.account_id),
      debit_amount: line.debit_amount,
      credit_amount: line.credit_amount,
      lineDescription: line.line_description,
      branchId: line.branch_id,
    })),
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      chartOfAccount: {
        findUnique: jest.fn(async ({ where }: any) => {
          return accounts.get(where.id) ?? null;
        }),
      },
      journalEntry: {
        findUnique: jest.fn(async (): Promise<any> => null),
        findMany: jest.fn(async (): Promise<any[]> => []),
        count: jest.fn(async (): Promise<number> => 0),
      },
    };

    journalEntries = {
      create: jest.fn(async (dto: any) => buildEntry(dto)),
      post: jest.fn(async (id: string, userId: string) => {
        const created = await journalEntries.create.mock.results[0]?.value;
        return {
          ...(created ?? buildEntry(baseDto())),
          id,
          status: 'posted',
          postedBy: userId,
        };
      }),
      reverse: jest.fn(async () => ({ id: 'reversal-1', status: 'posted' })),
    };

    service = new CashTransfersService(prisma, journalEntries);
  });

  describe('create', () => {
    it('builds and posts a balanced Debit-to/Credit-from cash_transfer journal with TRF number', async () => {
      const result = await service.create(baseDto() as any, 'user-1');

      expect(journalEntries.create).toHaveBeenCalledTimes(1);
      const [dto, userId] = journalEntries.create.mock.calls[0];
      expect(userId).toBe('user-1');
      expect(dto.entry_number).toMatch(/^TRF-\d{8}-\d{6}$/);
      expect(dto.entry_type).toBe('auto');
      expect(dto.reference_type).toBe('cash_transfer');
      expect(dto.entry_date).toBe('2026-12-21');
      expect(dto.description).toBe('Setor kas ke bank');
      expect(dto.notes).toBe('transfer note');
      expect(dto.lines).toHaveLength(2);
      expect(dto.lines[0]).toMatchObject({
        account_id: 'acc-bank',
        debit_amount: 250000,
        credit_amount: 0,
      });
      expect(dto.lines[1]).toMatchObject({
        account_id: 'acc-cash',
        debit_amount: 0,
        credit_amount: 250000,
      });

      expect(journalEntries.post).toHaveBeenCalledWith('je-1', 'user-1');
      expect(result).toMatchObject({
        id: 'je-1',
        entryNumber: dto.entry_number,
        transferDate: new Date('2026-12-21'),
        fromAccount: {
          id: 'acc-cash',
          code: '1101-001',
          name: 'Kas Sparepart kalisat',
        },
        toAccount: {
          id: 'acc-bank',
          code: '1102-001',
          name: 'IGD Bank SPP kalisat',
        },
        amount: 250000,
        description: 'Setor kas ke bank',
        notes: 'transfer note',
        status: 'posted',
        journalEntryId: 'je-1',
        createdAt: new Date('2026-12-21T01:02:03.000Z'),
      });
    });

    it('rejects when source and destination accounts are the same', async () => {
      await expect(
        service.create(
          baseDto({ to_account_id: 'acc-cash' }) as any,
          'user-1',
        ),
      ).rejects.toThrow(
        new BadRequestException('Akun sumber dan tujuan tidak boleh sama'),
      );
      expect(prisma.chartOfAccount.findUnique).not.toHaveBeenCalled();
      expect(journalEntries.create).not.toHaveBeenCalled();
    });

    it('rejects non-Kas/Bank accounts', async () => {
      await expect(
        service.create(baseDto({ to_account_id: 'acc-ar' }) as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(journalEntries.create).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('queries cash_transfer entries and maps lines cleanly', async () => {
      const entry = {
        id: 'je-9',
        entryNumber: 'TRF-20261221-000001',
        entryDate: new Date('2026-12-21T00:00:00.000Z'),
        description: 'Setor kas',
        notes: null,
        status: 'posted',
        createdAt: new Date('2026-12-21T02:00:00.000Z'),
        lines: [
          {
            id: 'l1',
            accountId: 'acc-bank',
            account: accounts.get('acc-bank'),
            debit_amount: 100000,
            credit_amount: 0,
          },
          {
            id: 'l2',
            accountId: 'acc-cash',
            account: accounts.get('acc-cash'),
            debit_amount: 0,
            credit_amount: 100000,
          },
        ],
      };
      prisma.journalEntry.findMany.mockResolvedValue([entry]);
      prisma.journalEntry.count.mockResolvedValue(21);

      const result = await service.findAll({
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        search: 'setor',
        page: 2,
        limit: 10,
      });

      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            referenceType: 'cash_transfer',
            entryDate: {
              gte: new Date('2026-12-01'),
              lte: new Date('2026-12-31'),
            },
            OR: [
              { entryNumber: { contains: 'setor', mode: 'insensitive' } },
              { description: { contains: 'setor', mode: 'insensitive' } },
            ],
          },
          include: { lines: { include: { account: true } } },
          orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
          skip: 10,
          take: 10,
        }),
      );

      expect(result.meta).toEqual({
        total: 21,
        page: 2,
        limit: 10,
        totalPages: 3,
      });
      expect(result.data).toEqual([
        {
          id: 'je-9',
          entryNumber: 'TRF-20261221-000001',
          transferDate: new Date('2026-12-21T00:00:00.000Z'),
          fromAccount: {
            id: 'acc-cash',
            code: '1101-001',
            name: 'Kas Sparepart kalisat',
          },
          toAccount: {
            id: 'acc-bank',
            code: '1102-001',
            name: 'IGD Bank SPP kalisat',
          },
          amount: 100000,
          description: 'Setor kas',
          notes: null,
          status: 'posted',
          journalEntryId: 'je-9',
          createdAt: new Date('2026-12-21T02:00:00.000Z'),
        },
      ]);
    });
  });

  describe('reverse', () => {
    const dto = { reason: 'Salah input' };

    it('rejects non-cash_transfer entries', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue({
        id: 'je-expense',
        referenceType: 'expense',
      });

      await expect(
        service.reverse('je-expense', dto as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(journalEntries.reverse).not.toHaveBeenCalled();
    });

    it('rejects missing entries', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(null);

      await expect(
        service.reverse('missing', dto as any, 'user-1'),
      ).rejects.toThrow(NotFoundException);
      expect(journalEntries.reverse).not.toHaveBeenCalled();
    });

    it('delegates valid cash_transfer reversal to JournalEntriesService', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue({
        id: 'je-1',
        referenceType: 'cash_transfer',
      });

      const result = await service.reverse('je-1', dto as any, 'user-1');

      expect(journalEntries.reverse).toHaveBeenCalledWith(
        'je-1',
        dto,
        'user-1',
      );
      expect(result).toEqual({ id: 'reversal-1', status: 'posted' });
    });
  });
});
