import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../shared/services/prisma.service';
import { PasswordService } from '../../../shared/services/password.service';
import { AttendanceService } from './attendance.service';
import { KPIService } from './kpi.service';
import { PayrollService } from './payroll.service';
import { CoaResolverService } from '../../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../../finance/services/journal-entries.service';

describe('PayrollService CoA posting', () => {
  let service: PayrollService;
  let prisma: any;
  let coaResolver: any;
  let journalEntries: any;

  const accounts: Record<string, any> = {
    SALARY_EXPENSE: { id: 'coa-salary-expense', code: '6100-001' },
    SALARY_PAYABLE: { id: 'coa-salary-payable', code: '2100-005' },
    BANK_SPP: { id: 'coa-bank-spp', code: '1102-001' },
  };

  const basePayroll = () => ({
    id: 'pay-1',
    payrollNumber: 'PAY-202611-000001',
    status: 'draft',
    totalEarnings: new Decimal(5000000),
    totalDeductions: new Decimal(500000),
    nettSalary: new Decimal(4500000),
    approvedBy: 'chr-1',
    approvedBy2: null,
    employee: {
      id: 'emp-1',
      branchId: 'br-1',
      departmentId: 'dept-1',
      user: { id: 'u-emp', fullName: 'Budi' },
    },
    components: [
      { type: 'earning', amount: new Decimal(5000000) },
      { type: 'deduction', amount: new Decimal(500000) },
    ],
  });

  beforeEach(async () => {
    let payrollState: any = {};
    prisma = {
      payroll: {
        findUnique: jest.fn(),
        update: jest.fn(async ({ data }: any) => {
          payrollState = { ...payrollState, ...data };
          return { ...basePayroll(), ...payrollState };
        }),
      },
      journalEntry: {
        findFirst: jest.fn(async () => null),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };

    coaResolver = {
      resolve: jest.fn(async (_tx: any, mappingKey: string, options: any = {}) => {
        if (options.explicitCoaId) {
          return { id: options.explicitCoaId, code: 'EXPLICIT' };
        }
        return accounts[mappingKey];
      }),
    };

    journalEntries = {
      postAutoEntry: jest.fn(async (_tx: any, input: any) => ({
        id: 'je-1',
        ...input,
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PayrollService,
        { provide: PrismaService, useValue: prisma },
        { provide: AttendanceService, useValue: {} },
        { provide: JournalEntriesService, useValue: journalEntries },
        { provide: PasswordService, useValue: {} },
        { provide: KPIService, useValue: {} },
        { provide: CoaResolverService, useValue: coaResolver },
      ],
    }).compile();

    service = module.get<PayrollService>(PayrollService);
  });

  it('posts net salary accrual on final CFO approval inside a transaction', async () => {
    const payroll = basePayroll();
    prisma.payroll.findUnique.mockResolvedValue(payroll);

    const res: any = await service.approvePayroll('pay-1', 'cfo-1', ['CFO']);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.payroll.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pay-1' },
        data: expect.objectContaining({
          status: 'approved',
          approvedBy2: 'cfo-1',
        }),
      }),
    );
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'SALARY_EXPENSE',
      { branchId: 'br-1' },
    );
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'SALARY_PAYABLE',
      { branchId: 'br-1' },
    );

    expect(journalEntries.postAutoEntry).toHaveBeenCalledTimes(1);
    const [tx, input] = journalEntries.postAutoEntry.mock.calls[0];
    expect(tx).toBe(prisma);
    expect(input).toMatchObject({
      referenceType: 'payroll_accrual',
      referenceId: 'pay-1',
      createdBy: 'cfo-1',
    });
    expect(input.entryDate).toBeInstanceOf(Date);
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-salary-expense',
        debitAmount: 4500000,
        creditAmount: 0,
        branchId: 'br-1',
        departmentId: 'dept-1',
      }),
      expect.objectContaining({
        accountId: 'coa-salary-payable',
        debitAmount: 0,
        creditAmount: 4500000,
        branchId: 'br-1',
        departmentId: 'dept-1',
      }),
    ]);
    expect(res.data.nettSalary).toBe(4500000);
  });

  it('settles salary payable on payment when an accrual journal exists', async () => {
    const payroll = { ...basePayroll(), status: 'approved', approvedBy2: 'cfo-1' };
    prisma.payroll.findUnique.mockResolvedValue(payroll);
    prisma.journalEntry.findFirst.mockResolvedValue({
      id: 'je-accrual',
      referenceType: 'payroll_accrual',
      referenceId: 'pay-1',
    });
    journalEntries.postAutoEntry.mockResolvedValue({ id: 'je-payment' });
    jest
      .spyOn(service as any, 'generatePayslip')
      .mockResolvedValue('/payslips/PAY-202611-000001.pdf');

    const res: any = await service.processPayment('pay-1', 'cfo-1', ['CFO']);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.journalEntry.findFirst).toHaveBeenCalledWith({
      where: { referenceType: 'payroll_accrual', referenceId: 'pay-1' },
    });
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'SALARY_PAYABLE',
      { branchId: 'br-1' },
    );
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'BANK_SPP',
      { branchId: 'br-1', explicitCoaId: undefined },
    );

    const [tx, input] = journalEntries.postAutoEntry.mock.calls[0];
    expect(tx).toBe(prisma);
    expect(input).toMatchObject({
      referenceType: 'payroll_payment',
      referenceId: 'pay-1',
      createdBy: 'cfo-1',
    });
    expect(input.entryDate).toBeInstanceOf(Date);
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-salary-payable',
        debitAmount: 4500000,
        creditAmount: 0,
      }),
      expect.objectContaining({
        accountId: 'coa-bank-spp',
        debitAmount: 0,
        creditAmount: 4500000,
      }),
    ]);
    expect(prisma.payroll.update.mock.calls[0][0].data).toMatchObject({
      status: 'paid',
      processedBy: 'cfo-1',
      journalEntryId: 'je-payment',
    });
    expect(res.data.journalEntryId).toBe('je-payment');
  });

  it('posts expense directly on payment when no accrual journal exists and honors explicit bank account', async () => {
    const payroll = { ...basePayroll(), status: 'approved', approvedBy2: 'cfo-1' };
    prisma.payroll.findUnique.mockResolvedValue(payroll);
    prisma.journalEntry.findFirst.mockResolvedValue(null);
    journalEntries.postAutoEntry.mockResolvedValue({ id: 'je-payment-direct' });
    jest
      .spyOn(service as any, 'generatePayslip')
      .mockResolvedValue('/payslips/PAY-202611-000001.pdf');

    await service.processPayment('pay-1', 'cfo-1', ['CFO'], 'coa-bank-explicit');

    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'SALARY_EXPENSE',
      { branchId: 'br-1' },
    );
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'BANK_SPP',
      { branchId: 'br-1', explicitCoaId: 'coa-bank-explicit' },
    );
    const input = journalEntries.postAutoEntry.mock.calls[0][1];
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-salary-expense',
        debitAmount: 4500000,
        creditAmount: 0,
      }),
      expect.objectContaining({
        accountId: 'coa-bank-explicit',
        debitAmount: 0,
        creditAmount: 4500000,
      }),
    ]);
  });
});
