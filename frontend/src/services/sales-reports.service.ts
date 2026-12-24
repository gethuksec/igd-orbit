import { api } from './api';

export interface SalesReportFilters {
  dateFrom?: string;
  dateTo?: string;
  branchId?: string;
  warehouseId?: string;
  detailProduk?: 'true' | 'false' | '';
  supplierId?: string;
  batchNumber?: string;
  arStatus?: string;
  transactionType?: string;
  customerTypeId?: string;
  customerTierId?: string;
  customerId?: string;
  invoiceNumber?: string;
  paymentTermId?: string;
  paymentMethod?: string;
  cashAccountId?: string;
  cashierId?: string;
  salesPersonId?: string;
  status?: string;
  notes?: string;
  country?: string;
  province?: string;
  city?: string;
  subdistrict?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface SalesRecapItem {
  id: string;
  productId: string;
  barcode?: string | null;
  sku?: string | null;
  productName: string;
  unitName?: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  subtotal: number;
  unitCost?: number;
  hpp?: number;
  laba?: number;
  markupPct?: number | null;
}

export interface SalesRecapRow {
  id: string;
  outletName: string;
  branchId: string;
  invoiceNumber: string;
  date: string | null;
  paymentTermName: string | null;
  customerName: string | null;
  status: string;
  paymentStatus: string;
  totalFaktur: number;
  totalHpp: number;
  laba: number;
  markupPct: number | null;
  items?: SalesRecapItem[];
}

export interface SalesRecapResponse {
  period: { from: string; to: string };
  summary: {
    totalPenjualan: number;
    totalLaba: number;
    totalTransaksi: number;
  };
  data: SalesRecapRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SalesProductStatRow {
  productId: string;
  barcode?: string | null;
  sku: string;
  productName: string;
  unitName?: string | null;
  totalQuantity: number;
  totalPenjualan: number;
}

export interface SalesProductStatsResponse {
  period: { from: string; to: string };
  data: SalesProductStatRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SalesInvoiceDetail {
  id: string;
  invoiceNumber: string;
  date: string;
  dueDate: string | null;
  status: string;
  paymentStatus: string;
  transactionType: string;
  branch: {
    id: string;
    name: string;
    phone: string | null;
    address: string | null;
  };
  warehouseId: string | null;
  customer: {
    id: string;
    name: string;
    phone: string | null;
    address: string | null;
  };
  salesPersonName: string | null;
  cashierName: string | null;
  paymentTermName: string | null;
  notes: string | null;
  isShipped?: boolean;
  expeditionId?: string | null;
  expeditionCode?: string | null;
  expeditionName?: string | null;
  shippingCost?: number;
  shippingBearer?: 'BUYER' | 'NONE' | null;
  trackingNumber?: string | null;
  shippingAddress?: string | null;
  items: Array<{
    id: string;
    productId: string;
    barcode: string | null;
    sku: string;
    productName: string;
    unitName: string | null;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    subtotal: number;
  }>;
  totalQty: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalFaktur: number;
  payments: Array<{
    id: string;
    label: string;
    method: string;
    amount: number;
    paidAt: string | null;
  }>;
  totalTerbayar: number;
}

export interface SalesProfitItem {
  id: string;
  productId: string;
  barcode: string | null;
  sku: string;
  productName: string;
  unitName: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  subtotal: number;
  unitCost: number;
  hpp: number;
  subLaba: number;
  markupPct: number | null;
}

export interface SalesInvoiceProfit {
  id: string;
  invoiceNumber: string;
  date: string;
  dueDate: string | null;
  branch: {
    id: string;
    name: string;
    phone: string | null;
    address: string | null;
  };
  customer: {
    id: string;
    name: string;
    phone: string | null;
  };
  salesPersonName: string | null;
  paymentTermName: string | null;
  items: SalesProfitItem[];
  subtotal: number;
  discountAmount: number;
  totalFaktur: number;
  totalHpp: number;
  totalLaba: number;
  totalMarkupPct: number | null;
}

export interface SalesTransactionLedgerRow {
  no: number;
  journalEntryId: string;
  voucherNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  accountCode: string;
  accountName: string;
  description: string;
  debit: number;
  credit: number;
  paymentMethodLabel: string | null;
}

export interface SalesInvoiceTransactions {
  id: string;
  invoiceNumber: string;
  totalFaktur: number;
  totalTerbayar: number;
  rows: SalesTransactionLedgerRow[];
}

export interface SalesJournalLine {
  no: number;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  description: string;
}

export interface SalesJournalDetail {
  id: string;
  entryNumber: string;
  branchName: string | null;
  entryDate: string;
  status: string;
  operatorName: string | null;
  description: string;
  createdAt: string;
  updatedAt: string;
  linkedInvoice: {
    id: string;
    invoiceNumber: string;
    totalFaktur: number;
  } | null;
  lines: SalesJournalLine[];
  totalDebit: number;
  totalCredit: number;
}

function stripEmptyParams(params: SalesReportFilters): Record<string, string | number> {
  const cleaned: Record<string, string | number> = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    cleaned[key] = value;
  });
  return cleaned;
}

export const salesReportsService = {
  async getRecap(params: SalesReportFilters = {}): Promise<SalesRecapResponse> {
    const response = await api.get<SalesRecapResponse>('/sales-reports/recap', {
      params: stripEmptyParams(params),
    });
    return response.data;
  },

  async exportRecap(params: SalesReportFilters = {}): Promise<Blob> {
    const response = await api.get<Blob>('/sales-reports/recap/export', {
      params: stripEmptyParams(params),
      responseType: 'blob',
    });
    return response.data;
  },

  async getProductStats(params: SalesReportFilters = {}): Promise<SalesProductStatsResponse> {
    const response = await api.get<SalesProductStatsResponse>('/sales-reports/product-stats', {
      params: stripEmptyParams(params),
    });
    return response.data;
  },

  async exportProductStats(params: SalesReportFilters = {}): Promise<Blob> {
    const response = await api.get<Blob>('/sales-reports/product-stats/export', {
      params: stripEmptyParams(params),
      responseType: 'blob',
    });
    return response.data;
  },

  async getInvoice(id: string): Promise<SalesInvoiceDetail> {
    const response = await api.get<SalesInvoiceDetail>(`/sales-reports/invoices/${id}`);
    return response.data;
  },

  async exportInvoice(id: string): Promise<Blob> {
    const response = await api.get<Blob>(`/sales-reports/invoices/${id}/export`, {
      responseType: 'blob',
    });
    return response.data;
  },

  async exportInvoicePdf(id: string): Promise<{ blob: Blob; filename: string }> {
    const response = await api.get<Blob>(`/sales-reports/invoices/${id}/pdf`, {
      responseType: 'blob',
    });
    const disposition: string = response.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename="?([^";]+)"?/);
    return { blob: response.data, filename: match?.[1] || `nota-penjualan-${id}.pdf` };
  },

  async getInvoiceProfit(id: string): Promise<SalesInvoiceProfit> {
    const response = await api.get<SalesInvoiceProfit>(`/sales-reports/invoices/${id}/profit`);
    return response.data;
  },

  async getInvoiceTransactions(id: string): Promise<SalesInvoiceTransactions> {
    const response = await api.get<SalesInvoiceTransactions>(
      `/sales-reports/invoices/${id}/transactions`,
    );
    return response.data;
  },

  async getJournal(id: string): Promise<SalesJournalDetail> {
    const response = await api.get<SalesJournalDetail>(`/sales-reports/journals/${id}`);
    return response.data;
  },
};
