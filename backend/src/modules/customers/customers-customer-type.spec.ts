import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { CustomersService } from './customers.service';

/**
 * CustomerType static enum validation (POS-only master — customer side uses
 * hardcoded retail/wholesale/corporate).
 * - Case-insensitive match, canonical lowercase storage, offender quoted on reject.
 */
const ExcelJS = require('exceljs');

const HEADERS = [
  'KODE',
  'SAPAAN',
  'NAMA',
  'KONTAK (WHATSAPP)',
  'ALAMAT',
  'KELURAHAN',
  'KECAMATAN',
  'KABUPATEN/KOTA',
  'PROVINSI',
  'PROFESI',
  'AGAMA',
  'LEVEL',
  'JENIS PELANGGAN',
  'JENIS IDENTITAS',
  'NOMOR IDENTITAS',
  'NAMA IDENTITAS',
  'NOMOR NPWP',
  'NAMA NPWP',
  'TANGGAL LAHIR(DD/MM/YYYY)',
  'JENIS KELAMIN(L/P)',
  'PLAFON NILAI',
  'KETERANGAN',
];

const C = {
  code: 0, greeting: 1, name: 2, phone: 3, address: 4, kelurahan: 5, kecamatan: 6,
  city: 7, province: 8, occupation: 9, religion: 10, level: 11, type: 12,
  idType: 13, idNumber: 14, idName: 15, taxId: 16, taxName: 17,
  dob: 18, gender: 19, plafon: 20, notes: 21,
} as const;

function R(o: Partial<Record<keyof typeof C, string>>): string[] {
  const a = new Array(22).fill('');
  for (const [k, v] of Object.entries(o)) a[(C as any)[k]] = v;
  return a;
}

async function toBuffer(rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Import Pelanggan');
  ws.addRow(HEADERS);
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

describe('CustomersService customerType static enum', () => {
  let service: CustomersService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      customer: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
      },
      customerTier: { findUnique: jest.fn().mockResolvedValue(null) },
      branch: { findUnique: jest.fn().mockResolvedValue(null) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<CustomersService>(CustomersService);

    prisma.customer.create.mockImplementation(async ({ data }: any) => ({
      id: 'cust-1',
      ...data,
      tier: null,
      preferredBranch: null,
      creditLimit: { toNumber: () => data.creditLimit ?? 0 },
      creditUsed: { toNumber: () => 0 },
      createdAt: new Date(),
    }));
  });

  describe('resolveCustomerType', () => {
    it('resolves case-insensitively to lowercase', async () => {
      await expect(service.resolveCustomerType('WHOLESALE')).resolves.toBe('wholesale');
      await expect(service.resolveCustomerType('Retail')).resolves.toBe('retail');
      await expect(service.resolveCustomerType('CORPORATE')).resolves.toBe('corporate');
    });

    it('rejects unknown values, quoting the offender', async () => {
      await expect(service.resolveCustomerType('vip')).rejects.toThrow('"vip"');
      await expect(service.resolveCustomerType('')).rejects.toThrow('tidak dikenal');
    });
  });

  describe('create/update with static validation', () => {
    it('stores canonical lowercase on create', async () => {
      await service.create(
        { customerType: 'Wholesale', name: 'PT Maju', phone: '0812000111222' } as any,
        'user-1',
      );
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ customerType: 'wholesale' }) }),
      );
    });

    it('rejects unknown types on create without writing', async () => {
      await expect(
        service.create({ customerType: 'vip', name: 'X', phone: '0812000111222' } as any, 'user-1'),
      ).rejects.toThrow('"vip"');
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });

    it('rejects unknown types on update', async () => {
      prisma.customer.findUnique.mockResolvedValue({ id: 'c1', email: null, phone: '0811' });
      await expect(service.update('c1', { customerType: 'vip' } as any, 'user-1')).rejects.toThrow(
        '"vip"',
      );
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });
  });

  describe('import with static validation', () => {
    it('preview flags unknown types with row number and quoted value', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'Budi', phone: '081234567890', type: 'vip' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.errorCount).toBe(1);
      expect(res.rows[0].errors.join(' ')).toMatch(/Baris 2.*"vip"/);
    });

    it('confirm fails rows with unknown types, quoting the value', async () => {
      const res = await service.confirmCustomerImport(
        {
          rows: [
            {
              rowNumber: 2,
              rowNumbers: [2],
              name: 'Budi',
              phone: '081234567890',
              customerType: 'vip',
              isUpdate: false,
              errors: [],
            },
          ],
        } as any,
        'user-1',
      );
      expect(res.failed).toBe(1);
      expect(res.errors[0].error).toMatch(/"vip"/);
    });
  });
});
