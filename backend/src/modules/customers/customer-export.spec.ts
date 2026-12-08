import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { CustomersService } from './customers.service';

/**
 * Customer XLSX export specs (mocked Prisma):
 * header order byte-identical (22 cols, IGDERP-360 sapaan), field mapping (incl. dd/mm/yyyy),
 * and export → parse → preview round-trip with 0 errors.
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

describe('CustomersService customer XLSX export (round-trip)', () => {
  let service: CustomersService;
  let prisma: {
    customer: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    customerTier: { findUnique: jest.Mock };
    supplier: { findMany: jest.Mock; findFirst: jest.Mock };
  };

  const customerRow = {
    id: 'cust-1',
    customerCode: 'CUST-001',
    greeting: 'mas',
    name: 'Budi Santoso',
    phone: '081234567890',
    address: 'Jl. Merdeka No. 1',
    kelurahan: 'Kepatihan',
    subdistrict: 'Kaliwates',
    city: 'Jember',
    province: 'Jawa Timur',
    occupation: 'Wiraswasta',
    religion: 'Islam',
    tier: { code: 'SILVER' },
    customerType: 'retail',
    idType: 'KTP',
    idNumber: '3509010101900001',
    idName: 'BUDI SANTOSO',
    taxId: '',
    taxName: '',
    dateOfBirth: new Date('1990-01-15T00:00:00.000Z'),
    gender: 'L',
    creditLimit: 1500000,
    notes: 'Pelanggan setia',
  };

  beforeEach(async () => {
    prisma = {
      customer: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      customerTier: { findUnique: jest.fn() },
      // IGDERP-381: export excludes rows migrated to the suppliers table
      supplier: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    prisma.customer.findMany.mockResolvedValue([customerRow]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<CustomersService>(CustomersService);
  });

  it('emits headers byte-identical to the template in exact order', async () => {
    const buf = await service.exportCustomersToXlsx();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const headers = (wb.getWorksheet('Import Pelanggan')!.getRow(1).values as any[]).slice(1);
    expect(headers).toEqual(HEADERS);
    expect(wb.getWorksheet('Import Pelanggan')!.rowCount).toBe(2);
  });

  it('maps one customer with dd/mm/yyyy date of birth', async () => {
    const buf = await service.exportCustomersToXlsx();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const values = (wb.getWorksheet('Import Pelanggan')!.getRow(2).values as any[]).slice(1);
    expect(values).toEqual([
      'CUST-001',
      'mas',
      'Budi Santoso',
      '081234567890',
      'Jl. Merdeka No. 1',
      'Kepatihan',
      'Kaliwates',
      'Jember',
      'Jawa Timur',
      'Wiraswasta',
      'Islam',
      'SILVER',
      'retail',
      'KTP',
      '3509010101900001',
      'BUDI SANTOSO',
      '',
      '',
      '15/01/1990',
      'L',
      '1500000',
      'Pelanggan setia',
    ]);
  });

  it('exports blank date of birth when absent', async () => {
    prisma.customer.findMany.mockResolvedValue([{ ...customerRow, dateOfBirth: null }]);
    const buf = await service.exportCustomersToXlsx();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const values = (wb.getWorksheet('Import Pelanggan')!.getRow(2).values as any[]).slice(1);
    expect(values[18]).toBe('');
  });

  it('round-trips: export → parse → preview yields 0 errors', async () => {
    const buf = await service.exportCustomersToXlsx();
    prisma.customer.findMany.mockResolvedValue([]); // no existing matches
    const out = await service.previewCustomerImport(buf);
    expect(out.errorCount).toBe(0);
    expect(out.validCount).toBe(1);
    expect(out.rows[0]).toMatchObject({
      greeting: 'mas',
      name: 'Budi Santoso',
      phone: '081234567890',
      kelurahan: 'Kepatihan',
      subdistrict: 'Kaliwates',
      city: 'Jember',
      province: 'Jawa Timur',
      occupation: 'Wiraswasta',
      religion: 'Islam',
      tierCode: 'SILVER',
      dateOfBirth: '1990-01-15',
      gender: 'L',
      customerType: 'retail',
      idType: 'KTP',
      idNumber: '3509010101900001',
      idName: 'BUDI SANTOSO',
      creditLimit: 1500000,
    });
  });
});
