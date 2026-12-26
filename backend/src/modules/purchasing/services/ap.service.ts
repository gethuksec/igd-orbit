import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../shared/services/prisma.service';
import {
  BranchFilter,
  toPrismaBranchWhere,
} from '../../../common/branch-access.util';
import { JournalEntriesService } from '../../finance/services/journal-entries.service';
import { CoaResolverService } from '../../finance/services/coa-resolver.service';
import { RecordApPaymentDto } from '../dto/record-ap-payment.dto';

const round2 = (value: number) => Math.round(value * 100) / 100;

@Injectable()
export class ApService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journalEntriesService: JournalEntriesService,
    private readonly coaResolver: CoaResolverService,
  ) {}

  private extractPoId(referenceId: string | null | undefined): string {
    const ref = referenceId || '';
    const sep = ref.indexOf(':');
    return sep >= 0 ? ref.slice(0, sep) : ref;
  }

  private sumPaid(entries: any[], poId?: string): Map<string, number> {
    const paidByPo = new Map<string, number>();
    for (const entry of entries) {
      const key = this.extractPoId(entry.referenceId);
      if (poId && key !== poId) continue;
      const amount = (entry.lines || []).reduce(
        (sum: number, line: any) => sum + Number(line.debitAmount ?? 0),
        0,
      );
      paidByPo.set(key, round2((paidByPo.get(key) ?? 0) + amount));
    }
    return paidByPo;
  }

  private async paidForPo(tx: any, poId: string): Promise<number> {
    const entries = await tx.journalEntry.findMany({
      where: {
        referenceType: 'ap_payment',
        status: { not: 'reversed' },
        OR: [
          { referenceId: { startsWith: `${poId}:` } },
          { referenceId: poId },
        ],
      },
      include: { lines: { select: { debitAmount: true } } },
    });
    return this.sumPaid(entries, poId).get(poId) ?? 0;
  }

  private async returnedForPo(tx: any, poId: string): Promise<number> {
    if (!tx?.purchaseReturn?.findMany) return 0;
    const returns = await tx.purchaseReturn.findMany({
      where: { status: 'completed', purchaseOrderId: poId },
      select: { totalValue: true },
    });
    return round2(
      returns.reduce(
        (sum: number, r: any) => sum + Number(r.totalValue ?? 0),
        0,
      ),
    );
  }

  private assertBranchAllowed(
    branchId: string | null | undefined,
    branchFilter?: BranchFilter,
  ): void {
    if (!branchFilter || branchFilter.all) return;
    const allowed = branchFilter.branchId
      ? [branchFilter.branchId]
      : branchFilter.branchIds ?? [];
    if (!branchId || !allowed.includes(branchId)) {
      throw new ForbiddenException('Anda tidak memiliki akses ke cabang ini.');
    }
  }

  async list(
    params: {
      search?: string;
      status?: string;
      branchId?: string;
      branchFilter?: BranchFilter;
    } = {},
  ) {
    const where: any = { status: { in: ['received', 'partially_received'] } };
    const branchWhere = params.branchFilter
      ? toPrismaBranchWhere(params.branchFilter)
      : params.branchId && params.branchId !== 'all'
        ? params.branchId
        : undefined;
    if (branchWhere !== undefined) {
      where.branchId = branchWhere;
    }

    const [purchaseOrders, payments] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true, supplierCode: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
        orderBy: { orderDate: 'desc' },
      }),
      this.prisma.journalEntry.findMany({
        where: { referenceType: 'ap_payment', status: { not: 'reversed' } },
        include: { lines: { select: { debitAmount: true } } },
      }),
    ]);

    const poIds = purchaseOrders.map((po: any) => po.id);
    const returns = poIds.length && this.prisma.purchaseReturn?.findMany
      ? await this.prisma.purchaseReturn.findMany({
          where: { status: 'completed', purchaseOrderId: { in: poIds } },
          select: { purchaseOrderId: true, totalValue: true },
        })
      : [];
    const returnedByPo = new Map<string, number>();
    for (const r of returns) {
      if (!r.purchaseOrderId) continue;
      returnedByPo.set(
        r.purchaseOrderId,
        round2((returnedByPo.get(r.purchaseOrderId) ?? 0) + Number(r.totalValue ?? 0)),
      );
    }

    const paidByPo = this.sumPaid(payments);
    let rows = purchaseOrders.map((po: any) => {
      const total = Number(po.totalAmount ?? 0);
      const returnedAmount = returnedByPo.get(po.id) ?? 0;
      const netTotal = Math.max(0, round2(total - returnedAmount));
      const paid = round2(Math.min(netTotal, paidByPo.get(po.id) ?? 0));
      const remaining = Math.max(0, round2(netTotal - paid));
      const status = remaining <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      return {
        id: po.id,
        poNumber: po.poNumber,
        invoiceNumber: po.invoiceNumber,
        orderDate: po.orderDate,
        dueDate: po.dueDate,
        paymentTerms: po.paymentTerms,
        branchId: po.branchId,
        supplier: po.supplier,
        branch: po.branch,
        total,
        returnedAmount,
        netTotal,
        paid,
        remaining,
        status,
        isTransferOutlet: Boolean(po.isTransferOutlet),
        sourceSalesTransactionId: po.sourceSalesTransactionId ?? null,
      };
    });

    const search = params.search?.trim().toLowerCase();
    if (search) {
      rows = rows.filter((row: any) =>
        [row.poNumber, row.invoiceNumber, row.supplier?.name]
          .filter(Boolean)
          .some((value: string) => value.toLowerCase().includes(search)),
      );
    }
    if (params.status && params.status !== 'all') {
      rows = rows.filter((row: any) => row.status === params.status);
    }

    const summary = rows.reduce(
      (acc: { total: number; paid: number; remaining: number }, row: any) => ({
        total: round2(acc.total + row.netTotal),
        paid: round2(acc.paid + row.paid),
        remaining: round2(acc.remaining + row.remaining),
      }),
      { total: 0, paid: 0, remaining: 0 },
    );

    return { data: rows, total: rows.length, summary };
  }

  async recordPayment(
    poId: string,
    dto: RecordApPaymentDto,
    userId: string,
    branchFilter?: BranchFilter,
  ) {
    const amount = Number(dto.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Jumlah pembayaran harus lebih dari 0');
    }

    return this.prisma.$transaction(async (tx: any) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: poId },
        include: {
          supplier: { select: { id: true, name: true, supplierCode: true } },
        },
      });
      if (!po) {
        throw new NotFoundException('Purchase order not found');
      }
      this.assertBranchAllowed(po.branchId, branchFilter);
      if (!['received', 'partially_received'].includes(po.status)) {
        throw new BadRequestException(
          'Pembayaran hutang hanya untuk PO yang sudah diterima',
        );
      }

      const total = Number(po.totalAmount ?? 0);
      const returnedAmount = await this.returnedForPo(tx, po.id);
      const netTotal = Math.max(0, round2(total - returnedAmount));
      const paid = await this.paidForPo(tx, po.id);
      const remaining = Math.max(0, round2(netTotal - paid));
      if (remaining <= 0) {
        throw new BadRequestException('Hutang PO ini sudah lunas');
      }
      if (round2(amount) > remaining) {
        throw new BadRequestException(
          `Jumlah pembayaran melebihi sisa hutang (${remaining})`,
        );
      }

      const branchId = po.branchId ?? null;
      const apAccount = await this.coaResolver.resolve(tx, 'AP', { branchId });
      let paymentAccount;
      if (dto.coaId) {
        paymentAccount = await this.coaResolver.resolve(tx, 'EXPLICIT', {
          branchId,
          explicitCoaId: dto.coaId,
        });
      } else {
        const paymentMethod = (dto.paymentMethod || 'transfer').toLowerCase();
        const mappingKey = paymentMethod === 'cash' ? 'CASH_SPP' : 'BANK_SPP';
        paymentAccount = await this.coaResolver.resolve(tx, mappingKey, {
          branchId,
        });
      }

      const paymentId = randomUUID();
      const entryDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
      const journalEntry = await this.journalEntriesService.postAutoEntry(tx, {
        entryDate,
        description: `AP Payment ${po.poNumber}`,
        referenceType: 'ap_payment',
        referenceId: `${po.id}:${paymentId}`,
        createdBy: userId,
        notes: dto.notes,
        lines: [
          {
            accountId: apAccount.id,
            debitAmount: round2(amount),
            creditAmount: 0,
            lineDescription: `Hutang Pembelian ${po.poNumber}`,
            branchId,
          },
          {
            accountId: paymentAccount.id,
            debitAmount: 0,
            creditAmount: round2(amount),
            lineDescription: `Pembayaran supplier ${po.supplier?.name || po.poNumber}`,
            branchId,
          },
        ],
      });

      const newPaid = round2(paid + amount);
      const newRemaining = Math.max(0, round2(netTotal - newPaid));
      return {
        poId: po.id,
        poNumber: po.poNumber,
        paymentId,
        amount: round2(amount),
        total,
        returnedAmount,
        netTotal,
        paid: newPaid,
        remaining: newRemaining,
        status: newRemaining <= 0 ? 'paid' : 'partial',
        journalEntry,
      };
    });
  }
}
