import { api } from './api';

export interface SalesTransaction {
  id: string;
  transactionNumber: string;
  customerId?: string;
  customer?: { id: string; name: string; customerCode?: string };
  branch?: { id: string; name: string; code?: string };
  total?: number;
  totalPrice?: number;
  status: string;
  paymentStatus?: string;
  receiptNotes?: string;
  internalNotes?: string;
  isShipped?: boolean;
  expeditionId?: string | null;
  expeditionCode?: string | null;
  expeditionName?: string | null;
  expedition?: { id: string; code: string; name: string } | null;
  shippingCost?: number;
  shippingBearer?: 'BUYER' | 'NONE' | null;
  trackingNumber?: string | null;
  shippingAddress?: string | null;
  isTransferOutlet?: boolean;
  targetBranch?: { id: string; code: string; name: string } | null;
  targetWarehouse?: { id: string; code: string; name: string } | null;
  downPaymentAmount?: number;
  transferPurchaseOrder?: {
    id: string;
    poNumber: string;
    invoiceNumber: string;
    status: string;
  } | null;
  itemCount?: number;
  items?: Array<{
    id: string;
    productId: string;
    product?: { id: string; name: string; sku?: string };
    productName?: string;
    productSku?: string;
    quantity: number;
    unitPrice: number;
  }>;
  createdAt: string;
}

export interface CreateSalesTransactionDto {
  isShipped?: boolean;
  expeditionId?: string;
  shippingCost?: number;
  shippingBearer?: 'BUYER' | 'NONE';
  trackingNumber?: string;
  shippingAddress?: string;
}

