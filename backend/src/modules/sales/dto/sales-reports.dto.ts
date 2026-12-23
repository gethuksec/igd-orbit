export type SalesReportArStatus = 'paid' | 'unpaid';

export interface SalesReportFilterQuery {
  dateFrom?: string;
  dateTo?: string;
  branchId?: string;
  warehouseId?: string;
  detailProduk?: boolean | string;
  supplierId?: string;
  batchNumber?: string;
  arStatus?: SalesReportArStatus;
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
  page?: number | string;
  limit?: number | string;
}

export interface SalesReportPeriod {
  from: string;
  to: string;
}

export interface SalesRecapItemRow {
  id: string;
  productId: string;
  barcode: string | null;
  sku: string | null;
  productName: string;
  unitName: string | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  unitCost: number;
  hpp: number;
  laba: number;
  batchNumber: string | null;
}

export interface SalesRecapRow {
  id: string;
  outletName: string;
  branchId: string;
  invoiceNumber: string;
  date: string;
  paymentTermName: string | null;
  salesPersonName?: string | null;
  customerName: string;
  status: string;
  paymentStatus: string;
  totalFaktur: number;
  totalHpp: number;
  laba: number;
  markupPct: number | null;
  items?: SalesRecapItemRow[];
}

export interface SalesRecapResponse {
  period: SalesReportPeriod;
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

export interface ProductStatRow {
  productId: string;
  barcode: string | null;
  sku: string | null;
  productName: string;
  unitName: string | null;
  totalQuantity: number;
  totalPenjualan: number;
}

export interface ProductStatsResponse {
  period: SalesReportPeriod;
  data: ProductStatRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
