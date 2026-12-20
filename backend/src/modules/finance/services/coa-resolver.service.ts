import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface ResolveCoaOptions {
  branchId?: string | null;
  explicitCoaId?: string | null;
}

export interface ResolveSettlementAccountOptions {
  branchId?: string | null;
  line: 'SPP' | 'SRV';
  paymentMethod: string;
  explicitCoaId?: string | null;
  isCreditTerm?: boolean;
}

@Injectable()
export class CoaResolverService {
  /**
   * Resolve an account for a mapping key: explicit override -> branch mapping
   * -> global mapping. Only active non-header leaf accounts are returned.
   */
  async resolve(
    tx: Prisma.TransactionClient,
    mappingKey: string,
    options: ResolveCoaOptions = {},
  ) {
    if (options.explicitCoaId) {
      return this.findActiveLeafById(
        tx,
        options.explicitCoaId,
        `Akun CoA yang dipilih (${options.explicitCoaId}) tidak ditemukan, tidak aktif, atau merupakan akun header`,
      );
    }

    if (options.branchId) {
      const branchMapping = await tx.coaMapping.findFirst({
        where: { mappingKey, scopeKey: options.branchId },
      });
      if (branchMapping) {
        return this.resolveMappingAccount(tx, branchMapping.coaId, mappingKey);
      }
    }

    const globalMapping = await tx.coaMapping.findFirst({
      where: { mappingKey, scopeKey: 'GLOBAL' },
    });
    if (globalMapping) {
      return this.resolveMappingAccount(tx, globalMapping.coaId, mappingKey);
    }

    throw new BadRequestException(
      `Mapping akun CoA untuk ${mappingKey} belum dikonfigurasi`,
    );
  }

  /**
   * Resolve the settlement account for a POS/service payment line.
   */
  async resolveSettlementAccount(
    tx: Prisma.TransactionClient,
    options: ResolveSettlementAccountOptions,
  ) {
    if (options.explicitCoaId) {
      return this.resolve(tx, 'EXPLICIT', {
        branchId: options.branchId,
        explicitCoaId: options.explicitCoaId,
      });
    }

    const paymentMethod = (options.paymentMethod || '').toLowerCase();
    let mappingKey: string;

    if (options.isCreditTerm || paymentMethod === 'credit') {
      mappingKey = 'AR';
    } else if (paymentMethod === 'deposit') {
      mappingKey =
        options.line === 'SPP' ? 'DEPOSIT_SPP' : 'DEPOSIT_SRV';
    } else if (paymentMethod === 'cash') {
      mappingKey = options.line === 'SPP' ? 'CASH_SPP' : 'CASH_SRV';
    } else if (
      paymentMethod === 'transfer' ||
      paymentMethod === 'e-wallet' ||
      paymentMethod === 'card' ||
      paymentMethod === 'check'
    ) {
      mappingKey = options.line === 'SPP' ? 'BANK_SPP' : 'BANK_SRV';
    } else {
      throw new BadRequestException(
        `Metode pembayaran ${options.paymentMethod} tidak didukung untuk penentuan akun CoA`,
      );
    }

    return this.resolve(tx, mappingKey, { branchId: options.branchId });
  }

  /**
   * Resolve an active non-header account by its code.
   */
  async resolveByCode(tx: Prisma.TransactionClient, code: string) {
    const account = await tx.chartOfAccount.findFirst({
      where: { code, isActive: true, isHeader: false },
    });
    if (!account) {
      throw new BadRequestException(
        `Akun CoA dengan kode ${code} tidak ditemukan atau tidak aktif`,
      );
    }
    return account;
  }

  private async resolveMappingAccount(
    tx: Prisma.TransactionClient,
    coaId: string,
    mappingKey: string,
  ) {
    return this.findActiveLeafById(
      tx,
      coaId,
      `Akun CoA untuk mapping ${mappingKey} tidak ditemukan atau tidak aktif`,
    );
  }

  private async findActiveLeafById(
    tx: Prisma.TransactionClient,
    id: string,
    errorMessage: string,
  ) {
    const account = await tx.chartOfAccount.findFirst({
      where: { id, isActive: true, isHeader: false },
    });
    if (!account) {
      throw new BadRequestException(errorMessage);
    }
    return account;
  }
}
