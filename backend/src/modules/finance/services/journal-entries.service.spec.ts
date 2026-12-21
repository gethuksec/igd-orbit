import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { JournalEntriesService } from './journal-entries.service';

describe('JournalEntriesService (CoA foundation hardening)', () => {
  const accounts = new Map<string, any>([
    ['acc-asset', { id: 'acc-asset', code: '1101-002', accountType: 'ASSET', isHeader: false, isActive: true }],
    ['acc-revenue', { id: 'acc-revenue', code: '4100-001', accountType: 'REVENUE', isHeader: false, isActive: true }],
    ['acc-header', { id: 'acc-header', code: '1100', accountType: 'ASSET', isHeader: true, isActive: true }],
    ['acc-inactive', { id: 'acc-inactive', code: '1101-001', accountType: 'ASSET', isHeader: false, isActive: false }],
  ]);

  let prisma: any;
  let service: JournalEntriesService;

  const makeChartFindMany = () =>
    jest.fn(async ({ where }: any) => {
      const ids: string[] = where?.id?.in ?? [];
      return [...new Set(ids)]
        .map((id) => accounts.get(id))
        .filter(
          (a) =>
            a &&
            (where?.isActive === undefined || a.isActive === where.isActive),
        );
    });

  beforeEach(() => {
    prisma = {
      chartOfAccount: {
        findMany: makeChartFindMany(),
      },
      journalEntry: {
        findUnique: jest.fn(async (): Promise<any> => null),
        create: jest.fn(async ({ data }: any): Promise<any> => ({
          id: 'entry-new',
          ...data,
          lines: (data.lines?.create ?? []).map((l: any, i: number) => ({
            id: `line-${i}`,
            ...l,
          })),
        })),
        update: jest.fn(async ({ data }: any): Promise<any> => ({
          id: 'entry-1',
          ...data,
          lines: [],
        })),
      },
    };
    service = new JournalEntriesService(prisma);
  });

  const makeTx = () => ({
    chartOfAccount: {
      findMany: makeChartFindMany(),
    },
    journalEntry: {
      findFirst: jest.fn(async (): Promise<any> => null),
      findUnique: jest.fn(async (): Promise<any> => null),
      create: jest.fn(async ({ data }: any): Promise<any> => ({
        id: 'entry-auto',
        ...data,
        lines: (data.lines?.create ?? []).map((l: any, i: number) => ({
          id: `line-${i}`,
          ...l,
        })),
      })),
    },
  });

  const validAutoInput = (overrides: any = {}) => ({
    entryDate: new Date('2026-12-20T00:00:00.000Z'),
    description: 'Auto sales entry',
    referenceType: 'SALES_TRANSACTION',
    referenceId: 'trx-1',
    createdBy: 'user-1',
    lines: [
      { accountId: 'acc-asset', debitAmount: 100000, creditAmount: 0 },
      { accountId: 'acc-revenue', debitAmount: 0, creditAmount: 100000 },
    ],
    ...overrides,
  });

  it('postAutoEntry creates a balanced posted entry with metadata', async () => {
    const tx = makeTx();
    const result = await service.postAutoEntry(tx as any, validAutoInput());
    expect(result.status).toBe('posted');
    expect(result.entryType).toBe('auto');
    expect(result.postedBy).toBe('user-1');
    expect(result.createdBy).toBe('user-1');
    expect(result.postedAt).toBeInstanceOf(Date);
    expect(tx.journalEntry.create).toHaveBeenCalledTimes(1);
    const data = tx.journalEntry.create.mock.calls[0][0].data;
    expect(data.entryNumber).toMatch(/^JE-\d{8}-\d{6}$/);
    expect(data.lines.create).toHaveLength(2);
  });

  it('postAutoEntry is idempotent on (referenceType, referenceId)', async () => {
    const tx = makeTx();
    const existing = { id: 'entry-existing', status: 'posted' };
    tx.journalEntry.findFirst.mockResolvedValue(existing);
    const result = await service.postAutoEntry(tx as any, validAutoInput());
    expect(result).toBe(existing);
    expect(tx.journalEntry.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          referenceType: 'SALES_TRANSACTION',
          referenceId: 'trx-1',
        },
      }),
    );
    expect(tx.journalEntry.create).not.toHaveBeenCalled();
  });

  it('postAutoEntry validates line count, balance, and active non-header leaves', async () => {
    const tx = makeTx();
    await expect(
      service.postAutoEntry(tx as any, validAutoInput({ lines: [{ accountId: 'acc-asset', debitAmount: 1, creditAmount: 0 }] })),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.postAutoEntry(
        tx as any,
        validAutoInput({
          lines: [
            { accountId: 'acc-asset', debitAmount: 100, creditAmount: 0 },
            { accountId: 'acc-revenue', debitAmount: 0, creditAmount: 90 },
          ],
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.postAutoEntry(
        tx as any,
        validAutoInput({
          lines: [
            { accountId: 'acc-header', debitAmount: 100, creditAmount: 0 },
            { accountId: 'acc-revenue', debitAmount: 0, creditAmount: 100 },
          ],
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.postAutoEntry(
        tx as any,
        validAutoInput({
          lines: [
            { accountId: 'acc-inactive', debitAmount: 100, creditAmount: 0 },
            { accountId: 'acc-revenue', debitAmount: 0, creditAmount: 100 },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('postAutoEntry deduplicates accountIds so repeated account lines are valid', async () => {
    const tx = makeTx();
    const result = await service.postAutoEntry(
      tx as any,
      validAutoInput({
        lines: [
          { accountId: 'acc-asset', debitAmount: 100, creditAmount: 0 },
          { accountId: 'acc-asset', debitAmount: 0, creditAmount: 100 },
        ],
      }),
    );
    expect(result.id).toBe('entry-auto');
    expect(tx.chartOfAccount.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['acc-asset'] }, isActive: true },
    });
  });

  it('postAutoEntry retries entryNumber on collision', async () => {
    const tx = makeTx();
    const spy = jest
      .spyOn(service as any, 'generateEntryNumber')
      .mockReturnValueOnce('JE-20261220-000001')
      .mockReturnValueOnce('JE-20261220-000002');
    tx.journalEntry.findUnique
      .mockResolvedValueOnce({ id: 'existing' })
      .mockResolvedValueOnce(null);

    await service.postAutoEntry(tx as any, validAutoInput());
    expect(tx.journalEntry.create.mock.calls[0][0].data.entryNumber).toBe(
      'JE-20261220-000002',
    );
    spy.mockRestore();
  });

  it('create deduplicates accountIds for duplicate account lines', async () => {
    const result = await service.create(
      {
        entry_date: '2026-12-20',
        entry_type: 'manual',
        description: 'Duplicate account lines',
        lines: [
          { account_id: 'acc-asset', debit_amount: 50, credit_amount: 0 },
          { account_id: 'acc-asset', debit_amount: 0, credit_amount: 50 },
        ],
      } as any,
      'user-1',
    );
    expect(result.id).toBe('entry-new');
    expect(prisma.chartOfAccount.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['acc-asset'] }, isActive: true },
    });
  });

  it('post re-validates accounts remain active non-header', async () => {
    prisma.journalEntry.findUnique.mockResolvedValue({
      id: 'entry-1',
      status: 'draft',
      lines: [
        { accountId: 'acc-header', debitAmount: new Decimal(100), creditAmount: new Decimal(0) },
        { accountId: 'acc-revenue', debitAmount: new Decimal(0), creditAmount: new Decimal(100) },
      ],
    });
    await expect(service.post('entry-1', 'user-1')).rejects.toThrow(BadRequestException);
    expect(prisma.journalEntry.update).not.toHaveBeenCalled();
  });

  it('reverse uses reverse_date when provided', async () => {
    prisma.journalEntry.findUnique.mockResolvedValue({
      id: 'entry-1',
      entryNumber: 'JE-20261220-000001',
      status: 'posted',
      originalEntryId: null,
      lines: [
        { accountId: 'acc-asset', debitAmount: new Decimal(100), creditAmount: new Decimal(0), lineDescription: null, branchId: null, departmentId: null },
        { accountId: 'acc-revenue', debitAmount: new Decimal(0), creditAmount: new Decimal(100), lineDescription: null, branchId: null, departmentId: null },
      ],
    });
    prisma.journalEntry.create.mockImplementation(async ({ data }: any): Promise<any> => ({
      id: 'entry-rev',
      ...data,
      lines: (data.lines?.create ?? []).map((l: any) => ({
        ...l,
        debitAmount: l.debitAmount instanceof Decimal ? l.debitAmount : new Decimal(l.debitAmount),
        creditAmount: l.creditAmount instanceof Decimal ? l.creditAmount : new Decimal(l.creditAmount),
      })),
    }));

    await service.reverse(
      'entry-1',
      { reason: 'Salah input', reverse_date: '2026-12-15T00:00:00.000Z' },
      'user-1',
    );
    const data = prisma.journalEntry.create.mock.calls[0][0].data;
    expect(data.entryDate).toEqual(new Date('2026-12-15T00:00:00.000Z'));
  });
});
