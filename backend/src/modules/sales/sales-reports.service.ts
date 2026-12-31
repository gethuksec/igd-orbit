import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { BranchFilter } from '../../common/branch-access.util';
import {
  ProductStatRow,
  ProductStatsResponse,
  SalesRecapItemRow,
  SalesRecapResponse,
  SalesRecapRow,
  SalesReportFilterQuery,
  SalesReportPeriod,
} from './dto/sales-reports.dto';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface ResolvedPeriod extends SalesReportPeriod {
  start: Date;
  end: Date;
  invoiceStart: Date;
  invoiceEnd: Date;
}

interface RecapRowInternal extends SalesRecapRow {
  items?: SalesRecapItemRow[];
}

@Injectable()
export class SalesReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private roundQuantity(value: number): number {
    return Math.round((value + Number.EPSILON) * 1000) / 1000;
  }

  private toNumber(value: any): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return value;
    if (typeof value?.toNumber === 'function') return value.toNumber();
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private resolveItemUnitCost(
    item: any,
    movementUnitCost?: number | null,
    productCostPrice?: unknown,
  ): number {
    const itemUnitCost = (item as { unitCost?: unknown })?.unitCost;
    if (itemUnitCost !== null && itemUnitCost !== undefined) {
      return this.toNumber(itemUnitCost);
    }
    if (movementUnitCost !== null && movementUnitCost !== undefined) {
      return this.toNumber(movementUnitCost);
    }
    return this.toNumber(productCostPrice ?? 0);
  }

  private clean(value?: string | null): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private resolvePeriod(dateFrom?: string, dateTo?: string): ResolvedPeriod {
    const wibNow = new Date(Date.now() + WIB_OFFSET_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = wibNow.getUTCFullYear();
    const month = pad(wibNow.getUTCMonth() + 1);
    const day = pad(wibNow.getUTCDate());

    const from = this.clean(dateFrom) || `${year}-${month}-01`;
    const to = this.clean(dateTo) || `${year}-${month}-${day}`;

    if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to)) {
      throw new BadRequestException('Format tanggal harus YYYY-MM-DD');
    }

    // createdAt is a timestamp: use WIB day boundaries (UTC+7).
    const start = new Date(`${from}T00:00:00.000+07:00`);
    const end = new Date(`${to}T23:59:59.999+07:00`);
    // invoiceDate is a @db.Date column: values map to UTC calendar dates.
    const invoiceStart = new Date(`${from}T00:00:00.000Z`);
    const invoiceEnd = new Date(`${to}T23:59:59.999Z`);
    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      Number.isNaN(invoiceStart.getTime()) ||
      Number.isNaN(invoiceEnd.getTime())
    ) {
      throw new BadRequestException('Format tanggal harus YYYY-MM-DD');
    }

    return { from, to, start, end, invoiceStart, invoiceEnd };
  }

  private parsePagination(query: SalesReportFilterQuery): {
    page: number;
    limit: number;
  } {
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const limit = Math.min(
      100,
      Math.max(1, Math.floor(Number(query.limit) || 10)),
    );
    return { page, limit };
  }

  private isDetailProduk(query: SalesReportFilterQuery): boolean {
    return (
      query.detailProduk === true ||
      String(query.detailProduk ?? '').toLowerCase() === 'true'
    );
  }

  private async resolveCashAccountTransactionIds(
    cashAccountId: string,
  ): Promise<string[]> {
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        referenceType: { in: ['sales_transaction', 'pos_sale'] },
        lines: { some: { accountId: cashAccountId } },
      },
      select: { referenceId: true },
    });
    return [
      ...new Set(
        (entries ?? [])
          .map((entry: any) => entry?.referenceId)
          .filter((id: any): id is string => typeof id === 'string' && !!id),
      ),
    ];
  }

  private async buildTransactionWhere(
    branchFilter: BranchFilter | undefined,
    query: SalesReportFilterQuery,
    options: {
      forceCompleted?: boolean;
      includeSearch?: boolean;
      includeItemFilters?: boolean;
    } = {},
  ): Promise<{ where: any; period: ResolvedPeriod }> {
    const period = this.resolvePeriod(query.dateFrom, query.dateTo);
    const where: any = {};
    const and: any[] = [];

    if (branchFilter?.branchId) {
      where.branchId = branchFilter.branchId;
    } else if (branchFilter?.branchIds?.length) {
      where.branchId = { in: branchFilter.branchIds };
    }

    const warehouseId = this.clean(query.warehouseId);
    if (warehouseId) where.warehouseId = warehouseId;

    const customerTypeId = this.clean(query.customerTypeId);
    if (customerTypeId) where.customerTypeId = customerTypeId;

    const customerId = this.clean(query.customerId);
    if (customerId) where.customerId = customerId;

    const paymentTermId = this.clean(query.paymentTermId);
    if (paymentTermId) where.paymentTermId = paymentTermId;

    const cashierId = this.clean(query.cashierId);
    if (cashierId) where.cashierId = cashierId;

    const salesPersonId = this.clean(query.salesPersonId);
    if (salesPersonId) where.salesPersonId = salesPersonId;

    const transactionType = this.clean(query.transactionType);
    if (transactionType) where.transactionType = transactionType;

    if (options.forceCompleted) {
      where.status = 'completed';
    } else {
      const status = this.clean(query.status);
      where.status = status || 'completed';
    }

    const arStatus = this.clean(query.arStatus as string);
    if (arStatus === 'paid') {
      where.paymentStatus = 'paid';
    } else if (arStatus === 'unpaid') {
      where.paymentStatus = { in: ['pending', 'partial'] };
    }

    const customerWhere: any = {};
    const customerTierId = this.clean(query.customerTierId);
    if (customerTierId) customerWhere.tierId = customerTierId;

    const locationFields: Array<keyof SalesReportFilterQuery> = [
      'country',
      'province',
      'city',
      'subdistrict',
    ];
    for (const field of locationFields) {
      const value = this.clean(query[field] as string | undefined);
      if (value) {
        customerWhere[field] = { contains: value, mode: 'insensitive' };
      }
    }
    if (Object.keys(customerWhere).length > 0) {
      where.customer = customerWhere;
    }

    const paymentMethod = this.clean(query.paymentMethod);
    if (paymentMethod) {
      where.payments = { some: { paymentMethod } };
    }

    const invoiceNumber = this.clean(query.invoiceNumber);
    if (invoiceNumber) {
      where.transactionNumber = {
        contains: invoiceNumber,
        mode: 'insensitive',
      };
    }

    const cashAccountId = this.clean(query.cashAccountId);
    if (cashAccountId) {
      const ids = await this.resolveCashAccountTransactionIds(cashAccountId);
      where.id = { in: ids };
    }

    and.push({
      OR: [
        {
          invoiceDate: {
            gte: period.invoiceStart,
            lte: period.invoiceEnd,
          },
        },
        {
          invoiceDate: null,
          createdAt: {
            gte: period.start,
            lte: period.end,
          },
        },
      ],
    });

    if (options.includeItemFilters !== false) {
      const supplierId = this.clean(query.supplierId);
      if (supplierId) {
        and.push({ items: { some: { product: { supplierId } } } });
      }
      const batchNumber = this.clean(query.batchNumber);
      if (batchNumber) {
        and.push({
          items: {
            some: {
              batchNumber: { contains: batchNumber, mode: 'insensitive' },
            },
          },
        });
      }
    }

    const notes = this.clean(query.notes);
    if (notes) {
      and.push({
        OR: [
          { receiptNotes: { contains: notes, mode: 'insensitive' } },
          { internalNotes: { contains: notes, mode: 'insensitive' } },
        ],
      });
    }

    const search = this.clean(query.search);
    if (search && options.includeSearch !== false) {
      and.push({
        OR: [
          { transactionNumber: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { branch: { name: { contains: search, mode: 'insensitive' } } },
        ],
      });
    }

    if (and.length > 0) {
      where.AND = and;
    }

    return { where, period };
  }

  private async loadPaymentTermNames(
    transactions: any[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        transactions
          .map((tx) => tx?.paymentTermId)
          .filter((id: any): id is string => typeof id === 'string' && !!id),
      ),
    ];
    const map = new Map<string, string>();
    if (
      ids.length === 0 ||
      typeof (this.prisma as any).paymentTerm?.findMany !== 'function'
    ) {
      return map;
    }
    const rows = await this.prisma.paymentTerm.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    for (const row of rows ?? []) {
      if (row?.id && row?.name !== undefined && row?.name !== null) {
        map.set(row.id, row.name);
      }
    }
    return map;
  }

  private async loadSalesPersonNames(
    transactions: any[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        transactions
          .map((tx) => tx?.salesPersonId)
          .filter((id: any): id is string => typeof id === 'string' && !!id),
      ),
    ];
    const map = new Map<string, string>();
    if (
      ids.length === 0 ||
      typeof (this.prisma as any).user?.findMany !== 'function'
    ) {
      return map;
    }
    const rows = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
    });
    for (const row of rows ?? []) {
      if (row?.id && row?.fullName) {
        map.set(row.id, row.fullName);
      }
    }
    return map;
  }

  private async loadUnitCostMap(
    transactionIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (transactionIds.length === 0) return map;

    const movements = await this.prisma.stockMovement.findMany({
      where: {
        referenceType: 'SALE',
        movementType: 'OUT',
        referenceId: { in: transactionIds },
      },
      select: {
        referenceId: true,
        productId: true,
        quantityChange: true,
        unitCost: true,
      },
    });

    const totals = new Map<
      string,
      {
        weightedCost: number;
        weight: number;
        simpleCost: number;
        count: number;
      }
    >();

    for (const movement of movements ?? []) {
      const referenceId = movement?.referenceId;
      const productId = movement?.productId;
      const rawCost = movement?.unitCost;
      if (
        !referenceId ||
        !productId ||
        rawCost === null ||
        rawCost === undefined
      ) {
        continue;
      }
      const cost = this.toNumber(rawCost);
      if (!Number.isFinite(cost)) continue;

      const quantity = Math.abs(this.toNumber(movement?.quantityChange));
      const weight = quantity > 0 ? quantity : 1;
      const key = `${referenceId}::${productId}`;
      const current = totals.get(key) ?? {
        weightedCost: 0,
        weight: 0,
        simpleCost: 0,
        count: 0,
      };
      current.weightedCost += cost * weight;
      current.weight += weight;
      current.simpleCost += cost;
      current.count += 1;
      totals.set(key, current);
    }

    for (const [key, value] of totals.entries()) {
      if (value.weight > 0) {
        map.set(key, value.weightedCost / value.weight);
      } else if (value.count > 0) {
        map.set(key, value.simpleCost / value.count);
      }
    }

    return map;
  }

  private async buildRecapRows(
    branchFilter: BranchFilter,
    query: SalesReportFilterQuery,
  ): Promise<{
    period: SalesReportPeriod;
    rows: RecapRowInternal[];
    summary: SalesRecapResponse['summary'];
  }> {
    const { where, period } = await this.buildTransactionWhere(
      branchFilter,
      query,
    );
    const detailProduk = this.isDetailProduk(query);

    const transactions = await this.prisma.salesTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        branch: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                barcode: true,
                costPrice: true,
                unit: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });

    const txList = transactions ?? [];
    const txIds = txList.map((tx: any) => tx.id).filter(Boolean);
    const [unitCostMap, paymentTermNames, salesPersonNames] = await Promise.all(
      [
        this.loadUnitCostMap(txIds),
        this.loadPaymentTermNames(txList),
        this.loadSalesPersonNames(txList),
      ],
    );

    let totalPenjualan = 0;
    let totalLaba = 0;

    const rows: RecapRowInternal[] = txList.map((tx: any) => {
      const rawItems: any[] = Array.isArray(tx.items) ? tx.items : [];
      const mappedItems: SalesRecapItemRow[] = rawItems.map((item: any) => {
        const quantity = this.toNumber(item.quantity);
        const unitPrice = this.roundMoney(this.toNumber(item.unitPrice));
        const subtotal = this.roundMoney(this.toNumber(item.subtotal));
        const movementKey = `${tx.id}::${item.productId}`;
        const movementUnitCost = unitCostMap.get(movementKey);
        const unitCost = this.roundMoney(
          this.resolveItemUnitCost(
            item,
            movementUnitCost,
            item.product?.costPrice,
          ),
        );
        const hpp = this.roundMoney(quantity * unitCost);
        const laba = this.roundMoney(subtotal - hpp);
        return {
          id: item.id,
          productId: item.productId,
          barcode: item.product?.barcode ?? null,
          sku: item.product?.sku ?? item.productSku ?? null,
          productName: item.product?.name ?? item.productName ?? '',
          unitName: item.product?.unit?.name ?? null,
          quantity,
          unitPrice,
          subtotal,
          unitCost,
          hpp,
          laba,
          batchNumber: item.batchNumber ?? null,
        };
      });

      const totalHpp = this.roundMoney(
        mappedItems.reduce((sum, item) => sum + item.hpp, 0),
      );
      const subtotalTx = this.toNumber(tx.subtotal);
      const discountAmount = this.toNumber(tx.discountAmount);
      const netRevenue = subtotalTx - discountAmount;
      const laba = this.roundMoney(netRevenue - totalHpp);
      const markupPct =
        totalHpp > 0 ? Number(((laba / totalHpp) * 100).toFixed(2)) : null;
      const totalFaktur = this.roundMoney(this.toNumber(tx.total));

      totalPenjualan += totalFaktur;
      totalLaba += laba;

      const effectiveDate = tx.invoiceDate ?? tx.createdAt;
      const row: RecapRowInternal = {
        id: tx.id,
        outletName: tx.branch?.name ?? '',
        branchId: tx.branchId,
        invoiceNumber: tx.transactionNumber,
        date: effectiveDate ? new Date(effectiveDate).toISOString() : '',
        paymentTermName: tx.paymentTermId
          ? (paymentTermNames.get(tx.paymentTermId) ?? null)
          : null,
        salesPersonName: tx.salesPersonId
          ? (salesPersonNames.get(tx.salesPersonId) ?? null)
          : null,
        customerName: tx.customer?.name ?? '',
        status: tx.status,
        paymentStatus: tx.paymentStatus,
        totalFaktur,
        totalHpp,
        laba,
        markupPct,
      };
      if (detailProduk) {
        row.items = mappedItems;
      }
      return row;
    });

    return {
      period: { from: period.from, to: period.to },
      rows,
      summary: {
        totalPenjualan: this.roundMoney(totalPenjualan),
        totalLaba: this.roundMoney(totalLaba),
        totalTransaksi: rows.length,
      },
    };
  }

  async getRecap(
    branchFilter: BranchFilter,
    query: SalesReportFilterQuery = {},
  ): Promise<SalesRecapResponse> {
    const { page, limit } = this.parsePagination(query);
    const report = await this.buildRecapRows(branchFilter, query);
    const total = report.rows.length;
    const startIndex = (page - 1) * limit;

    return {
      period: report.period,
      summary: report.summary,
      data: report.rows.slice(startIndex, startIndex + limit),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exportRecap(
    branchFilter: BranchFilter,
    query: SalesReportFilterQuery = {},
  ): Promise<{ buffer: Buffer; filename: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const detailProduk = this.isDetailProduk(query);
    const report = await this.buildRecapRows(branchFilter, query);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';
    const ws = wb.addWorksheet('Rekap Penjualan');

    const columns: Array<{ header: string; key: string; width: number }> = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Outlet', key: 'outletName', width: 24 },
      { header: 'No Faktur', key: 'invoiceNumber', width: 24 },
      { header: 'Tanggal', key: 'date', width: 22 },
      { header: 'Termin Pembayaran', key: 'paymentTermName', width: 22 },
      { header: 'Sales Person', key: 'salesPersonName', width: 22 },
      { header: 'Customer', key: 'customerName', width: 26 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Status Bayar', key: 'paymentStatus', width: 16 },
      { header: 'Total Faktur', key: 'totalFaktur', width: 16 },
      { header: 'Total HPP', key: 'totalHpp', width: 16 },
      { header: 'Laba', key: 'laba', width: 16 },
      { header: 'Markup (%)', key: 'markupPct', width: 12 },
    ];

    if (detailProduk) {
      columns.push(
        { header: 'Produk', key: 'productName', width: 28 },
        { header: 'SKU', key: 'sku', width: 18 },
        { header: 'Barcode', key: 'barcode', width: 18 },
        { header: 'Satuan', key: 'unitName', width: 12 },
        { header: 'Qty', key: 'quantity', width: 10 },
        { header: 'Harga Satuan', key: 'unitPrice', width: 16 },
        { header: 'Subtotal Item', key: 'itemSubtotal', width: 16 },
        { header: 'HPP Item', key: 'itemHpp', width: 16 },
        { header: 'Laba Item', key: 'itemLaba', width: 16 },
      );
    }

    ws.columns = columns;
    ws.getRow(1).font = { bold: true };

    report.rows.forEach((row, index) => {
      const base = {
        outletName: row.outletName,
        invoiceNumber: row.invoiceNumber,
        date: row.date,
        paymentTermName: row.paymentTermName ?? '',
        salesPersonName: row.salesPersonName ?? '',
        customerName: row.customerName,
        status: row.status,
        paymentStatus: row.paymentStatus,
        totalFaktur: row.totalFaktur,
        totalHpp: row.totalHpp,
        laba: row.laba,
        markupPct: row.markupPct ?? '',
      };

      if (!detailProduk) {
        ws.addRow({ no: index + 1, ...base });
        return;
      }

      const items = row.items ?? [];
      if (items.length === 0) {
        ws.addRow({ no: index + 1, ...base });
        return;
      }

      items.forEach((item, itemIndex) => {
        ws.addRow({
          no: itemIndex === 0 ? index + 1 : '',
          ...base,
          productName: item.productName,
          sku: item.sku ?? '',
          barcode: item.barcode ?? '',
          unitName: item.unitName ?? '',
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          itemSubtotal: item.subtotal,
          itemHpp: item.hpp,
          itemLaba: item.laba,
        });
      });
    });

    const totalHpp = this.roundMoney(
      report.rows.reduce((sum, row) => sum + row.totalHpp, 0),
    );
    const totalRow = ws.addRow({
      no: '',
      invoiceNumber: 'Total',
      totalFaktur: report.summary.totalPenjualan,
      totalHpp,
      laba: report.summary.totalLaba,
    });
    totalRow.font = { bold: true };

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer,
      filename: `sales-recap-${report.period.from}-sd-${report.period.to}.xlsx`,
    };
  }

  private async buildProductStats(
    branchFilter: BranchFilter,
    query: SalesReportFilterQuery,
  ): Promise<{
    period: SalesReportPeriod;
    rows: ProductStatRow[];
  }> {
    const { where, period } = await this.buildTransactionWhere(
      branchFilter,
      query,
      {
        forceCompleted: true,
        includeSearch: false,
        includeItemFilters: false,
      },
    );

    const itemWhere: any = { transaction: where };
    const batchNumber = this.clean(query.batchNumber);
    if (batchNumber) {
      itemWhere.batchNumber = {
        contains: batchNumber,
        mode: 'insensitive',
      };
    }

    const productWhere: any = {};
    const supplierId = this.clean(query.supplierId);
    if (supplierId) productWhere.supplierId = supplierId;

    const search = this.clean(query.search);
    if (search) {
      productWhere.OR = [
        { barcode: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (Object.keys(productWhere).length > 0) {
      itemWhere.product = productWhere;
    }

    const items = await this.prisma.salesTransactionItem.findMany({
      where: itemWhere,
      include: {
        product: {
          select: {
            id: true,
            barcode: true,
            sku: true,
            name: true,
            unit: { select: { id: true, name: true } },
          },
        },
      },
    });

    const grouped = new Map<
      string,
      {
        productId: string;
        barcode: string | null;
        sku: string | null;
        productName: string;
        unitName: string | null;
        totalQuantity: number;
        totalPenjualan: number;
      }
    >();

    for (const item of (items ?? []) as any[]) {
      const productId = item?.productId;
      if (!productId) continue;
      const quantity = this.toNumber(item.quantity);
      const subtotal = this.toNumber(item.subtotal);
      const current = grouped.get(productId);
      if (current) {
        current.totalQuantity += quantity;
        current.totalPenjualan += subtotal;
        if (!current.barcode && item.product?.barcode) {
          current.barcode = item.product.barcode;
        }
        if (!current.sku && (item.product?.sku || item.productSku)) {
          current.sku = item.product?.sku ?? item.productSku;
        }
        if (!current.productName && (item.product?.name || item.productName)) {
          current.productName = item.product?.name ?? item.productName;
        }
        if (!current.unitName && item.product?.unit?.name) {
          current.unitName = item.product.unit.name;
        }
      } else {
        grouped.set(productId, {
          productId,
          barcode: item.product?.barcode ?? null,
          sku: item.product?.sku ?? item.productSku ?? null,
          productName: item.product?.name ?? item.productName ?? '',
          unitName: item.product?.unit?.name ?? null,
          totalQuantity: quantity,
          totalPenjualan: subtotal,
        });
      }
    }

    const rows: ProductStatRow[] = Array.from(grouped.values())
      .map((row) => ({
        ...row,
        totalQuantity: this.roundQuantity(row.totalQuantity),
        totalPenjualan: this.roundMoney(row.totalPenjualan),
      }))
      .sort(
        (a, b) =>
          b.totalQuantity - a.totalQuantity ||
          b.totalPenjualan - a.totalPenjualan,
      );

    return {
      period: { from: period.from, to: period.to },
      rows,
    };
  }

  async getProductStats(
    branchFilter: BranchFilter,
    query: SalesReportFilterQuery = {},
  ): Promise<ProductStatsResponse> {
    const { page, limit } = this.parsePagination(query);
    const report = await this.buildProductStats(branchFilter, query);
    const total = report.rows.length;
    const startIndex = (page - 1) * limit;

    return {
      period: report.period,
      data: report.rows.slice(startIndex, startIndex + limit),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exportProductStats(
    branchFilter: BranchFilter,
    query: SalesReportFilterQuery = {},
  ): Promise<{ buffer: Buffer; filename: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const report = await this.buildProductStats(branchFilter, query);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';
    const ws = wb.addWorksheet('Statistik Produk');
    ws.columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Barcode', key: 'barcode', width: 20 },
      { header: 'SKU', key: 'sku', width: 20 },
      { header: 'Nama Produk', key: 'productName', width: 32 },
      { header: 'Satuan', key: 'unitName', width: 14 },
      { header: 'Total Quantity', key: 'totalQuantity', width: 16 },
      { header: 'Total Penjualan', key: 'totalPenjualan', width: 18 },
    ];
    ws.getRow(1).font = { bold: true };

    report.rows.forEach((row, index) => {
      ws.addRow({
        no: index + 1,
        barcode: row.barcode ?? '',
        sku: row.sku ?? '',
        productName: row.productName,
        unitName: row.unitName ?? '',
        totalQuantity: row.totalQuantity,
        totalPenjualan: row.totalPenjualan,
      });
    });

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer,
      filename: `product-stats-${report.period.from}-sd-${report.period.to}.xlsx`,
    };
  }
}
