import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../shared/services/prisma.service';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';

const POS_TRANSFER_OUTLET_KEY = 'pos_transfer_outlet_enabled';

@Injectable()
export class CompanySettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings() {
    const posTransferOutletEnabled = await this.isPosTransferOutletEnabled();
    return { posTransferOutletEnabled };
  }

  async updateSettings(dto: UpdateCompanySettingsDto, userId?: string) {
    const posTransferOutletEnabled =
      dto.posTransferOutletEnabled ?? (await this.isPosTransferOutletEnabled());

    await this.prisma.companySetting.upsert({
      where: { key: POS_TRANSFER_OUTLET_KEY },
      create: {
        key: POS_TRANSFER_OUTLET_KEY,
        value: posTransferOutletEnabled,
        updatedBy: userId ?? null,
      },
      update: {
        value: posTransferOutletEnabled,
        updatedBy: userId ?? null,
      },
    });

    return { posTransferOutletEnabled };
  }

  async isPosTransferOutletEnabled(
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const db = tx ?? this.prisma;
    const row = await db.companySetting.findUnique({
      where: { key: POS_TRANSFER_OUTLET_KEY },
    });
    if (!row) return true;
    return typeof row.value === 'boolean' ? row.value : true;
  }
}
