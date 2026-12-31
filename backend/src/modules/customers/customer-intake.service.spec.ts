import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { WilayahService } from '../wilayah/wilayah.service';
import { CustomerIntakeService } from './customer-intake.service';
import { SubmitCustomerIntakeDto } from './dto/submit-customer-intake.dto';

describe('CustomerIntakeService', () => {
  let service: CustomerIntakeService;
  let prisma: any;
  let wilayah: {
    listProvinces: jest.Mock;
    listRegencies: jest.Mock;
    listDistricts: jest.Mock;
  };

  const branch = {
    id: 'branch-1',
    code: 'JBR',
    name: 'Jember Pusat',
    isActive: true,
    type: 'SALES',
    deletedAt: null,
  };

  const baseDto: SubmitCustomerIntakeDto = {
    hasVisitedBefore: false,
    name: 'Budi Santoso',
    nickname: 'Budi',
    phone: '081234567890',
    gender: 'L',
    deviceBrand: 'Samsung',
    deviceModel: 'Galaxy A14',
    province: 'Jawa Timur',
    city: 'Jember',
    subdistrict: 'Kaliwates',
    infoSource: 'Instagram',
  };

  beforeEach(async () => {
    prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue(branch) },
      district: { findFirst: jest.fn().mockResolvedValue({ name: 'Kaliwates' }) },
      customer: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        update: jest.fn(),
      },
      customerTier: { findMany: jest.fn().mockResolvedValue([]) },
      customerVisit: {
        create: jest.fn().mockResolvedValue({ id: 'visit-1' }),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    wilayah = {
      listProvinces: jest.fn().mockResolvedValue([]),
      listRegencies: jest.fn().mockResolvedValue([]),
      listDistricts: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomerIntakeService,
        { provide: PrismaService, useValue: prisma },
        { provide: WilayahService, useValue: wilayah },
      ],
    }).compile();

    service = module.get<CustomerIntakeService>(CustomerIntakeService);
  });

  describe('token validation', () => {
    it.each([
      ['invalid token', null],
      ['inactive branch', { ...branch, isActive: false }],
      ['NON_SALES branch', { ...branch, type: 'NON_SALES' }],
      ['deleted branch', { ...branch, deletedAt: new Date() }],
    ])('rejects %s', async (_label, resolved) => {
      prisma.branch.findFirst.mockResolvedValue(resolved);
      await expect(service.getContext('bad-token')).rejects.toThrow(
        new NotFoundException('Tautan formulir pelanggan tidak valid.'),
      );
      await expect(service.submit('bad-token', baseDto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns outlet context for a valid token', async () => {
      const result = await service.getContext('valid-token');
      expect(result).toEqual({
        outlet: { id: 'branch-1', code: 'JBR', name: 'Jember Pusat' },
      });
    });
  });

  describe('submit', () => {
    it('creates Customer + CustomerVisit for a new phone', async () => {
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({
        id: 'cust-new',
        ...data,
      }));
      prisma.customerVisit.create.mockResolvedValue({ id: 'visit-new' });

      const result = await service.submit('valid-token', baseDto);

      expect(result).toEqual({ status: 'created', visitId: 'visit-new' });
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            preferredBranchId: 'branch-1',
            isActive: true,
            name: 'Budi Santoso',
            nickname: 'Budi',
            phone: '081234567890',
            gender: 'L',
            province: 'JAWA TIMUR',
            city: 'JEMBER',
            subdistrict: 'KALIWATES',
            infoSource: 'Instagram',
          }),
        }),
      );
      const createdData = prisma.customer.create.mock.calls[0][0].data;
      expect(createdData.customerCode).toMatch(/^CUST-\d{8}-\d{6}$/);
      expect(prisma.customer.update).not.toHaveBeenCalled();
      expect(prisma.customerVisit.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customerId: 'cust-new',
            branchId: 'branch-1',
            hasVisitedBefore: false,
            deviceBrand: 'Samsung',
            deviceModel: 'Galaxy A14',
            infoSource: 'Instagram',
          }),
        }),
      );
    });

    it('treats +62 as equivalent to 08 and only appends a visit for existing customers', async () => {
      prisma.customer.findFirst.mockResolvedValueOnce({ id: 'cust-existing' });
      prisma.customerVisit.create.mockResolvedValue({ id: 'visit-existing' });

      const result = await service.submit('valid-token', {
        ...baseDto,
        phone: '+62 812-3456-7890',
      });

      expect(result).toEqual({ status: 'existing', visitId: 'visit-existing' });
      expect(Object.keys(result).sort()).toEqual(['status', 'visitId']);
      expect(prisma.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deletedAt: null,
            phone: {
              in: expect.arrayContaining([
                '081234567890',
                '+6281234567890',
                '6281234567890',
              ]),
            },
          }),
        }),
      );
      expect(prisma.customer.create).not.toHaveBeenCalled();
      expect(prisma.customer.update).not.toHaveBeenCalled();
      expect(prisma.customerVisit.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customerId: 'cust-existing',
            branchId: 'branch-1',
          }),
        }),
      );
    });

    it('rejects duplicate optional email', async () => {
      prisma.customer.findFirst.mockImplementation(async ({ where }: any) =>
        where?.email ? { id: 'cust-other' } : null,
      );

      await expect(
        service.submit('valid-token', {
          ...baseDto,
          email: 'dup@example.com',
        }),
      ).rejects.toThrow(
        new BadRequestException('Email sudah terdaftar pada pelanggan lain.'),
      );
      expect(prisma.customer.create).not.toHaveBeenCalled();
      expect(prisma.customerVisit.create).not.toHaveBeenCalled();
    });

    it('rejects an invalid phone format', async () => {
      await expect(
        service.submit('valid-token', { ...baseDto, phone: '12345' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.district.findFirst).not.toHaveBeenCalled();
      expect(prisma.customer.findFirst).not.toHaveBeenCalled();
    });

    it('rejects an invalid district', async () => {
      prisma.district.findFirst.mockResolvedValue(null);

      await expect(
        service.submit('valid-token', { ...baseDto, subdistrict: 'Tidak Ada' }),
      ).rejects.toThrow(new BadRequestException('Kecamatan tidak valid.'));
      expect(prisma.customer.findFirst).not.toHaveBeenCalled();
      expect(prisma.customerVisit.create).not.toHaveBeenCalled();
    });
  });
});
