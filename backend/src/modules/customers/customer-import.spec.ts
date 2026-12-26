import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { CustomersService } from './customers.service';

/**
 * Customer XLSX import specs (mocked Prisma), 21-col template (IGDERP-360 sapaan):
 * preview is read-only, confirm routes through create()/update().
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

// Column indexes for readable row building.
const C = {
  code: 0, greeting: 1, name: 2, phone: 3, address: 4, kelurahan: 5, kecamatan: 6,
  city: 7, province: 8, occupation: 9, religion: 10, level: 11,
  idType: 12, idNumber: 13, idName: 14, taxId: 15, taxName: 16,
  dob: 17, gender: 18, plafon: 19, notes: 20,
} as const;

function R(o: Partial<Record<keyof typeof C, string>>): string[] {
  const a = new Array(21).fill('');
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

describe('CustomersService customer XLSX import', () => {
  let service: CustomersService;
  let prisma: {
    customer: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    customerTier: { findUnique: jest.Mock; findFirst: jest.Mock; findMany: jest.Mock };
    district: { findMany: jest.Mock; findFirst: jest.Mock };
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
      customerTier: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([
          { id: 'tier-user', code: 'USER', level: 0 },
          { id: 'tier-silver', code: 'SILVER', level: 1 },
        ]),
      },
      district: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<CustomersService>(CustomersService);
  });

  function mockCreateOk(id = 'cust-new') {
    prisma.customer.findUnique.mockResolvedValue(null);
    prisma.customer.findFirst.mockResolvedValue(null);
    prisma.customerTier.findFirst.mockImplementation(async ({ where }: any) => {
      if (where?.code) return { id: `tier-${String(where.code).toLowerCase()}`, code: where.code };
      return null;
    });
    prisma.customer.create.mockImplementation(async ({ data }: any) => ({
      id,
      ...data,
      tier: null,
      preferredBranch: null,
      creditLimit: { toNumber: () => data.creditLimit ?? 0 },
      creditUsed: { toNumber: () => 0 },
      createdAt: new Date(),
    }));
  }

  function mockUpdateOk(id: string, phone: string) {
    prisma.customer.update.mockImplementation(async ({ data }: any) => ({
      id,
      customerCode: 'CUST-X',
      name: 'Updated',
      email: null,
      phone: data.phone ?? phone,
      subdistrict: null,
      tier: null,
      creditLimit: { toNumber: () => 0 },
      creditUsed: { toNumber: () => 0 },
      isBlacklisted: false,
      isActive: true,
      updatedAt: new Date(),
    }));
  }

  describe('previewCustomerImport (read-only)', () => {
    it('flags valid 21-col rows and performs no writes', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ code: 'C-1', name: 'Budi', phone: '081234567890', address: 'Jl. A', kelurahan: 'Kepatihan', kecamatan: 'Kaliwates', occupation: 'Wiraswasta', religion: 'Islam', level: 'SILVER', idType: 'KTP', idNumber: '3509010101900001', idName: 'BUDI SANTOSO', dob: '15/01/1990', gender: 'L', plafon: '1500000', notes: 'x' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.validCount).toBe(1);
      expect(res.errorCount).toBe(0);
      expect(res.rows[0]).toMatchObject({
        rowNumber: 2,
        rowNumbers: [2],
        name: 'Budi',
        phone: '081234567890',
        kelurahan: 'Kepatihan',
        subdistrict: 'Kaliwates',
        occupation: 'Wiraswasta',
        religion: 'Islam',
        tierCode: 'SILVER',
        level: 'SILVER',
        dateOfBirth: '1990-01-15',
        gender: 'L',
        idType: 'KTP',
        idNumber: '3509010101900001',
        idName: 'BUDI SANTOSO',
        creditLimit: 1500000,
        isUpdate: false,
        errors: [],
      });
      expect(prisma.customer.create).not.toHaveBeenCalled();
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });

    it('marks rows matching existing phone/code as updates', async () => {
      prisma.customer.findMany.mockImplementation(async ({ where }: any) => {
        if (where.phone) return [{ id: 'cust-1', phone: '081234567890' }];
        if (where.customerCode) return [{ id: 'cust-2', customerCode: 'C-9' }];
        return [];
      });
      const buf = await toBuffer([
        R({ name: 'Budi', phone: '081234567890' }),
        R({ code: 'C-9', name: 'Baru', phone: '081999999999' }),
        R({ name: 'Baru2', phone: '081888888888' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows.map((r) => r.isUpdate)).toEqual([true, true, false]);
      expect(res.validCount).toBe(3);
    });

    it('reports phone/date/gender errors per row', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'Bad Phone', phone: '123' }),
        R({ name: 'Bad Date', phone: '081234567890', dob: '31/02/2020' }),
        R({ name: 'Bad Gender', phone: '081234567891', gender: 'X' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.validCount).toBe(0);
      expect(res.errorCount).toBe(3);
      expect(res.rows[0].errors.join(' ')).toMatch(/Kontak/);
      expect(res.rows[1].errors.join(' ')).toMatch(/Tanggal Lahir/);
      expect(res.rows[2].errors.join(' ')).toMatch(/Jenis Kelamin/);
    });

    it('validates kecamatan: Jember canonical, Jatim nasional accepted, unknown rejected (IGDERP-361)', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'Ok', phone: '081234567890', kecamatan: 'sumbersari' }),
        R({ name: 'Nasional', phone: '081234567891', kecamatan: 'TAPEN' }),
        R({ name: 'Luar', phone: '081234567892', kecamatan: 'Lain-lain' }),
        R({ name: 'Bad', phone: '081234567893', kecamatan: 'Antah Berantah' }),
        R({ name: 'Blank', phone: '081234567894' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows[0].subdistrict).toBe('Sumbersari'); // canonical spelling
      expect(res.rows[0].errors).toEqual([]);
      expect(res.rows[1].subdistrict).toBe('Tapen'); // Jatim nasional accepted
      expect(res.rows[1].errors).toEqual([]);
      expect(res.rows[2].subdistrict).toBe('Lain-lain'); // sentinel
      expect(res.rows[2].errors).toEqual([]);
      expect(res.rows[3].errors.join(' ')).toMatch(/Kecamatan/);
      expect(res.rows[4].subdistrict).toBeUndefined();
      expect(res.rows[4].errors).toEqual([]);
    });

    it('accepts national districts from prisma.district outside Jatim', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      prisma.district.findMany.mockResolvedValue([{ name: 'Menteng' }]);
      const buf = await toBuffer([
        R({ name: 'Jakarta', phone: '081234567890', kecamatan: 'menteng', city: 'Jakarta Pusat', province: 'DKI Jakarta' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows[0].subdistrict).toBe('Menteng');
      expect(res.rows[0].errors).toEqual([]);
      expect(prisma.district.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            OR: [{ name: { equals: 'menteng', mode: 'insensitive' } }],
          },
        }),
      );
    });

    it('normalizes sapaan variants, rejects unknown (IGDERP-360)', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'A', phone: '081234567890', greeting: 'MBK' }),
        R({ name: 'B', phone: '081234567891', greeting: 'toko' }),
        R({ name: 'C', phone: '081234567892', greeting: 'kak' }),
        R({ name: 'D', phone: '081234567893' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows[0].greeting).toBe('mbak');
      expect(res.rows[0].errors).toEqual([]);
      expect(res.rows[1].greeting).toBe('toko');
      expect(res.rows[2].errors.join(' ')).toMatch(/Sapaan/);
      expect(res.rows[3].greeting).toBeUndefined();
      expect(res.rows[3].errors).toEqual([]);
    });

    it('maps USER level to USER and rejects unknown levels', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'A', phone: '081234567890', level: 'USER' }),
        R({ name: 'B', phone: '081234567891', level: 'silver' }),
        R({ name: 'C', phone: '081234567892', level: 'VIP' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows[0].tierCode).toBe('USER');
      expect(res.rows[1].tierCode).toBe('SILVER');
      expect(res.rows[2].errors.join(' ')).toMatch(/Level/);
    });

    it('requires identity jenis+nomor paired, normalizes PASPOR', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'A', phone: '081234567890', idType: 'paspor', idNumber: 'X123' }),
        R({ name: 'B', phone: '081234567891', idType: 'KTP' }),
        R({ name: 'C', phone: '081234567892', idNumber: '999' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows[0].idType).toBe('PASSPORT');
      expect(res.rows[0].errors).toEqual([]);
      expect(res.rows[1].errors.join(' ')).toMatch(/Identitas/);
      expect(res.rows[2].errors.join(' ')).toMatch(/Identitas/);
    });

    it('accepts plain-digit plafon and rejects formatted values', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'A', phone: '081234567890', plafon: '1500000' }),
        R({ name: 'B', phone: '081234567891', plafon: '1.500.000' }),
        R({ name: 'C', phone: '081234567892', plafon: 'abc' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows[0].creditLimit).toBe(1500000);
      expect(res.rows[0].errors).toEqual([]);
      expect(res.rows[1].errors.join(' ')).toMatch(/Plafon/);
      expect(res.rows[2].errors.join(' ')).toMatch(/Plafon/);
    });

    it('errors on within-file phone duplicates with different names', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'ERHA CELL', phone: '081216330473' }),
        R({ name: 'RA CELL JBR', phone: '081216330473' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows).toHaveLength(2);
      expect(res.rows[0].errors).toEqual([]);
      expect(res.rows[1].errors.join(' ')).toMatch(/duplikat/);
      expect(res.errorCount).toBe(1);
    });

    it('merges within-file phone duplicates for the same person', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      const buf = await toBuffer([
        R({ name: 'Budi', phone: '081234567890' }),
        R({ name: 'Budi', phone: '081234567890' }),
      ]);
      const res = await service.previewCustomerImport(buf);
      expect(res.rows).toHaveLength(1);
      expect(res.rows[0].rowNumbers).toEqual([2, 3]);
      expect(res.errorCount).toBe(0);
    });

    it('rejects workbooks missing Nama/Kontak columns', async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Import Pelanggan');
      ws.addRow(['Kode', 'Alamat']);
      ws.addRow(['C-1', 'Jl. A']);
      const buf = (await wb.xlsx.writeBuffer()) as Buffer;
      await expect(service.previewCustomerImport(buf)).rejects.toThrow();
    });
  });

  describe('confirmCustomerImport', () => {
    it('creates new customers via create() with 22-col fields and city defaults', async () => {
      mockCreateOk();
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi',
              phone: '081234567890',
              kelurahan: 'Kepatihan',
              subdistrict: 'Kaliwates',
              occupation: 'Wiraswasta',
              religion: 'Islam',
              tierCode: 'SILVER',
              idType: 'KTP',
              idNumber: '3509010101900001',
              idName: 'BUDI SANTOSO',
              creditLimit: 1500000,
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 1, updated: 0, skipped: 0, failed: 0 });
      expect(res.customerIds).toHaveLength(1);
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Budi',
            kelurahan: 'Kepatihan',
            subdistrict: 'KALIWATES',
            city: 'JEMBER',
            province: 'JAWA TIMUR',
            occupation: 'Wiraswasta',
            religion: 'Islam',
            tierId: 'tier-silver',
            idType: 'KTP',
            idNumber: '3509010101900001',
            idName: 'BUDI SANTOSO',
            creditLimit: 1500000,
          }),
        }),
      );
    });

    it('assigns lowest active tier to a new customer with blank level, keeps existing tier on update', async () => {
      mockCreateOk();
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi Baru',
              phone: '081234567890',
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 1, updated: 0, skipped: 0, failed: 0 });
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: 'tier-user' }),
        }),
      );

      prisma.customer.create.mockClear();
      prisma.customer.findFirst.mockResolvedValue({
        id: 'cust-1',
        phone: '081234567891',
      });
      prisma.customer.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === 'cust-1') return { id: 'cust-1', phone: '081234567891' };
        return null;
      });
      mockUpdateOk('cust-1', '081234567891');
      const updatedRes = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [3],
              name: 'Budi Lama',
              phone: '081234567891',
            },
          ],
        },
        'user-1',
      );
      expect(updatedRes).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 });
      expect(prisma.customer.create).not.toHaveBeenCalled();
      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ tierId: expect.anything() }),
        }),
      );
    });

    it('accepts national district during confirm/import', async () => {
      mockCreateOk();
      prisma.district.findMany.mockResolvedValue([{ name: 'Menteng' }]);
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Jakarta',
              phone: '081234567890',
              subdistrict: 'MENTENG',
              city: 'Jakarta Pusat',
              province: 'DKI Jakarta',
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 1, updated: 0, skipped: 0, failed: 0 });
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subdistrict: 'MENTENG',
            city: 'JAKARTA PUSAT',
            province: 'DKI JAKARTA',
          }),
        }),
      );
    });

    it('uses file city/province when provided', async () => {
      mockCreateOk();
      await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi',
              phone: '081234567890',
              city: 'Banyuwangi',
              province: 'Jawa Timur',
            },
          ],
        },
        'user-1',
      );
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ city: 'BANYUWANGI', province: 'JAWA TIMUR' }),
        }),
      );
    });

    it('updates the existing customer matched by phone', async () => {
      prisma.customer.findFirst.mockResolvedValue({
        id: 'cust-1',
        phone: '081234567890',
      });
      prisma.customer.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === 'cust-1') return { id: 'cust-1', phone: '081234567890' };
        return null;
      });
      mockUpdateOk('cust-1', '081234567890');
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi Baru',
              phone: '081234567890',
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 });
      expect(res.customerIds).toEqual(['cust-1']);
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });

    it('does not clobber stored city/province on update when file blanks them', async () => {
      prisma.customer.findFirst.mockResolvedValue({
        id: 'cust-1',
        phone: '081234567890',
      });
      prisma.customer.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === 'cust-1') return { id: 'cust-1', phone: '081234567890' };
        return null;
      });
      mockUpdateOk('cust-1', '081234567890');
      await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi Baru',
              phone: '081234567890',
            },
          ],
        },
        'user-1',
      );
      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ city: expect.anything(), province: expect.anything() }),
        }),
      );
    });

    it('prefers customerCode match over phone match', async () => {
      prisma.customer.findUnique.mockResolvedValue({
        id: 'cust-2',
        customerCode: 'C-9',
        phone: '081000000000',
      });
      mockUpdateOk('cust-2', '081234567890');
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [3],
              customerCode: 'C-9',
              name: 'Via Kode',
              phone: '081234567890',
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 0, updated: 1, failed: 0 });
      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'cust-2' } }),
      );
    });

    it('reports per-row failures without throwing', async () => {
      mockCreateOk();
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Ok',
              phone: '081234567890',
            },
            { rowNumbers: [3], name: 'Bad', phone: 'not-a-phone' },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 1, updated: 0, skipped: 0, failed: 1 });
      expect(res.errors).toHaveLength(1);
      expect(res.errors[0].row).toBe(3);
    });

    it('skips the existing customer in skip mode (no update)', async () => {
      prisma.customer.findFirst.mockResolvedValue({
        id: 'cust-1',
        phone: '081234567890',
      });
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          duplicateMode: 'skip',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi Baru',
              phone: '081234567890',
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 0, updated: 0, skipped: 1, failed: 0 });
      expect(res.customerIds).toEqual([]);
      expect(prisma.customer.update).not.toHaveBeenCalled();
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });

    it('overwrites the existing customer in overwrite mode', async () => {
      prisma.customer.findFirst.mockResolvedValue({
        id: 'cust-1',
        phone: '081234567890',
      });
      prisma.customer.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === 'cust-1') return { id: 'cust-1', phone: '081234567890' };
        return null;
      });
      mockUpdateOk('cust-1', '081234567890');
      const res = await service.confirmCustomerImport(
        {
          fileName: 'import.xlsx',
          duplicateMode: 'overwrite',
          rows: [
            {
              rowNumbers: [2],
              name: 'Budi Baru',
              phone: '081234567890',
            },
          ],
        },
        'user-1',
      );
      expect(res).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 });
      expect(res.customerIds).toEqual(['cust-1']);
      expect(prisma.customer.update).toHaveBeenCalled();
    });

    it('throws on empty rows', async () => {
      await expect(
        service.confirmCustomerImport({ fileName: 'x.xlsx', rows: [] }, 'user-1'),
      ).rejects.toThrow(/Tidak ada baris/);
    });
  });
});
