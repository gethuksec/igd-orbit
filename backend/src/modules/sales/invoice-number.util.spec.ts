import {
  formatLinkedSalesReturnNumber,
  formatManualSalesReturnNumber,
  formatSalesInvoiceNumber,
  nextManualSalesReturnNumber,
  nextSalesInvoiceNumber,
  retryOnUniqueCollision,
} from './invoice-number.util';

describe('invoice-number.util (Notion SP / -R numbering)', () => {
  // 2026-06-26 10:00 WIB = 2026-06-26T03:00:00Z
  const june26Wib = new Date('2026-06-26T03:00:00.000Z');

  it('formats sales invoices as SP{YY}{MM}{DD}-{NNN} with 3-digit padding', () => {
    expect(formatSalesInvoiceNumber(june26Wib, 1)).toBe('SP260626-001');
    expect(formatSalesInvoiceNumber(june26Wib, 12)).toBe('SP260626-012');
    expect(formatSalesInvoiceNumber(june26Wib, 999)).toBe('SP260626-999');
  });

  it('uses Asia/Jakarta (WIB) day boundaries', () => {
    // 2026-06-25 18:00 UTC = 2026-06-26 01:00 WIB
    const beforeUtcMidnight = new Date('2026-06-25T18:00:00.000Z');
    expect(formatSalesInvoiceNumber(beforeUtcMidnight, 1)).toBe('SP260626-001');
    // 2026-06-26 16:59 UTC = 2026-06-26 23:59 WIB
    expect(
      formatSalesInvoiceNumber(new Date('2026-06-26T16:59:00.000Z'), 5),
    ).toBe('SP260626-005');
    // 2026-06-26 17:00 UTC = 2026-06-27 00:00 WIB
    expect(
      formatSalesInvoiceNumber(new Date('2026-06-26T17:00:00.000Z'), 1),
    ).toBe('SP260627-001');
  });

  it('rolls the date prefix over year and month boundaries', () => {
    // 2026-12-31 17:30 UTC = 2027-01-01 00:30 WIB
    const newYearWib = new Date('2026-12-31T17:30:00.000Z');
    expect(formatSalesInvoiceNumber(newYearWib, 1)).toBe('SP270101-001');
  });

  it('advances the global daily sequence from the highest existing SP number', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { transactionNumber: 'SP260626-001' },
      { transactionNumber: 'SP260626-007' },
      { transactionNumber: 'TRX-20260626-ABCDEF' },
    ]);
    const number = await nextSalesInvoiceNumber(
      { salesTransaction: { findMany } },
      june26Wib,
    );
    expect(number).toBe('SP260626-008');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { transactionNumber: { startsWith: 'SP260626-' } },
      }),
    );
  });

  it('resets the daily sequence on WIB day rollover and ignores other days', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { transactionNumber: 'SP260626-009' },
    ]);
    const nextDayWib = new Date('2026-06-27T01:00:00.000Z');
    const number = await nextSalesInvoiceNumber(
      { salesTransaction: { findMany } },
      nextDayWib,
    );
    expect(number).toBe('SP260627-001');
  });

  it('formats linked returns sequentially as -R1, -R2 and leaves legacy transaction numbers intact', () => {
    expect(formatLinkedSalesReturnNumber('SP260626-001', 1)).toBe(
      'SP260626-001-R1',
    );
    expect(formatLinkedSalesReturnNumber('SP260626-001', 2)).toBe(
      'SP260626-001-R2',
    );
    expect(formatLinkedSalesReturnNumber('TRX-20261225-000001', 1)).toBe(
      'TRX-20261225-000001-R1',
    );
  });

  it('formats Tanpa Faktur returns as SP{YY}{MM}{DD}-R{NNN}', () => {
    expect(formatManualSalesReturnNumber(june26Wib, 1)).toBe(
      'SP260626-R001',
    );
    expect(formatManualSalesReturnNumber(june26Wib, 23)).toBe(
      'SP260626-R023',
    );
  });

  it('advances the daily Tanpa Faktur sequence without counting sales invoices', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { returnNumber: 'SP260626-R001' },
      { returnNumber: 'SP260626-R002' },
    ]);
    const number = await nextManualSalesReturnNumber(
      { salesReturn: { findMany } },
      june26Wib,
    );
    expect(number).toBe('SP260626-R003');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { returnNumber: { startsWith: 'SP260626-R' } },
      }),
    );
  });

  it('retries a unique collision and throws non-unique errors immediately', async () => {
    const operation = jest
      .fn()
      .mockRejectedValueOnce({ code: 'P2002' })
      .mockResolvedValueOnce('SP260626-002');
    await expect(retryOnUniqueCollision(operation)).resolves.toBe(
      'SP260626-002',
    );
    expect(operation).toHaveBeenCalledTimes(2);

    const bad = jest.fn().mockRejectedValueOnce(new Error('boom'));
    await expect(retryOnUniqueCollision(bad)).rejects.toThrow('boom');
    expect(bad).toHaveBeenCalledTimes(1);
  });
});
