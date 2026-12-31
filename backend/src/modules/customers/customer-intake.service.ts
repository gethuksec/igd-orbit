import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { WilayahService } from '../wilayah/wilayah.service';
import { normalizeWilayahPart } from '../../shared/utils/wilayah';
import { findLowestActiveTierId } from '../../shared/utils/tier-pricing';
import {
  INDONESIA_PHONE_PATTERN,
  SubmitCustomerIntakeDto,
} from './dto/submit-customer-intake.dto';

@Injectable()
export class CustomerIntakeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wilayah: WilayahService,
  ) {}

  private async requireBranchByToken(token: string) {
    if (!token) {
      throw new NotFoundException('Tautan formulir pelanggan tidak valid.');
    }
    const select = {
      id: true,
      code: true,
      name: true,
      isActive: true,
      type: true,
      deletedAt: true,
    };
    const branch =
      (await this.prisma.branch.findFirst({
        where: { intakeSlug: token, deletedAt: null },
        select,
      })) ||
      (await this.prisma.branch.findFirst({
        where: { intakeToken: token, deletedAt: null },
        select,
      }));
    if (
      !branch ||
      branch.isActive === false ||
      branch.type === 'NON_SALES' ||
      branch.deletedAt
    ) {
      throw new NotFoundException('Tautan formulir pelanggan tidak valid.');
    }
    return branch;
  }

  async getContext(token: string) {
    const branch = await this.requireBranchByToken(token);
    return {
      outlet: { id: branch.id, code: branch.code, name: branch.name },
    };
  }

  async listProvinces(token: string) {
    await this.requireBranchByToken(token);
    return this.wilayah.listProvinces();
  }

  async listRegencies(token: string, provinceCode: string) {
    await this.requireBranchByToken(token);
    return this.wilayah.listRegencies(provinceCode);
  }

  async listDistricts(token: string, regencyCode: string) {
    await this.requireBranchByToken(token);
    return this.wilayah.listDistricts(regencyCode);
  }

  async submit(token: string, dto: SubmitCustomerIntakeDto) {
    const branch = await this.requireBranchByToken(token);

    const phone = this.normalizePhone(dto.phone, true)!;
    const alternatePhone = this.normalizePhone(dto.alternatePhone, false);

    const province = normalizeWilayahPart(dto.province, 'province');
    const city = normalizeWilayahPart(dto.city, 'city');
    const rawSubdistrict = normalizeWilayahPart(dto.subdistrict, 'district');
    const district = await this.findIndonesiaDistrict(
      rawSubdistrict,
      city || null,
      province || null,
    );
    if (!district) {
      throw new BadRequestException('Kecamatan tidak valid.');
    }
    const subdistrict = normalizeWilayahPart(district.name, 'district');

    const email = this.optional(dto.email);
    const queueNumber = this.optional(dto.queueNumber);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findFirst({
        where: { deletedAt: null, phone: { in: phone.variants } },
        select: { id: true },
      });

      let customerId: string;
      let status: 'created' | 'existing';

      if (existing) {
        customerId = existing.id;
        status = 'existing';
      } else {
        if (email) {
          const duplicateEmail = await tx.customer.findFirst({
            where: {
              deletedAt: null,
              email: { equals: email, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (duplicateEmail) {
            throw new BadRequestException(
              'Email sudah terdaftar pada pelanggan lain.',
            );
          }
        }

        const customerCode = await this.generateCustomerCode(tx as any);
        const tierId = await findLowestActiveTierId(tx as any);
        const customer = await tx.customer.create({
          data: {
            preferredBranchId: branch.id,
            isActive: true,
            ...(tierId ? { tierId } : {}),
            customerCode,
            name: dto.name.trim(),
            nickname: dto.nickname.trim(),
            phone: phone.canonical,
            alternatePhone: alternatePhone?.canonical ?? null,
            gender: dto.gender,
            dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
            religion: this.optional(dto.religion),
            province: province || null,
            city: city || null,
            subdistrict,
            address: this.optional(dto.address),
            postalCode: this.optional(dto.postalCode),
            email,
            occupation: this.optional(dto.occupation),
            instagram: this.optional(dto.instagram),
            tiktok: this.optional(dto.tiktok),
            facebook: this.optional(dto.facebook),
            youtube: this.optional(dto.youtube),
            threads: this.optional(dto.threads),
            infoSource: dto.infoSource,
          } as any,
        });
        customerId = customer.id;
        status = 'created';
      }

      const visit = await (tx as any).customerVisit.create({
        data: {
          customerId,
          branchId: branch.id,
          queueNumber,
          hasVisitedBefore: dto.hasVisitedBefore,
          deviceBrand: dto.deviceBrand,
          deviceModel: dto.deviceModel.trim(),
          deviceComplaint: this.optional(dto.deviceComplaint),
          infoSource: dto.infoSource,
        },
        select: { id: true },
      });

      return { status, visitId: visit.id };
    });
  }

  private normalizePhone(
    raw: string | null | undefined,
    required: boolean,
  ): { canonical: string; variants: string[] } | null {
    const cleaned = String(raw ?? '').replace(/[\s\-().]/g, '');
    if (!cleaned) {
      if (required) {
        throw new BadRequestException('Nomor HP tidak valid.');
      }
      return null;
    }
    if (!INDONESIA_PHONE_PATTERN.test(cleaned)) {
      throw new BadRequestException('Nomor HP tidak valid.');
    }
    let national: string;
    if (cleaned.startsWith('+62')) {
      national = cleaned.slice(3);
    } else if (cleaned.startsWith('62')) {
      national = cleaned.slice(2);
    } else {
      national = cleaned.slice(1);
    }
    const canonical = `0${national}`;
    return {
      canonical,
      variants: [canonical, `+62${national}`, `62${national}`],
    };
  }

  private optional(value?: string | null): string | null {
    const trimmed = (value ?? '').trim();
    return trimmed || null;
  }

  private async findIndonesiaDistrict(
    name: string,
    city: string | null,
    province: string | null,
  ): Promise<{ name: string } | null> {
    if (!name) return null;
    const delegate = (this.prisma as any).district;
    if (!delegate || typeof delegate.findFirst !== 'function') return null;
    const where: any = {
      name: { equals: name, mode: 'insensitive' },
    };
    const regencyWhere: any = {};
    if (city) regencyWhere.name = { contains: city, mode: 'insensitive' };
    if (province) {
      regencyWhere.province = {
        name: { contains: province, mode: 'insensitive' },
      };
    }
    if (Object.keys(regencyWhere).length > 0) where.regency = regencyWhere;
    const row = await delegate.findFirst({
      where,
      select: { name: true },
      orderBy: { name: 'asc' },
    });
    return row ?? null;
  }

  private async generateCustomerCode(tx: any): Promise<string> {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    for (let attempt = 0; attempt < 8; attempt++) {
      const random = Math.floor(Math.random() * 1000000)
        .toString()
        .padStart(6, '0');
      const code = `CUST-${dateStr}-${random}`;
      const existing = await tx.customer.findFirst({
        where: { customerCode: code, deletedAt: null },
        select: { id: true },
      });
      if (!existing) return code;
    }
    throw new BadRequestException('Gagal membuat kode customer, coba lagi.');
  }
}