export interface SalesTransactionListResponse {
  data: SalesTransaction[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ProductSearchResult {
  id: string;
  name: string;
  sku: string;
  sellingPrice: number;
  trackSerial?: boolean;
  stock?: {
    quantityAvailable: number;
    quantityReserved: number;
  };
  images?: string[];
}

export interface CustomerSearchResult {
  id: string;
  customerCode: string;
  name: string;
  phone: string;
  email?: string;
  tier?:
    | {
        code: string;
        name: string;
        discountPercentage?: number;
      }
    | string
    | null;
  creditLimit: number;
  creditUsed: number;
}

// ── XLSX transaction import: template → preview (read-only) → confirm (writes) ──
// Endpoints land with the BE import module; the Riwayat UI is wired-ready.
export type SalesDuplicateMode = 'skip' | 'overwrite';

export interface SalesImportPreviewRow {
  rowNumber: number;
  rowNumbers?: number[];
  transactionNumber?: string;
  customerCode?: string;
  barcode?: string;
  errors: string[];
  notes?: string[];
  isUpdate: boolean;
  skipped?: 'retur' | 'service';
  preview?: {
    itemCount?: number;
    items?: Array<{ productId: string; quantity: number; unitPrice: number; barcode?: string }>;
    branchId?: string;
    warehouseId?: string;
    customerId?: string;
    invoiceDate?: string | null;
    paymentMethod?: string;
    payment2Method?: string | null;
    nominal1?: number | null;
    nominal2?: number | null;
    kas1?: string | null;
    coaCode?: string | null;
    coaId?: string | null;
    outletName?: string;
    gudangName?: string;
    sales?: string;
    itemTotal?: number;
  };
}

export interface SalesImportPreview {
  rows: SalesImportPreviewRow[];
  validCount: number;
  errorCount: number;
  skippedRetur?: number;
  skippedService?: number;
}

export interface SalesImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: Array<{ row: number; error: string }>;
}

export const salesService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    branchId?: string;
    sort?: string;
    order?: 'asc' | 'desc';
  }): Promise<SalesTransactionListResponse> {
    const response = await api.get('/sales/transactions', { params });
    return response.data;
  },

  async getById(id: string): Promise<SalesTransaction> {
    const response = await api.get(`/sales/transactions/${id}`);
    return response.data.data || response.data;
  },

  async createTransaction(data: any): Promise<SalesTransaction> {
    const response = await api.post('/sales/transactions', data);
    return response.data.data || response.data;
  },

  async searchProducts(query: string, branchId?: string): Promise<ProductSearchResult[]> {
    const response = await api.get('/products', {
      params: { 
        search: query, 
        limit: 10,
        include: 'stock',
        ...(branchId ? { 'filter[branchId]': branchId } : {}),
      },
    });
    const products = response.data.data || [];
    
    // Transform to match ProductSearchResult interface with stock info
    return products.map((p: any) => {
      // Get stock for specific branch or total stock
      let stockInfo = null;
      if (branchId && p.stockSummary?.branches) {
        const branchStock = p.stockSummary.branches.find(
          (b: any) => b.branchId === branchId
        );
        if (branchStock) {
          stockInfo = {
            quantityAvailable: branchStock.available,
            quantityReserved: branchStock.reserved,
          };
        }
      }
      
      // Fallback to total stock if no branch-specific stock
      if (!stockInfo && p.stockSummary) {
        stockInfo = {
          quantityAvailable: p.stockSummary.totalAvailable - p.stockSummary.totalReserved,
          quantityReserved: p.stockSummary.totalReserved,
        };
      }
      
      // Fallback to totalStock if no stockSummary
      if (!stockInfo) {
        stockInfo = {
          quantityAvailable: p.totalStock || 0,
          quantityReserved: 0,
        };
      }
      
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        sellingPrice: p.sellingPrice || p.effectivePrice || 0,
        trackSerial: p.trackSerial || false,
        stock: stockInfo,
        images: p.images || [],
      };
    });
  },

  async getProductByBarcode(barcode: string, branchId?: string): Promise<ProductSearchResult | null> {
    try {
      const response = await api.get('/products', {
        params: { 
          search: barcode, 
          limit: 1,
          include: 'stock',
          ...(branchId ? { 'filter[branchId]': branchId } : {}),
        },
      });
      const products = response.data.data || [];
      const product = products.find((p: any) => p.sku === barcode || p.barcode === barcode);
      
      if (!product) return null;
      
      // Transform stock info similar to searchProducts
      let stockInfo = null;
      if (branchId && product.stockSummary?.branches) {
        const branchStock = product.stockSummary.branches.find(
          (b: any) => b.branchId === branchId
        );
        if (branchStock) {
          stockInfo = {
            quantityAvailable: branchStock.available,
            quantityReserved: branchStock.reserved,
          };
        }
      }
      
      if (!stockInfo && product.stockSummary) {
        stockInfo = {
          quantityAvailable: product.stockSummary.totalAvailable - product.stockSummary.totalReserved,
          quantityReserved: product.stockSummary.totalReserved,
        };
      }
      
      if (!stockInfo) {
        stockInfo = {
          quantityAvailable: product.totalStock || 0,
          quantityReserved: 0,
        };
      }
      
      return {
        id: product.id,
        name: product.name,
        sku: product.sku,
        sellingPrice: product.sellingPrice || product.effectivePrice || 0,
        trackSerial: product.trackSerial || false,
        stock: stockInfo,
        images: product.images || [],
      };
    } catch {
      return null;
    }
  },

  async searchCustomers(query: string): Promise<CustomerSearchResult[]> {
    const response = await api.get('/customers', {
      params: { search: query, limit: 10 },
    });
    return response.data.data || [];
  },

  async getHeldTransactions(branchId: string): Promise<SalesTransaction[]> {
    const response = await api.get('/sales/transactions', {
      params: { status: 'held', branchId },
    });
    return response.data.data || [];
  },

  async holdTransaction(transactionId: string, reference?: string): Promise<void> {
    await api.post(`/sales/transactions/${transactionId}/hold`, { reference });
  },

  async resumeTransaction(transactionId: string): Promise<SalesTransaction> {
    const response = await api.post(`/sales/transactions/${transactionId}/resume`);
    return response.data.data || response.data;
  },

  async generateReceipt(transactionId: string): Promise<Blob> {
    const response = await api.post(`/sales/transactions/${transactionId}/receipt`);
    return response.data;
  },

  // IGDERP-241 (D5): 80mm thermal receipt PDF via Gotenberg (generate-on-download).
  async downloadReceiptPdf(transactionId: string): Promise<{ blob: Blob; filename: string }> {
    const response = await api.post(`/sales/transactions/${transactionId}/receipt.pdf`, {}, { responseType: 'blob' });
    const disposition: string = response.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename="?([^";]+)"?/);
    return { blob: response.data, filename: match?.[1] || `Nota-${transactionId}.pdf` };
  },

  async voidTransaction(transactionId: string, reason: string): Promise<void> {
    await api.post(`/sales/transactions/${transactionId}/void`, { reason });
  },

  // === Deposit-related API methods ===

  async createReturnDeposit(data: { customerId: string; amount: number; referenceId?: string; notes?: string }): Promise<any> {
    const response = await api.post('/customer-deposits/return-credit', {
      ...data,
      type: 'return_credit',
    });
    return response.data;
  },

  async getDepositBalance(customerId: string): Promise<number> {
    const response = await api.get(`/customer-deposits/balance/${customerId}`);
    return response.data.balance;
  },

  async getDepositHistory(
    customerId: string,
    params?: { page?: number; limit?: number; direction?: string; search?: string; dateFrom?: string; dateTo?: string },
  ): Promise<{ data: any[]; meta: any }> {
    const response = await api.get(`/customer-deposits/history/${customerId}`, { params });
    return response.data;
  },

  async useDeposit(customerId: string, amount: number, referenceTransactionId?: string): Promise<any> {
    const response = await api.post('/customer-deposits/use', { customerId, amount, referenceTransactionId });
    return response.data;
  },

  async refundDeposit(customerId: string, amount: number, notes?: string): Promise<any> {
    const response = await api.post('/customer-deposits/refund', { customerId, amount, notes });
    return response.data;
  },

  // === Sales Return (IGDERP-85) ===

  async createReturn(data: {
    transactionId: string;
    reason: string;
    settlementType: 'cash' | 'exchange';
    refundMethod?: string;
    coaId?: string;
  }): Promise<any> {
    const response = await api.post('/sales-returns', data);
    return response.data;
  },

  async getReturns(params?: { page?: number; limit?: number; search?: string; transactionId?: string }): Promise<any> {
    const response = await api.get('/sales-returns', { params });
    return response.data;
  },

  async getReturnByTransaction(transactionId: string): Promise<any> {
    const response = await api.get(`/sales-returns/by-transaction/${transactionId}`);
    return response.data;
  },

  // ── XLSX import: template → preview (read-only) → confirm (writes) ──
  async downloadSalesImportTemplate(): Promise<Blob> {
    const response = await api.get('/sales/transactions/import/template', { responseType: 'blob' });
    return response.data;
  },

  async previewSalesImport(file: File): Promise<SalesImportPreview> {
    const form = new FormData();
    form.append('file', file);
    const response = await api.post('/sales/transactions/import/preview', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  async confirmSalesImport(payload: {
    fileName: string;
    rows: Array<{
      rowNumbers: number[];
      transactionNumber?: string;
      customerCode?: string;
      barcode?: string;
      detail?: SalesImportPreviewRow['preview'];
    }>;
    duplicateMode: SalesDuplicateMode;
    bypassDepositBalance?: boolean;
  }): Promise<SalesImportResult> {
    const response = await api.post('/sales/transactions/import/confirm', payload);
    return response.data;
  },
};
