import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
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
  let coaBalances: any;
  let storage: any;
  let fileTokens: any;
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
      balanceBefore: line.balance_before ?? null,
      balanceAfter: line.balance_after ?? null,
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
        update: jest.fn(async (): Promise<any> => null),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };

    coaBalances = {
      getAccountBalanceAtDate: jest.fn(async (accountId: string) =>
        accountId === 'acc-cash' ? 1000000 : 250000,
      ),
    };

    storage = {
      save: jest.fn(
        (subdir: string, filename: string, _buffer: Buffer) =>
          `/uploads/${subdir}/${filename}`,
      ),
      remove: jest.fn(),
    };

    fileTokens = {
      contentUrl: jest.fn(
        (kind: string, id: string) => `/api/v1/files/${kind}/${id}?token=signed`,
      ),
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

    service = new CashTransfersService(
      prisma,
      journalEntries,
      coaBalances,
      storage,
      fileTokens,
    );
  });

  describe('create', () => {
    it('atomically creates and posts a balanced transfer with authoritative before/after balances', async () => {
      const result = await service.create(
        baseDto({ branch_id: 'br-1' }) as any,
        'user-1',
      );

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(coaBalances.getAccountBalanceAtDate).toHaveBeenCalledWith(
        'acc-cash',
        new Date('2026-12-21'),
        'br-1',
        prisma,
      );
      expect(coaBalances.getAccountBalanceAtDate).toHaveBeenCalledWith(
        'acc-bank',
        new Date('2026-12-21'),
        'br-1',
        prisma,
      );

      expect(journalEntries.create).toHaveBeenCalledTimes(1);
      const [dto, userId, tx] = journalEntries.create.mock.calls[0];
      expect(userId).toBe('user-1');
      expect(tx).toBe(prisma);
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
        branch_id: 'br-1',
        balance_before: 250000,
        balance_after: 500000,
      });
      expect(dto.lines[1]).toMatchObject({
        account_id: 'acc-cash',
        debit_amount: 0,
        credit_amount: 250000,
        branch_id: 'br-1',
        balance_before: 1000000,
        balance_after: 750000,
      });

      expect(journalEntries.post).toHaveBeenCalledWith(
        'je-1',
        'user-1',
        prisma,
      );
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
        fromBalanceBefore: 1000000,
        fromBalanceAfter: 750000,
        toBalanceBefore: 250000,
        toBalanceAfter: 500000,
        description: 'Setor kas ke bank',
        notes: 'transfer note',
        status: 'posted',
        journalEntryId: 'je-1',
        createdAt: new Date('2026-12-21T01:02:03.000Z'),
        attachmentFileName: null,
        attachmentMimeType: null,
        attachmentContentUrl: null,
      });
    });

    it('falls back to the user branch when DTO branch_id is absent', async () => {
      await service.create(baseDto() as any, 'user-1', 'br-user');

      const [dto] = journalEntries.create.mock.calls[0];
      expect(dto.lines[0].branch_id).toBe('br-user');
      expect(dto.lines[1].branch_id).toBe('br-user');
      expect(coaBalances.getAccountBalanceAtDate).toHaveBeenCalledWith(
        'acc-cash',
        new Date('2026-12-21'),
        'br-user',
        prisma,
      );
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
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(journalEntries.create).not.toHaveBeenCalled();
    });

    it('rejects non-Kas/Bank accounts', async () => {
      await expect(
        service.create(baseDto({ to_account_id: 'acc-ar' }) as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(journalEntries.create).not.toHaveBeenCalled();
    });
  });

  describe('getBalancePreview', () => {
    it('returns the as-of-date balance for an existing account', async () => {
      coaBalances.getAccountBalanceAtDate.mockResolvedValue(1234567);

      const result = await service.getBalancePreview(
        'acc-cash',
        '2026-12-21',
        { branchId: 'br-1', all: false } as any,
      );

      expect(coaBalances.getAccountBalanceAtDate).toHaveBeenCalledWith(
        'acc-cash',
        new Date('2026-12-21'),
        { branchId: 'br-1', all: false },
      );
      expect(result).toEqual({
        accountId: 'acc-cash',
        asOfDate: '2026-12-21',
        branchId: 'br-1',
        balance: 1234567,
      });
    });

    it('rejects missing or invalid inputs and unknown accounts', async () => {
      await expect(
        service.getBalancePreview('', '2026-12-21'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getBalancePreview('acc-cash', 'not-a-date'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getBalancePreview('missing', '2026-12-21'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAll', () => {
    it('queries cash_transfer entries and maps balances and attachment cleanly', async () => {
      const entry = {
        id: 'je-9',
        entryNumber: 'TRF-20261221-000001',
        entryDate: new Date('2026-12-21T00:00:00.000Z'),
        description: 'Setor kas',
        notes: null,
        status: 'posted',
        createdAt: new Date('2026-12-21T02:00:00.000Z'),
        attachmentPath: '/uploads/cash-transfer-docs/je-9.pdf',
        attachmentFileName: 'bukti-transfer.pdf',
        attachmentMimeType: 'application/pdf',
        lines: [
          {
            id: 'l1',
            accountId: 'acc-bank',
            account: accounts.get('acc-bank'),
            debit_amount: 100000,
            credit_amount: 0,
            balanceBefore: 200000,
            balanceAfter: 300000,
          },
          {
            id: 'l2',
            accountId: 'acc-cash',
            account: accounts.get('acc-cash'),
            debit_amount: 0,
            credit_amount: 100000,
            balanceBefore: 500000,
            balanceAfter: 400000,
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
              {
                lines: {
                  some: {
                    account: {
                      name: { contains: 'setor', mode: 'insensitive' },
                    },
                  },
                },
              },
              {
                lines: {
                  some: {
                    account: {
                      code: { contains: 'setor', mode: 'insensitive' },
                    },
                  },
                },
              },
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
          fromBalanceBefore: 500000,
          fromBalanceAfter: 400000,
          toBalanceBefore: 200000,
          toBalanceAfter: 300000,
          description: 'Setor kas',
          notes: null,
          status: 'posted',
          journalEntryId: 'je-9',
          createdAt: new Date('2026-12-21T02:00:00.000Z'),
          attachmentFileName: 'bukti-transfer.pdf',
          attachmentMimeType: 'application/pdf',
          attachmentContentUrl:
            '/api/v1/files/cash-transfer/je-9?token=signed',
        },
      ]);
      expect(fileTokens.contentUrl).toHaveBeenCalledWith(
        'cash-transfer',
        'je-9',
      );
    });

    it('keeps legacy rows with null balance snapshots and no attachment', async () => {
      prisma.journalEntry.findMany.mockResolvedValue([
        {
          id: 'je-legacy',
          entryNumber: 'TRF-20261201-000001',
          entryDate: new Date('2026-12-01T00:00:00.000Z'),
          description: 'Legacy',
          notes: null,
          status: 'posted',
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
          lines: [
            {
              account: accounts.get('acc-bank'),
              debit_amount: 1000,
              credit_amount: 0,
            },
            {
              account: accounts.get('acc-cash'),
              debit_amount: 0,
              credit_amount: 1000,
            },
          ],
        },
      ]);
      prisma.journalEntry.count.mockResolvedValue(1);

      const result = await service.findAll({ page: 1, limit: 20 });

      expect(result.data[0]).toMatchObject({
        fromBalanceBefore: null,
        fromBalanceAfter: null,
        toBalanceBefore: null,
        toBalanceAfter: null,
        attachmentFileName: null,
        attachmentMimeType: null,
        attachmentContentUrl: null,
      });
    });

    it('filters entries by a specific branch through their journal lines', async () => {
      await service.findAll({
        branchFilter: { branchId: 'br-1', all: false },
      });

      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            referenceType: 'cash_transfer',
            lines: { some: { branchId: 'br-1' } },
          },
        }),
      );
      expect(prisma.journalEntry.count).toHaveBeenCalledWith({
        where: {
          referenceType: 'cash_transfer',
          lines: { some: { branchId: 'br-1' } },
        },
      });
    });

    it('filters entries across all allowed branches and skips filtering for global users', async () => {
      await service.findAll({
        branchFilter: { branchIds: ['br-1', 'br-2'], all: false },
      });
      expect(prisma.journalEntry.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            lines: { some: { branchId: { in: ['br-1', 'br-2'] } } },
          }),
        }),
      );

      await service.findAll({ branchFilter: { all: true } });
      expect(prisma.journalEntry.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { referenceType: 'cash_transfer' },
        }),
      );
    });

    it('searches account name and code through journal lines', async () => {
      await service.findAll({ search: '1102-001' });

      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            referenceType: 'cash_transfer',
            OR: expect.arrayContaining([
              {
                lines: {
                  some: {
                    account: {
                      name: { contains: '1102-001', mode: 'insensitive' },
                    },
                  },
                },
              },
              {
                lines: {
                  some: {
                    account: {
                      code: { contains: '1102-001', mode: 'insensitive' },
                    },
                  },
                },
              },
            ]),
          },
        }),
      );
    });
  });

  describe('branch authorization', () => {
    const entryWithBranch = {
      id: 'je-1',
      referenceType: 'cash_transfer',
      lines: [{ branchId: 'br-1' }],
    };

    it('rejects non-global users without access to the entry branch', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(entryWithBranch);

      await expect(
        service.assertTransferBranchAccess('je-1', {
          user: { roles: ['AO'], branchIds: ['br-2'] },
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows users with access to the entry branch and global roles', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(entryWithBranch);

      await expect(
        service.assertTransferBranchAccess('je-1', {
          user: { roles: ['AO'], branchIds: ['br-1'] },
        }),
      ).resolves.toBeUndefined();
      await expect(
        service.assertTransferBranchAccess('je-1', {
          user: { roles: ['SUPERADMIN'] },
        }),
      ).resolves.toBeUndefined();
    });

    it('rejects entries whose lines have no resolvable branch for non-global users', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue({
        id: 'je-1',
        referenceType: 'cash_transfer',
        lines: [{ branchId: null }],
      });

      await expect(
        service.assertTransferBranchAccess('je-1', {
          user: { roles: ['AO'], branchIds: ['br-1'] },
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('attachments', () => {
    const transferEntry = {
      id: 'je-1',
      entryNumber: 'TRF-20261221-000001',
      entryDate: new Date('2026-12-21T00:00:00.000Z'),
      description: 'Setor kas',
      notes: null,
      status: 'posted',
      referenceType: 'cash_transfer',
      createdAt: new Date('2026-12-21T00:00:00.000Z'),
      attachmentPath: '/uploads/cash-transfer-docs/old.pdf',
      attachmentFileName: 'old.pdf',
      attachmentMimeType: 'application/pdf',
      lines: [
        {
          account: accounts.get('acc-bank'),
          debit_amount: 100000,
          credit_amount: 0,
        },
        {
          account: accounts.get('acc-cash'),
          debit_amount: 0,
          credit_amount: 100000,
        },
      ],
    };

    it('uploads a valid document, removes the replaced file, and returns a signed URL', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(transferEntry);
      prisma.journalEntry.update.mockImplementation(async ({ data }: any) => ({
        ...transferEntry,
        ...data,
      }));

      const result = await service.uploadAttachment('je-1', {
        originalname: 'bukti.pdf',
        mimetype: 'application/pdf',
        size: 128,
        buffer: Buffer.from('%PDF-1.4 test'),
      });

      expect(storage.save).toHaveBeenCalledWith(
        'cash-transfer-docs',
        expect.stringMatching(/^je-1-.*\.pdf$/),
        expect.any(Buffer),
      );
      expect(prisma.journalEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'je-1' },
          data: expect.objectContaining({
            attachmentFileName: 'bukti.pdf',
            attachmentMimeType: 'application/pdf',
          }),
        }),
      );
      expect(storage.remove).toHaveBeenCalledWith(
        '/uploads/cash-transfer-docs/old.pdf',
      );
      expect(result).toMatchObject({
        id: 'je-1',
        attachmentFileName: 'bukti.pdf',
        attachmentMimeType: 'application/pdf',
        attachmentContentUrl:
          '/api/v1/files/cash-transfer/je-1?token=signed',
      });
    });

    it('rejects invalid mime, size, and magic bytes before saving', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(transferEntry);

      await expect(
        service.uploadAttachment('je-1', {
          originalname: 'notes.txt',
          mimetype: 'text/plain',
          size: 10,
          buffer: Buffer.from('hello'),
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.uploadAttachment('je-1', {
          originalname: 'big.pdf',
          mimetype: 'application/pdf',
          size: 6 * 1024 * 1024,
          buffer: Buffer.from('%PDF-1.4'),
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.uploadAttachment('je-1', {
          originalname: 'fake.pdf',
          mimetype: 'application/pdf',
          size: 20,
          buffer: Buffer.from('not-a-pdf-at-all'),
        }),
      ).rejects.toThrow(BadRequestException);
      expect(storage.save).not.toHaveBeenCalled();
    });

    it('deletes the attachment fields and removes stored bytes best-effort', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(transferEntry);
      prisma.journalEntry.update.mockImplementation(async ({ data }: any) => ({
        ...transferEntry,
        ...data,
      }));

      const result = await service.deleteAttachment('je-1');

      expect(prisma.journalEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'je-1' },
          data: {
            attachmentPath: null,
            attachmentFileName: null,
            attachmentMimeType: null,
          },
        }),
      );
      expect(storage.remove).toHaveBeenCalledWith(
        '/uploads/cash-transfer-docs/old.pdf',
      );
      expect(result).toMatchObject({
        attachmentFileName: null,
        attachmentMimeType: null,
        attachmentContentUrl: null,
      });
    });

    it('rejects attachment upload and delete on reversed entries', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue({
        ...transferEntry,
        status: 'reversed',
      });

      await expect(
        service.uploadAttachment('je-1', {
          originalname: 'bukti.pdf',
          mimetype: 'application/pdf',
          size: 128,
          buffer: Buffer.from('%PDF-1.4 test'),
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(service.deleteAttachment('je-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(storage.save).not.toHaveBeenCalled();
      expect(storage.remove).not.toHaveBeenCalled();
      expect(prisma.journalEntry.update).not.toHaveBeenCalled();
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
