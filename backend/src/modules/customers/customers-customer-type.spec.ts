import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { CustomersService } from './customers.service';

/**
 * IGDERP-382 — customerType validated against the customer_types master.
 * - Only kind='customer' rows count; kind='sales' (Credit/Direct) never validates.
 * - Case-insensitive match, canonical lowercase storage, offender quoted on reject.
 * - Empty master / DB error → legacy triple fallback so writes never 500.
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

describe('CustomersService customerType master (IGDERP-382)', () => {
  let service: CustomersService;
  let prisma: any;

  const MASTER = [{ code: 'RETAIL' }, { code: 'WHOLESALE' }, { code: 'CORPORATE' }];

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
      // Populated per-test (master hit) or left empty (legacy fallback)
      customerType: { findMany: jest.fn().mockResolvedValue([]) },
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
    it('resolves case-insensitively against kind=customer rows only', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
      await expect(service.resolveCustomerType('WHOLESALE')).resolves.toBe('wholesale');
      expect(prisma.customerType.findMany).toHaveBeenCalledWith({
        where: { kind: 'customer', isActive: true, deletedAt: null },
        select: { code: true },
      });
    });

    it('rejects unknown values, quoting the offender', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
      await expect(service.resolveCustomerType('vip')).rejects.toThrow('"vip"');
    });

    it('falls back to the legacy triple when the master is empty', async () => {
      prisma.customerType.findMany.mockResolvedValue([]);
      await expect(service.resolveCustomerType('retail')).resolves.toBe('retail');
      await expect(service.resolveCustomerType('nope')).rejects.toThrow('"nope"');
    });

    it('falls back to the legacy triple when the master query fails', async () => {
      prisma.customerType.findMany.mockRejectedValue(new Error('column kind does not exist'));
      await expect(service.resolveCustomerType('corporate')).resolves.toBe('corporate');
    });
  });

  describe('create/update with master validation', () => {
    it('stores canonical lowercase when master matches uppercase input', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
      await service.create(
        { customerType: 'Wholesale', name: 'PT Maju', phone: '0812000111222' } as any,
        'user-1',
      );
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ customerType: 'wholesale' }) }),
      );
    });

    it('rejects unknown types on create without writing', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
      await expect(
        service.create({ customerType: 'vip', name: 'X', phone: '0812000111222' } as any, 'user-1'),
      ).rejects.toThrow('"vip"');
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });

    it('rejects unknown types on update', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
      prisma.customer.findUnique.mockResolvedValue({ id: 'c1', email: null, phone: '0811' });
      await expect(service.update('c1', { customerType: 'vip' } as any, 'user-1')).rejects.toThrow(
        '"vip"',
      );
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });
  });

  describe('import with master validation', () => {
    it('preview flags unknown types with row number and quoted value', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'Budi', phone: '081234567890', type: 'vip' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.errorCount).toBe(1);
      expect(res.rows[0].errors.join(' ')).toMatch(/Baris 2.*"vip"/);
    });

    it('confirm fails rows with unknown types, quoting the value', async () => {
      prisma.customerType.findMany.mockResolvedValue(MASTER);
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
