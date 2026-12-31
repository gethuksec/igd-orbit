import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { isGlobalBranchUser } from '../../common/branch-access.util';
import { buildInvoiceA5Html } from './invoice-a5-html';

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Bayar Tunai',
  transfer: 'Transfer',
  card: 'Kartu',
  'e-wallet': 'E-Wallet',
  e_wallet: 'E-Wallet',
  deposit: 'Deposit',
  credit: 'Kredit',
};

function formatShippingBearer(value?: string | null): string | null {
  if (value === 'BUYER') return 'Ditanggung Pembeli';
  if (value === 'NONE') return 'Tanpa Ongkir';
  return null;
}

interface LinkedInvoiceInfo {
  id: string;
  invoiceNumber: string;
  totalFaktur: number;
  branchId: string | null;
  branchName: string | null;
}

@Injectable()
export class SalesReportDetailService {
  // IGDERP-254: direct instance (not DI) so existing `new Service(...)` specs keep working.
  private readonly fileTokens = new FileTokenService();

  constructor(private readonly prisma: PrismaService) {}

  private num(value: any): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value.toNumber === 'function') return value.toNumber();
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
      return this.num(itemUnitCost);
    }
    if (movementUnitCost !== null && movementUnitCost !== undefined) {
      return this.num(movementUnitCost);
    }
    return this.num(productCostPrice ?? 0);
  }

  private roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private toISO(value: any): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString();
  }

  private assertAllowedBranches(
    branchIds: Array<string | null | undefined>,
    user: any,
    message: string,
  ): void {
    if (isGlobalBranchUser(user)) return;

    const allowed: string[] = Array.isArray(user?.branchIds)
      ? user.branchIds
      : [];
    if (allowed.length === 0) {
      throw new ForbiddenException('Anda tidak memiliki cabang kontrak aktif.');
    }

    const uniqueBranchIds = [
      ...new Set(
        branchIds.filter((id): id is string => typeof id === 'string' && !!id),
      ),
    ];
    if (
      uniqueBranchIds.length === 0 ||
      uniqueBranchIds.some((id) => !allowed.includes(id))
    ) {
      throw new ForbiddenException(message);
    }
  }

  private paymentMethodLabel(method?: string | null): string {
    const raw = String(method ?? '').trim();
    if (!raw) return '-';
    const key = raw.toLowerCase();
    if (PAYMENT_METHOD_LABELS[key]) return PAYMENT_METHOD_LABELS[key];
    return raw
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  }

  private async lookupExpedition(expeditionId: string): Promise<any> {
    const delegate = (this.prisma as any).expedition;
    if (!delegate) return null;
    if (typeof delegate.findUnique === 'function') {
      const found = await delegate.findUnique({
        where: { id: expeditionId },
        select: { id: true, code: true, name: true },
      });
      if (found) return found;
    }
    if (typeof delegate.findFirst === 'function') {
      return await delegate.findFirst({
        where: { id: expeditionId },
        select: { id: true, code: true, name: true },
      });
    }
    return null;
  }

  async assertInvoiceAccess(id: string, user: any): Promise<void> {
    const transaction = await this.prisma.salesTransaction.findUnique({
      where: { id },
      select: { id: true, branchId: true },
    });
    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }
    this.assertAllowedBranches(
      [transaction.branchId],
      user,
      'Anda tidak memiliki akses ke cabang transaksi ini',
    );
  }

  private async resolveLinkedInvoice(
    entry: any,
  ): Promise<LinkedInvoiceInfo | null> {
    if (!entry?.referenceId) return null;

    let salesTransactionId: string | null = null;

    if (
      entry.referenceType === 'sales_transaction' ||
      entry.referenceType === 'pos_sale'
    ) {
      salesTransactionId = entry.referenceId;
    } else if (entry.referenceType === 'ar_payment') {
      const arPayment = await this.prisma.aRPayment.findUnique({
        where: { id: entry.referenceId },
        select: { invoiceId: true },
      });
      salesTransactionId = arPayment?.invoiceId ?? null;
    } else if (entry.referenceType === 'sales_return') {
      const salesReturn = await this.prisma.salesReturn.findUnique({
        where: { id: entry.referenceId },
        select: { transactionId: true },
      });
      salesTransactionId = salesReturn?.transactionId ?? null;
    }

    if (!salesTransactionId) return null;

    const transaction = await this.prisma.salesTransaction.findUnique({
      where: { id: salesTransactionId },
      select: {
        id: true,
        transactionNumber: true,
        total: true,
        branchId: true,
        branch: { select: { name: true } },
      },
    });
    if (!transaction) return null;

    return {
      id: transaction.id,
      invoiceNumber: transaction.transactionNumber,
      totalFaktur: this.num(transaction.total),
      branchId: transaction.branchId ?? null,
      branchName: transaction.branch?.name ?? null,
    };
  }

  async assertJournalAccess(
    id: string,
    user: any,
  ): Promise<{
    entry: any;
    linkedInvoice: LinkedInvoiceInfo | null;
  }> {
    const entry: any = await this.prisma.journalEntry.findUnique({
      where: { id },
      include: {
        lines: {
          include: {
            account: true,
            branch: { select: { name: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!entry) {
      throw new NotFoundException('Journal entry not found');
    }

    const linkedInvoice = await this.resolveLinkedInvoice(entry);
    this.assertAllowedBranches(
      [
        ...(entry.lines ?? []).map((line: any) => line.branchId),
        linkedInvoice?.branchId,
      ],
      user,
      'Anda tidak memiliki akses ke cabang jurnal ini',
    );

    return { entry, linkedInvoice };
  }

  async getInvoiceDetail(id: string, user: any) {
    await this.assertInvoiceAccess(id, user);

    const transaction: any = await this.prisma.salesTransaction.findUnique({
      where: { id },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            phone: true,
            address: true,
            printLogoPath: true,
            printHeaderTitle: true,
            printHeaderSubtitle: true,
          },
        },
        customer: {
          select: { id: true, name: true, phone: true, address: true },
        },
        cashier: { select: { id: true, fullName: true } },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                barcode: true,
                sku: true,
                unit: { select: { name: true } },
              },
            },
          },
        },
        payments: {
          where: { status: 'completed' },
          orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
        },
        expedition: {
          select: { id: true, code: true, name: true },
        },
      },
    } as any);
    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    const expeditionId =
      transaction.expeditionId ?? transaction.expedition?.id ?? null;
    const expedition =
      transaction.expedition ??
      (expeditionId ? await this.lookupExpedition(expeditionId) : null);

    const [salesPerson, paymentTerm, arPayments, salesReturns] =
      await Promise.all([
        transaction.salesPersonId
          ? this.prisma.user.findUnique({
              where: { id: transaction.salesPersonId },
              select: { fullName: true },
            })
          : Promise.resolve(null),
        transaction.paymentTermId
          ? this.prisma.paymentTerm.findUnique({
              where: { id: transaction.paymentTermId },
              select: { name: true },
            })
          : Promise.resolve(null),
        this.prisma.aRPayment.findMany({
          where: { invoiceId: id },
          orderBy: { paymentDate: 'asc' },
        }),
        this.prisma.salesReturn.findMany({
          where: { transactionId: id },
          orderBy: { createdAt: 'asc' },
        }),
      ]);

    const completedPayments = (transaction.payments ?? []).filter(
      (payment: any) => !payment.status || payment.status === 'completed',
    );

    const payments = [
      ...completedPayments.map((payment: any) => ({
        id: payment.id,
        label: this.paymentMethodLabel(payment.paymentMethod),
        method: payment.paymentMethod,
        amount: this.num(payment.amount),
        paidAt: this.toISO(payment.paidAt ?? payment.createdAt),
      })),
      ...(arPayments ?? []).map((payment: any) => ({
        id: payment.id,
        label: `Pelunasan Piutang (${this.paymentMethodLabel(payment.paymentMethod)})`,
        method: payment.paymentMethod,
        amount: this.num(payment.amount),
        paidAt: this.toISO(payment.paymentDate ?? payment.createdAt),
      })),
    ];

    const totalTerbayar = this.roundMoney(
      payments.reduce((sum, payment) => sum + payment.amount, 0),
    );

    const items = (transaction.items ?? []).map((item: any) => ({
      id: item.id,
      productId: item.productId,
      barcode: item.product?.barcode ?? null,
      sku: item.product?.sku ?? item.productSku ?? null,
      productName: item.productName ?? item.product?.name ?? null,
      unitName: item.product?.unit?.name ?? null,
      quantity: this.num(item.quantity),
      unitPrice: this.num(item.unitPrice),
      discountAmount: this.num(item.discountAmount),
      subtotal: this.num(item.subtotal),
    }));

    const totalQty = Number(
      items
        .reduce((sum: number, item: any) => sum + item.quantity, 0)
        .toFixed(3),
    );

    let branch: any = null;
    if (transaction.branch) {
      const { printLogoPath, ...branchRest } = transaction.branch;
      branch = {
        id: branchRest.id,
        name: branchRest.name,
        phone: branchRest.phone ?? null,
        address: branchRest.address ?? null,
        printHeaderTitle: branchRest.printHeaderTitle ?? null,
        printHeaderSubtitle: branchRest.printHeaderSubtitle ?? null,
        printLogoContentUrl: printLogoPath
          ? this.fileTokens.contentUrl('branch-logo', branchRest.id)
          : null,
      };
    }

    return {
      id: transaction.id,
      invoiceNumber: transaction.transactionNumber,
      date: this.toISO(transaction.invoiceDate ?? transaction.createdAt),
      dueDate: this.toISO(transaction.dueDate),
      status: transaction.status,
      paymentStatus: transaction.paymentStatus,
      transactionType: transaction.transactionType,
      branch,
      warehouseId: transaction.warehouseId ?? null,
      customer: transaction.customer
        ? {
            id: transaction.customer.id,
            name: transaction.customer.name,
            phone: transaction.customer.phone ?? null,
            address: transaction.customer.address ?? null,
          }
        : null,
      salesPersonName: salesPerson?.fullName ?? null,
      cashierName: transaction.cashier?.fullName ?? null,
      paymentTermName: paymentTerm?.name ?? null,
      isShipped: transaction.isShipped === true,
      expeditionId,
      expeditionCode: expedition?.code ?? null,
      expeditionName: expedition?.name ?? null,
      shippingCost: this.num(transaction.shippingCost),
      trackingNumber: transaction.trackingNumber ?? null,
      shippingAddress: transaction.shippingAddress ?? null,
      shippingBearer: transaction.shippingBearer ?? null,
      notes: transaction.receiptNotes ?? transaction.internalNotes ?? null,
      items,
      totalQty,
      subtotal: this.num(transaction.subtotal),
      discountAmount: this.num(transaction.discountAmount),
      taxAmount: this.num(transaction.taxAmount),
      totalFaktur: this.num(transaction.total),
      payments,
      totalTerbayar,
      returns: (salesReturns ?? []).map((retur: any) => {
        const refundAmount = this.num(
          retur.refundAmount ?? retur.totalReturned,
        );
        return {
          id: retur.id,
          returnNumber: retur.returnNumber,
          createdAt: this.toISO(retur.createdAt ?? retur.returnDate),
          totalReturned: refundAmount,
          refundAmount,
          settlementType: retur.settlementType,
        };
      }),
    };
  }

  async exportInvoiceExcel(
    id: string,
    user: any,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const detail = await this.getInvoiceDetail(id, user);

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';
    const ws = wb.addWorksheet('Nota Penjualan');

    ws.getColumn(1).width = 16;
    ws.getColumn(2).width = 30;
    ws.getColumn(3).width = 16;
    ws.getColumn(4).width = 16;
    ws.getColumn(5).width = 12;
    ws.getColumn(6).width = 10;
    ws.getColumn(7).width = 16;
    ws.getColumn(8).width = 16;
    ws.getColumn(9).width = 16;

    const titleRow = ws.addRow(['NOTA PENJUALAN']);
    titleRow.font = { bold: true, size: 14 };
    ws.addRow([]);
    ws.addRow(['No. Invoice', detail.invoiceNumber]);
    ws.addRow(['Tanggal', detail.date ?? '']);
    ws.addRow(['Jatuh Tempo', detail.dueDate ?? '']);
    ws.addRow(['Cabang', detail.branch?.name ?? '']);
    ws.addRow(['Pelanggan', detail.customer?.name ?? '']);
    ws.addRow(['Sales', detail.salesPersonName ?? '']);
    ws.addRow(['Kasir', detail.cashierName ?? '']);
    ws.addRow(['Termin', detail.paymentTermName ?? '']);
    if (detail.isShipped) {
      ws.addRow(['Ekspedisi', detail.expeditionName ?? '']);
      const bearerLabel = formatShippingBearer(detail.shippingBearer);
      if (bearerLabel) {
        ws.addRow(['Ongkir', bearerLabel]);
      }
      ws.addRow(['No. Resi', detail.trackingNumber ?? '']);
      ws.addRow(['Alamat Kirim', detail.shippingAddress ?? '']);
    }
    ws.addRow([]);

    const itemHeader = ws.addRow([
      'No',
      'Produk',
      'SKU',
      'Barcode',
      'Satuan',
      'Qty',
      'Harga',
      'Diskon',
      'Subtotal',
    ]);
    itemHeader.font = { bold: true };

    detail.items.forEach((item: any, index: number) => {
      ws.addRow([
        index + 1,
        item.productName ?? '',
        item.sku ?? '',
        item.barcode ?? '',
        item.unitName ?? '',
        item.quantity,
        item.unitPrice,
        item.discountAmount,
        item.subtotal,
      ]);
    });

    ws.addRow([]);
    ws.addRow(['Total Qty', '', '', '', '', detail.totalQty]);
    ws.addRow(['Subtotal', '', '', '', '', '', '', '', detail.subtotal]);
    ws.addRow(['Diskon', '', '', '', '', '', '', '', detail.discountAmount]);
    ws.addRow(['Pajak', '', '', '', '', '', '', '', detail.taxAmount]);
    const shippingCost = Number(detail.shippingCost ?? 0) || 0;
    if (shippingCost > 0) {
      ws.addRow(['Ongkir', '', '', '', '', '', '', '', shippingCost]);
    }
    const totalRow = ws.addRow([
      'Total Faktur',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      detail.totalFaktur,
    ]);
    totalRow.font = { bold: true };

    ws.addRow([]);
    ws.addRow(['Rincian Pembayaran']);
    const paymentHeader = ws.addRow([
      'Metode',
      'Keterangan',
      'Tanggal',
      'Nominal',
    ]);
    paymentHeader.font = { bold: true };

    detail.payments.forEach((payment) => {
      ws.addRow([
        payment.method,
        payment.label,
        payment.paidAt ?? '',
        payment.amount,
      ]);
    });

    const paidRow = ws.addRow(['Total Terbayar', '', '', detail.totalTerbayar]);
    paidRow.font = { bold: true };

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer,
      filename: `nota-penjualan-${detail.invoiceNumber}.xlsx`,
    };
  }

  async exportInvoicePdf(
    id: string,
    user: any,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const detail = await this.getInvoiceDetail(id, user);
    const html = buildInvoiceA5Html(detail);

    const gotenberg = process.env.GOTENBERG_URL || 'http://gotenberg:3000';
    const form = new FormData();
    form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
    form.append('paperWidth', '210mm');
    form.append('paperHeight', '148mm');
    form.append('marginTop', '8mm');
    form.append('marginBottom', '8mm');
    form.append('marginLeft', '8mm');
    form.append('marginRight', '8mm');
    form.append('printBackground', 'true');
    form.append('preferCssPageSize', 'true');

    let res: Response;
    try {
      res = await fetch(`${gotenberg}/forms/chromium/convert/html`, {
        method: 'POST',
        body: form,
      });
    } catch {
      throw new ServiceUnavailableException(
        'Layanan PDF (Gotenberg) tidak tersedia — coba lagi nanti',
      );
    }
    if (!res.ok) {
      throw new ServiceUnavailableException(
        `Layanan PDF gagal (${res.status}) — coba lagi nanti`,
      );
    }

    const safeNumber =
      String(detail.invoiceNumber ?? '')
        .trim()
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'faktur';
    return {
      buffer: Buffer.from(await res.arrayBuffer()),
      filename: `nota-penjualan-${safeNumber}.pdf`,
    };
  }

  async getInvoiceProfit(id: string, user: any) {
    await this.assertInvoiceAccess(id, user);

    const transaction: any = await this.prisma.salesTransaction.findUnique({
      where: { id },
      include: {
        branch: {
          select: { id: true, name: true, phone: true, address: true },
        },
        customer: {
          select: { id: true, name: true, phone: true },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                barcode: true,
                sku: true,
                costPrice: true,
                unit: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    const [salesPerson, paymentTerm, movements] = await Promise.all([
      transaction.salesPersonId
        ? this.prisma.user.findUnique({
            where: { id: transaction.salesPersonId },
            select: { fullName: true },
          })
        : Promise.resolve(null),
      transaction.paymentTermId
        ? this.prisma.paymentTerm.findUnique({
            where: { id: transaction.paymentTermId },
            select: { name: true },
          })
        : Promise.resolve(null),
      this.prisma.stockMovement.findMany({
        where: {
          referenceType: 'SALE',
          movementType: 'OUT',
          referenceId: id,
        },
        select: {
          productId: true,
          quantityChange: true,
          unitCost: true,
        },
      }),
    ]);

    const costAccum = new Map<
      string,
      { totalQty: number; totalCost: number }
    >();
    for (const movement of movements ?? []) {
      if (!movement?.productId) continue;
      if (movement.unitCost === null || movement.unitCost === undefined) {
        continue;
      }
      const qty = Math.abs(this.num(movement.quantityChange));
      if (qty <= 0) continue;
      const unitCost = this.num(movement.unitCost);
      const acc = costAccum.get(movement.productId) ?? {
        totalQty: 0,
        totalCost: 0,
      };
      acc.totalQty += qty;
      acc.totalCost += qty * unitCost;
      costAccum.set(movement.productId, acc);
    }

    const items = (transaction.items ?? []).map((item: any) => {
      const quantity = this.num(item.quantity);
      const unitPrice = this.num(item.unitPrice);
      const discountAmount = this.num(item.discountAmount);
      const subtotal = this.num(item.subtotal);
      const acc = costAccum.get(item.productId);
      const movementUnitCost =
        acc && acc.totalQty > 0 ? acc.totalCost / acc.totalQty : undefined;
      const unitCost = this.roundMoney(
        this.resolveItemUnitCost(
          item,
          movementUnitCost,
          item.product?.costPrice ?? 0,
        ),
      );
      const hpp = this.roundMoney(quantity * unitCost);
      const subLaba = this.roundMoney(subtotal - hpp);
      const markupPct =
        hpp > 0 ? Number(((subLaba / hpp) * 100).toFixed(2)) : null;

      return {
        id: item.id,
        productId: item.productId,
        barcode: item.product?.barcode ?? null,
        sku: item.product?.sku ?? item.productSku ?? null,
        productName: item.productName ?? item.product?.name ?? null,
        unitName: item.product?.unit?.name ?? null,
        quantity,
        unitPrice,
        discountAmount,
        subtotal,
        unitCost,
        hpp,
        subLaba,
        markupPct,
      };
    });

    const subtotal = this.num(transaction.subtotal);
    const discountAmount = this.num(transaction.discountAmount);
    const totalFaktur = this.num(transaction.total);
    const totalHpp = this.roundMoney(
      items.reduce((sum: number, item: any) => sum + item.hpp, 0),
    );
    const netRevenue = subtotal - discountAmount;
    const totalLaba = this.roundMoney(netRevenue - totalHpp);
    const totalMarkupPct =
      totalHpp > 0 ? Number(((totalLaba / totalHpp) * 100).toFixed(2)) : null;

    return {
      id: transaction.id,
      invoiceNumber: transaction.transactionNumber,
      date: this.toISO(transaction.invoiceDate ?? transaction.createdAt),
      dueDate: this.toISO(transaction.dueDate),
      branch: transaction.branch
        ? {
            id: transaction.branch.id,
            name: transaction.branch.name,
            phone: transaction.branch.phone ?? null,
            address: transaction.branch.address ?? null,
          }
        : null,
      customer: transaction.customer
        ? {
            id: transaction.customer.id,
            name: transaction.customer.name,
            phone: transaction.customer.phone ?? null,
          }
        : null,
      salesPersonName: salesPerson?.fullName ?? null,
      paymentTermName: paymentTerm?.name ?? null,
      items,
      subtotal,
      discountAmount,
      totalFaktur,
      totalHpp,
      totalLaba,
      totalMarkupPct,
    };
  }

  async getInvoiceTransactions(id: string, user: any) {
    await this.assertInvoiceAccess(id, user);

    const transaction: any = await this.prisma.salesTransaction.findUnique({
      where: { id },
      include: {
        payments: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    const [arPayments, salesReturns] = await Promise.all([
      this.prisma.aRPayment.findMany({
        where: { invoiceId: id },
        orderBy: { paymentDate: 'asc' },
      }),
      this.prisma.salesReturn.findMany({
        where: { transactionId: id },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const arPaymentIds = (arPayments ?? [])
      .map((payment: any) => payment.id)
      .filter((paymentId: any): paymentId is string => !!paymentId);
    const salesReturnIds = (salesReturns ?? [])
      .map((salesReturn: any) => salesReturn.id)
      .filter((returnId: any): returnId is string => !!returnId);

    const referenceFilters: any[] = [
      { referenceType: 'sales_transaction', referenceId: id },
      { referenceType: 'pos_sale', referenceId: id },
    ];
    if (arPaymentIds.length > 0) {
      referenceFilters.push({
        referenceType: 'ar_payment',
        referenceId: { in: arPaymentIds },
      });
    }
    if (salesReturnIds.length > 0) {
      referenceFilters.push({
        referenceType: 'sales_return',
        referenceId: { in: salesReturnIds },
      });
    }

    const journalEntries: any[] = await this.prisma.journalEntry.findMany({
      where: { OR: referenceFilters },
      include: {
        lines: {
          include: {
            account: { select: { code: true, name: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
    });

    const arPaymentById = new Map<string, any>();
    for (const payment of arPayments ?? []) {
      if (payment?.id) arPaymentById.set(payment.id, payment);
    }
    const primaryPayment = (transaction.payments ?? [])[0];
    const salePrimaryLabel = primaryPayment?.paymentMethod
      ? this.paymentMethodLabel(primaryPayment.paymentMethod)
      : null;

    const sortableRows: Array<{
      row: any;
      entryDateMs: number;
      entryCreatedMs: number;
      lineCreatedMs: number;
    }> = [];

    for (const entry of journalEntries ?? []) {
      let paymentMethodLabel: string | null = null;
      if (
        entry.referenceType === 'sales_transaction' ||
        entry.referenceType === 'pos_sale'
      ) {
        paymentMethodLabel = salePrimaryLabel;
      } else if (entry.referenceType === 'ar_payment') {
        const arPayment = arPaymentById.get(entry.referenceId);
        paymentMethodLabel = arPayment?.paymentMethod
          ? this.paymentMethodLabel(arPayment.paymentMethod)
          : null;
      } else if (entry.referenceType === 'sales_return') {
        paymentMethodLabel = 'Retur Penjualan';
      }

      const lines = [...(entry.lines ?? [])].sort(
        (a: any, b: any) =>
          new Date(a.createdAt ?? 0).getTime() -
          new Date(b.createdAt ?? 0).getTime(),
      );

      for (const line of lines) {
        sortableRows.push({
          row: {
            no: 0,
            journalEntryId: entry.id,
            voucherNumber: entry.entryNumber,
            invoiceId: transaction.id,
            invoiceNumber: transaction.transactionNumber,
            date: this.toISO(entry.entryDate),
            accountCode: line.account?.code ?? '',
            accountName: line.account?.name ?? '',
            description: line.lineDescription || entry.description || null,
            debit: this.num(line.debitAmount),
            credit: this.num(line.creditAmount),
            paymentMethodLabel,
          },
          entryDateMs: new Date(entry.entryDate ?? 0).getTime(),
          entryCreatedMs: new Date(entry.createdAt ?? 0).getTime(),
          lineCreatedMs: new Date(line.createdAt ?? 0).getTime(),
        });
      }
    }

    sortableRows.sort(
      (a, b) =>
        a.entryDateMs - b.entryDateMs ||
        a.entryCreatedMs - b.entryCreatedMs ||
        a.lineCreatedMs - b.lineCreatedMs,
    );

    const rows = sortableRows.map((item, index) => ({
      ...item.row,
      no: index + 1,
    }));

    const completedPayments = (transaction.payments ?? []).filter(
      (payment: any) => !payment.status || payment.status === 'completed',
    );
    const totalTerbayar = this.roundMoney(
      completedPayments.reduce(
        (sum: number, payment: any) => sum + this.num(payment.amount),
        0,
      ) +
        (arPayments ?? []).reduce(
          (sum: number, payment: any) => sum + this.num(payment.amount),
          0,
        ),
    );

    return {
      id: transaction.id,
      invoiceNumber: transaction.transactionNumber,
      totalFaktur: this.num(transaction.total),
      totalTerbayar,
      rows,
    };
  }

  async getJournalDetail(id: string, user: any) {
    const { entry, linkedInvoice } = await this.assertJournalAccess(id, user);

    const operatorId = entry.createdBy ?? entry.postedBy ?? null;
    const operator = operatorId
      ? await this.prisma.user.findUnique({
          where: { id: operatorId },
          select: { fullName: true },
        })
      : null;

    const sortedLines = [...(entry.lines ?? [])].sort(
      (a: any, b: any) =>
        new Date(a.createdAt ?? 0).getTime() -
        new Date(b.createdAt ?? 0).getTime(),
    );

    const lines = sortedLines.map((line: any, index: number) => ({
      no: index + 1,
      accountCode: line.account?.code ?? '',
      accountName: line.account?.name ?? '',
      debit: this.num(line.debitAmount),
      credit: this.num(line.creditAmount),
      description: line.lineDescription || entry.description || null,
    }));

    const branchName =
      sortedLines
        .map((line: any) => line.branch?.name)
        .find((name: any) => !!name) ??
      linkedInvoice?.branchName ??
      null;

    return {
      id: entry.id,
      entryNumber: entry.entryNumber,
      branchName,
      entryDate: this.toISO(entry.entryDate),
      status: entry.status,
      operatorName: operator?.fullName ?? null,
      description: entry.description,
      createdAt: this.toISO(entry.createdAt),
      updatedAt: this.toISO(entry.updatedAt),
      linkedInvoice: linkedInvoice
        ? {
            id: linkedInvoice.id,
            invoiceNumber: linkedInvoice.invoiceNumber,
            totalFaktur: linkedInvoice.totalFaktur,
          }
        : null,
      lines,
      totalDebit: this.roundMoney(
        lines.reduce((sum, line) => sum + line.debit, 0),
      ),
      totalCredit: this.roundMoney(
        lines.reduce((sum, line) => sum + line.credit, 0),
      ),
    };
  }
}
