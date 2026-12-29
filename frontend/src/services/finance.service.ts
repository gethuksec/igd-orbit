import { api } from './api';

// ==================== Chart of Accounts ====================

export interface ChartOfAccount {
  id: string;
  code: string;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  parentId?: string | null;
  parent?: ChartOfAccount | null;
  children?: ChartOfAccount[];
  isHeader: boolean;
  isActive: boolean;
  isPermanent?: boolean;
  hasMutation?: boolean;
  isMapped?: boolean;
  editedByName?: string | null;
  editedAt?: string | null;
  accountSubType?: string | null;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCoaAccountDto {
  parent_id: string;
  code: string;
  name: string;
  description?: string;
  is_active?: boolean;
  is_header?: boolean;
}

export interface UpdateCoaAccountDto {
  parent_id?: string;
  code?: string;
  name?: string;
  description?: string | null;
  is_active?: boolean;
}

export interface CoaMonthlyBalanceRow {
  year: number;
  month: number;
  monthLabel: string;
  key: string;
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  netChange: number;
  closingBalance: number;
  transactionCount: number;
}

export interface CoaAccountBalancesResponse {
  account: {
    id: string;
    code: string;
    name: string;
    accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
    accountSubType: string | null;
    isHeader: boolean;
    isActive: boolean;
    normalBalance: 'DEBIT' | 'CREDIT';
  };
  branchId: string | null;
  year: number | null;
  availableYears: number[];
  rows: CoaMonthlyBalanceRow[];
}

export interface NextCoaCodeResponse {
  prefix: string;
  suffix: string;
  fullCode: string;
}

// ==================== COA Mappings ====================

export type CoaBranchMappingField =
  | 'CASH_SPP'
  | 'CASH_SRV'
  | 'BANK_SPP'
  | 'BANK_SRV'
  | 'PETTY_CASH';

export interface BranchCoaMappingGroup {
  branchId: string;
  branchCode?: string;
  branchName?: string;
  branch?: { id: string; code?: string; name?: string };
  mappings?: Record<string, CoaMappingRow | string | null>;
}

export interface CoaMappingRow {
  id?: string;
  mappingKey?: string;
  key?: string;
  scopeKey?: string;
  module?: string;
  label?: string;
  description?: string | null;
  branchId?: string | null;
  coaId?: string | null;
  accountId?: string | null;
  accountCode?: string | null;
  accountName?: string | null;
  coa?: {
    id: string;
    code: string;
    name: string;
    accountType?: string;
    accountSubType?: string | null;
  } | null;
  account?: { id: string; code: string; name: string; accountSubType?: string | null } | null;
  allowedAccountTypes?: string[] | null;
  accountSubType?: string | string[] | null;
  isSystem?: boolean;
}

export interface CoaMappingsResponse {
  global?: CoaMappingRow[];
  branches?: BranchCoaMappingGroup[];
  mappings?: CoaMappingRow[];
  modules?: CoaMappingRow[];
  branchMappings?: BranchCoaMappingGroup[];
  moduleMappings?: CoaMappingRow[];
}

export interface UpdateCoaMappingItem {
  mappingKey: string;
  branchId?: string | null;
  coaId: string;
}

export interface UpdateCoaMappingsPayload {
  items: UpdateCoaMappingItem[];
}

// ==================== Journal Entries ====================

export interface JournalLine {
  id?: string;
  accountId?: string;
  account_id?: string;
  account?: ChartOfAccount;
  debit_amount: number;
  credit_amount: number;
  debitAmount?: number;
  creditAmount?: number;
  line_description?: string;
  lineDescription?: string;
  branch_id?: string;
  department_id?: string;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
}

export interface JournalEntry {
  id: string;
  entryNumber: string;
  entryDate: string;
  entryType: 'manual' | 'auto';
  description: string;
  status: 'draft' | 'posted' | 'locked' | 'reversed';
  lines: JournalLine[];
  referenceType?: string;
  referenceId?: string;
  attachmentFileName?: string | null;
  attachmentMimeType?: string | null;
  attachmentContentUrl?: string | null;
  notes?: string;
  createdBy: string;
  postedBy?: string;
  postedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateJournalEntryDto {
  entry_number?: string;
  entry_date: string;
  entry_type: 'manual' | 'auto';
  description: string;
  lines: JournalLine[];
  reference_type?: string;
  reference_id?: string;
  notes?: string;
}

export interface UpdateJournalEntryDto {
  entry_date?: string;
  description?: string;
  lines?: JournalLine[];
  notes?: string;
}

export interface ReverseJournalEntryDto {
  reverse_date: string;
  reason: string;
}

// ==================== Expenses ====================

export type ExpenseStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'paid';
export type ExpensePaymentMethod = 'cash' | 'transfer' | 'qris' | 'check' | 'petty-cash';

export interface ExpenseItem {
  id: string;
  lineOrder: number;
  glAccountId: string;
  amount: number;
  description?: string | null;
  glAccount?: { id: string; code: string; name: string };
}

export interface Expense {
  id: string;
  expenseNumber: string;
  expenseCategory?: string;
  expenseDate: string;
  amount: number;
  taxAmount?: number;
  dppAmount: number;
  ppnRate: number;
  ppnAmount: number;
  pph23Rate: number;
  pph23Amount: number;
  totalAmount: number;
  paymentMethod?: ExpensePaymentMethod;
  bankAccountId?: string;
  bankAccount?: { id: string; code: string; name: string };
  paymentRef?: string;
  journalDate?: string;
  branchId?: string;
  departmentId?: string;
  glAccountId?: string;
  glAccount?: ChartOfAccount;
  description: string;
  receiptUrl?: string;
  receiptFileName?: string;
  receiptMimeType?: string;
  receiptContentUrl?: string;
  notes?: string;
  items?: ExpenseItem[];
  status: ExpenseStatus;
  createdBy: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  paidBy?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateExpenseItemDto {
  gl_account_id: string;
  amount: number;
  description?: string;
}

export interface CreateExpenseDto {
  expense_date: string;
  branch_id: string;
  bank_account_id: string;
  payment_method?: ExpensePaymentMethod;
  payment_ref?: string;
  ppn_rate?: number;
  pph23_rate?: number;
  description?: string;
  notes?: string;
  department_id?: string;
  status?: 'draft' | 'pending';
  items: CreateExpenseItemDto[];
}

export type UpdateExpenseDto = Partial<CreateExpenseDto>;

export interface ApproveExpenseDto {
  notes?: string;
}

export interface RejectExpenseDto {
  reason: string;
}

export interface PayExpenseDto {
  payment_method: ExpensePaymentMethod;
  bank_account_id?: string;
  payment_ref?: string;
  payment_date?: string;
  reference_number?: string;
  notes?: string;
}

/** Temporary bridge for legacy callers that still send 'petty-cash'. */
export type LegacyPayExpenseDto = Omit<PayExpenseDto, 'payment_method'> & {
  payment_method: 'cash' | 'transfer' | 'petty-cash';
};

// ==================== Petty Cash ====================

export interface PettyCashFund {
  id: string;
  fundNumber: string;
  branchId: string;
  branch?: { id: string; name: string; code: string };
  openingBalance: number;
  currentBalance: number;
  custodianId: string;
  custodian?: { id: string; name: string };
  periodStart: string;
  periodEnd?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  transactions?: PettyCashTransaction[];
}

export interface PettyCashTransaction {
  id: string;
  fundId: string;
  transactionDate: string;
  transactionType: 'expense' | 'disbursement' | 'replenishment';
  amount: number;
  description: string;
  category?: string;
  receiptUrl?: string;
  createdBy: string;
  createdAt: string;
}

export interface CreatePettyCashFundDto {
  fund_number?: string;
  branch_id: string;
  opening_balance: number;
  custodian_id: string;
  period_start: string;
  period_end?: string;
}

export interface RecordPettyCashTransactionDto {
  transaction_date?: string;
  transaction_type: 'expense' | 'disbursement' | 'replenishment';
  amount: number;
  description: string;
  category?: string;
  receipt_url?: string;
}

export interface ReconcilePettyCashDto {
  physical_count: number;
  variance_explanation?: string;
  /** @deprecated Legacy fields kept for backward compatibility. */
  reconciliation_date?: string;
  actual_balance?: number;
  notes?: string;
}

// ==================== Accounts Receivable ====================

export interface AccountsReceivable {
  id: string;
  customerId: string;
  customer?: { id: string; name: string; phone: string };
  transactionId: string;
  transactionType: 'SALES' | 'SERVICE';
  transactionNumber: string;
  branch?: { id: string; code?: string; name?: string } | null;
  isTransferOutlet?: boolean;
  invoiceDate: string;
  dueDate: string;
  originalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  agingDays: number;
  agingBucket: 'current' | '30' | '60' | '90+';
  status: 'open' | 'partial' | 'paid' | 'written_off';
  payments?: ARPayment[];
  createdAt: string;
  updatedAt: string;
}

export interface ARPayment {
  id: string;
  arId: string;
  paymentDate: string;
  paymentAmount: number;
  paymentMethod: 'cash' | 'transfer' | 'check';
  bankAccountId?: string;
  referenceNumber?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface RecordARPaymentDto {
  payment_date?: string;
  amount: number;
  payment_method: 'cash' | 'transfer' | 'check';
  bank_account_id?: string;
  reference_number?: string;
  notes?: string;
  /** @deprecated Legacy field — use amount. */
  payment_amount?: number;
}

export interface WriteOffARDto {
  write_off_date: string;
  reason: string;
  notes?: string;
}

export interface ARAgingReport {
  customerId: string;
  customerName: string;
  totalOutstanding: number;
  current: number;
  days30: number;
  days60: number;
  days90Plus: number;
  items: AccountsReceivable[];
}

// ==================== Financial Reports ====================

export interface TrialBalanceItem {
  accountId: string;
  accountCode: string;
  accountName: string;
  debitBalance: number;
  creditBalance: number;
}

export interface ProfitLossItem {
  accountId: string;
  accountCode: string;
  accountName: string;
  amount: number;
  isRevenue: boolean;
}

export interface BalanceSheetItem {
  accountId: string;
  accountCode: string;
  accountName: string;
  balance: number;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY';
}

export interface CashFlowItem {
  category: string;
  description: string;
  amount: number;
  isInflow: boolean;
}

export interface TrialBalanceAccount {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType?: string;
  totalDebit?: number;
  totalCredit?: number;
  balance?: number;
  balanceNumber?: number;
}

export interface TrialBalanceResponse {
  startDate: string;
  endDate: string;
  accounts: TrialBalanceAccount[];
  byType: Record<string, TrialBalanceAccount[]>;
  totals: {
    totalDebit: number;
    totalCredit: number;
    difference: number;
  };
}

export interface ReportSection<T> {
  items: T[];
  total: number;
}

export interface ProfitLossResponse {
  startDate: string;
  endDate: string;
  revenue: ReportSection<TrialBalanceAccount>;
  costOfGoodsSold: ReportSection<TrialBalanceAccount>;
  grossProfit: number;
  operatingExpenses: ReportSection<TrialBalanceAccount>;
  operatingProfit: number;
  otherRevenue?: ReportSection<TrialBalanceAccount>;
  otherExpenses: ReportSection<TrialBalanceAccount>;
  netProfit: number;
}

export interface BalanceSheetAccount {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType?: string;
  totalDebit?: number;
  totalCredit?: number;
  balance: number;
}

export interface BalanceSheetResponse {
  asOfDate: string;
  assets: ReportSection<BalanceSheetAccount>;
  liabilities: ReportSection<BalanceSheetAccount>;
  equity: ReportSection<BalanceSheetAccount>;
  totals: {
    totalAssets: number;
    totalLiabilitiesAndEquity: number;
    difference: number;
  };
}

export interface CashFlowActivityItem {
  entryNumber?: string;
  description?: string;
  amount: number;
  date?: string;
  category?: string;
  isInflow?: boolean;
}

export interface CashFlowResponse {
  startDate: string;
  endDate: string;
  openingBalance: number;
  operatingActivities: ReportSection<CashFlowActivityItem>;
  investingActivities: ReportSection<CashFlowActivityItem>;
  financingActivities: ReportSection<CashFlowActivityItem>;
  netChange: number;
  netCashFlow?: number;
  closingBalance: number;
}

export interface GeneralLedgerEntry {
  id?: string;
  entryId?: string;
  journalEntryId?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  entryNumber?: string;
  entryDate?: string;
  date?: string;
  description?: string;
  lineDescription?: string;
  referenceType?: string;
  referenceNumber?: string;
  debitAmount?: number;
  creditAmount?: number;
  debit_amount?: number;
  credit_amount?: number;
  balance?: number;
  runningBalance?: number;
  account?: ChartOfAccount;
}

export interface GeneralLedgerResponse {
  account?: ChartOfAccount;
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  startDate?: string;
  endDate?: string;
  openingBalance?: number;
  entries: GeneralLedgerEntry[];
  closingBalance?: number;
  totalDebit?: number;
  totalCredit?: number;
}

// ==================== Cash Transfers ====================

export interface CashTransfer {
  id: string;
  entryNumber: string;
  transferDate: string;
  fromAccount: { id: string; code: string; name: string } | null;
  toAccount: { id: string; code: string; name: string } | null;
  amount: number;
  fromBalanceBefore: number | null;
  fromBalanceAfter: number | null;
  toBalanceBefore: number | null;
  toBalanceAfter: number | null;
  description: string;
  notes?: string | null;
  status: string;
  journalEntryId: string;
  createdAt: string;
  attachmentFileName?: string | null;
  attachmentMimeType?: string | null;
  attachmentContentUrl?: string | null;
}

export interface CashTransferBalancePreview {
  accountId: string;
  asOfDate: string;
  branchId?: string | null;
  balance: number;
}

export interface CreateCashTransferDto {
  transfer_date: string;
  from_account_id: string;
  to_account_id: string;
  amount: number;
  description: string;
  branch_id?: string;
  notes?: string;
}

// ==================== Finance Service ====================

export const financeService = {
  // Chart of Accounts
  async getChartOfAccounts(params?: { includeInactive?: boolean }): Promise<ChartOfAccount[]> {
    try {
      const response = await api.get('/chart-of-accounts', {
        params: params?.includeInactive ? { includeInactive: 'true' } : undefined,
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getChartOfAccountById(id: string): Promise<ChartOfAccount> {
    try {
      const response = await api.get(`/chart-of-accounts/${id}`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getChartOfAccountBalances(
    id: string,
    params?: { branchId?: string; year?: string | number },
  ): Promise<CoaAccountBalancesResponse> {
    try {
      const response = await api.get(`/chart-of-accounts/${id}/balances`, { params });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getChartOfAccountsByType(type: string): Promise<ChartOfAccount[]> {
    try {
      const response = await api.get(`/chart-of-accounts/type/${type}`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async createChartOfAccount(data: CreateCoaAccountDto): Promise<ChartOfAccount> {
    try {
      const response = await api.post('/chart-of-accounts', data);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async updateChartOfAccount(id: string, data: UpdateCoaAccountDto): Promise<ChartOfAccount> {
    try {
      const response = await api.patch(`/chart-of-accounts/${id}`, data);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getNextCoaCode(parentId: string): Promise<NextCoaCodeResponse> {
    try {
      const response = await api.get('/chart-of-accounts/next-code', { params: { parentId } });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async seedChartOfAccounts() {
    try {
      const response = await api.post('/chart-of-accounts/seed');
      return response.data;
    } catch (error) {
      throw error;
    }
  },

  // COA Mappings
  async getCoaMappings(): Promise<CoaMappingsResponse> {
    try {
      const response = await api.get('/coa-mappings');
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async updateCoaMappings(payload: UpdateCoaMappingsPayload): Promise<CoaMappingsResponse> {
    try {
      const response = await api.put('/coa-mappings', payload);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async resetCoaMappings(): Promise<CoaMappingsResponse> {
    try {
      const response = await api.post('/coa-mappings/reset');
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  // Journal Entries
  async getJournalEntries(params?: {
    startDate?: string;
    endDate?: string;
    status?: string;
    entryType?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: JournalEntry[]; meta?: any }> {
    try {
      const response = await api.get('/journal-entries', { params });
      return response.data;
    } catch (error) {
      throw error;
    }
  },

  async getJournalEntryById(id: string): Promise<JournalEntry> {
    try {
      const response = await api.get(`/journal-entries/${id}`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async createJournalEntry(dto: CreateJournalEntryDto): Promise<JournalEntry> {
    try {
      const response = await api.post('/journal-entries', dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async updateJournalEntry(id: string, dto: UpdateJournalEntryDto): Promise<JournalEntry> {
    try {
      const response = await api.put(`/journal-entries/${id}`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async deleteJournalEntry(id: string): Promise<void> {
    try {
      await api.delete(`/journal-entries/${id}`);
    } catch (error) {
      throw error;
    }
  },

  async postJournalEntry(id: string): Promise<JournalEntry> {
    try {
      const response = await api.post(`/journal-entries/${id}/post`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async reverseJournalEntry(id: string, dto: ReverseJournalEntryDto): Promise<JournalEntry> {
    try {
      const response = await api.post(`/journal-entries/${id}/reverse`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  // Cash Transfers
  async getCashTransfers(params?: {
    startDate?: string;
    endDate?: string;
    search?: string;
    branchId?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: CashTransfer[]; meta?: any }> {
    const response = await api.get('/cash-transfers', { params });
    return response.data;
  },

  async createCashTransfer(data: CreateCashTransferDto): Promise<CashTransfer> {
    const response = await api.post('/cash-transfers', data);
    return response.data.data || response.data;
  },

  async reverseCashTransfer(
    id: string,
    data: { reverse_date: string; reason: string },
  ): Promise<JournalEntry> {
    const response = await api.post(`/cash-transfers/${id}/reverse`, data);
    return response.data.data || response.data;
  },

  async getCashTransferBalancePreview(params: {
    accountId: string;
    asOfDate: string;
    branchId?: string;
  }): Promise<CashTransferBalancePreview> {
    const response = await api.get('/cash-transfers/balance-preview', { params });
    return response.data.data || response.data;
  },

  async uploadCashTransferAttachment(id: string, file: File): Promise<CashTransfer> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post(`/cash-transfers/${id}/attachment`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data.data || response.data;
  },

  async deleteCashTransferAttachment(id: string): Promise<CashTransfer> {
    const response = await api.delete(`/cash-transfers/${id}/attachment`);
    return response.data.data || response.data;
  },

  // Expenses
  async getExpenses(params?: {
    page?: number;
    limit?: number;
    status?: ExpenseStatus;
    branchId?: string;
    departmentId?: string;
    startDate?: string;
    endDate?: string;
    dateBasis?: 'journal' | 'transaction';
    paymentMethod?: ExpensePaymentMethod;
    search?: string;
  }): Promise<{ data: Expense[]; meta?: any }> {
    try {
      const response = await api.get('/expenses', { params });
      return response.data;
    } catch (error) {
      throw error;
    }
  },

  async getExpenseById(id: string): Promise<Expense> {
    try {
      const response = await api.get(`/expenses/${id}`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async createExpense(dto: CreateExpenseDto): Promise<Expense> {
    try {
      const response = await api.post('/expenses', dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async updateExpense(id: string, dto: UpdateExpenseDto): Promise<Expense> {
    try {
      const response = await api.put(`/expenses/${id}`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async submitExpense(id: string): Promise<Expense> {
    try {
      const response = await api.post(`/expenses/${id}/submit`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async deleteExpense(id: string): Promise<void> {
    try {
      await api.delete(`/expenses/${id}`);
    } catch (error) {
      throw error;
    }
  },

  async uploadExpenseReceipt(id: string, file: File): Promise<Expense> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await api.post(`/expenses/${id}/receipt`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async approveExpense(id: string, dto: ApproveExpenseDto): Promise<Expense> {
    try {
      const response = await api.post(`/expenses/${id}/approve`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async rejectExpense(id: string, dto: RejectExpenseDto): Promise<Expense> {
    try {
      const response = await api.post(`/expenses/${id}/reject`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async payExpense(id: string, dto: PayExpenseDto | LegacyPayExpenseDto): Promise<Expense> {
    try {
      const response = await api.post(`/expenses/${id}/pay`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  // Petty Cash
  async getPettyCashFunds(params?: {
    branchId?: string;
    isActive?: boolean;
  }): Promise<PettyCashFund[]> {
    try {
      const response = await api.get('/petty-cash', { params });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getPettyCashFundById(id: string): Promise<PettyCashFund> {
    try {
      const response = await api.get(`/petty-cash/${id}`);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async createPettyCashFund(dto: CreatePettyCashFundDto): Promise<PettyCashFund> {
    try {
      const response = await api.post('/petty-cash', dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async recordPettyCashTransaction(
    fundId: string,
    dto: RecordPettyCashTransactionDto,
  ): Promise<PettyCashTransaction> {
    try {
      const response = await api.post(`/petty-cash/${fundId}/transactions`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async reconcilePettyCash(fundId: string, dto: ReconcilePettyCashDto): Promise<PettyCashFund> {
    try {
      const response = await api.post(`/petty-cash/${fundId}/reconcile`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  // Accounts Receivable
  async getARAgingReport(asOfDate?: string, branchId?: string): Promise<ARAgingReport[]> {
    try {
      const response = await api.get('/accounts-receivable', {
        params: { asOfDate, branchId },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getCustomerAR(customerId: string, branchId?: string): Promise<AccountsReceivable[]> {
    try {
      const response = await api.get(`/accounts-receivable/${customerId}`, {
        params: branchId ? { branchId } : undefined,
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async recordARPayment(arId: string, dto: RecordARPaymentDto): Promise<ARPayment> {
    try {
      const response = await api.post(`/accounts-receivable/${arId}/payment`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async writeOffAR(arId: string, dto: WriteOffARDto): Promise<AccountsReceivable> {
    try {
      const response = await api.post(`/accounts-receivable/${arId}/writeoff`, dto);
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  // Financial Reports
  async getTrialBalance(
    startDate: string,
    endDate: string,
    branch_id?: string,
  ): Promise<TrialBalanceResponse> {
    try {
      const response = await api.get('/financial-reports/trial-balance', {
        params: { startDate, endDate, branch_id },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getProfitLoss(
    startDate: string,
    endDate: string,
    branch_id?: string,
  ): Promise<ProfitLossResponse> {
    try {
      const response = await api.get('/financial-reports/profit-loss', {
        params: { startDate, endDate, branch_id },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getBalanceSheet(asOfDate: string, branch_id?: string): Promise<BalanceSheetResponse> {
    try {
      const response = await api.get('/financial-reports/balance-sheet', {
        params: { asOfDate, branch_id },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getCashFlow(
    startDate: string,
    endDate: string,
    branch_id?: string,
  ): Promise<CashFlowResponse> {
    try {
      const response = await api.get('/financial-reports/cash-flow', {
        params: { startDate, endDate, branch_id },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getGeneralLedger(params: {
    account_id: string;
    start_date: string;
    end_date: string;
    branch_id?: string;
  }): Promise<GeneralLedgerResponse> {
    try {
      const response = await api.get('/financial-reports/general-ledger', { params });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getARAgingReportForReports(asOfDate?: string): Promise<ARAgingReport[]> {
    try {
      const response = await api.get('/financial-reports/ar-aging', {
        params: { asOfDate },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },

  async getExpenseSummary(startDate: string, endDate: string): Promise<any> {
    try {
      const response = await api.get('/financial-reports/expense-summary', {
        params: { startDate, endDate },
      });
      return response.data.data || response.data;
    } catch (error) {
      throw error;
    }
  },
};
