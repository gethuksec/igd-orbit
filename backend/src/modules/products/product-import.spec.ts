import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { ConfirmProductImportDto } from './dto/confirm-product-import.dto';
import { ProductsService } from './products.service';

// Same Decimal stub as products.service.spec.ts (repo has no lockfile;
// fresh installs may resolve a client without the Prisma.Decimal re-export).
jest.mock('@prisma/client', () => {
  const actual = jest.requireActual('@prisma/client');
  class DecimalStub {
    private v: string;
    constructor(v: any) {
      this.v = String(v);
    }
    toString() {
      return this.v;
    }
    valueOf() {
      return Number(this.v);
    }
    toNumber() {
      return Number(this.v);
    }
  }
  return { ...actual, Prisma: { Decimal: DecimalStub } };
});

const ExcelJS = require('exceljs');
const { buildProductImportHeaders } = require('../../shared/utils/product-import-template');

const MASTERS = {
  tiers: ['USER', 'SILVER', 'GOLD', 'PLATINUM'],
  branches: ['Cabang A'],
  warehouses: ['Gudang Pusat', 'Gudang Cabang'],
};
const HEADERS: string[] = buildProductImportHeaders(MASTERS);

async function xlsx(headers: string[], rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

/** Full dynamic-header row with defaults; overrides by header label. */
function fullRow(over: Record<string, any> = {}): any[] {
  const base: Record<string, any> = {
    Barcode: '310720160001',
    Item: 'Produk A',
    'Nama Tercetak': 'Produk A Cetak',
    Satuan: 'Pcs',
    Kategori: 'Spare Part',
    Grade: 'Original',
    Merek: 'Merek X',
    Ukuran: 'M',
    Warna: 'Hitam',
    'Jasa(Y/N)': 'N',
    'SN(1)/Bahan(2)': '2',
    'Harga Modal': 100000,
    Supplier: 'Supplier Y',
    'Harga USER': 150000,
    'Harga SILVER': 145000,
    'Harga GOLD': 140000,
    'Harga PLATINUM': 135000,
    'Harga Cabang A': 0,
    'Stok Gudang Pusat': 0,
    'Stok Gudang Cabang': 0,
  };
  const row = HEADERS.map((h: string) => base[h] ?? over[h] ?? '');
  for (const [k, v] of Object.entries(over)) {
    const i = HEADERS.indexOf(k);
    if (i >= 0) row[i] = v;
  }
  return row;
}

describe('ProductsService — XLSX product import', () => {
  let service: ProductsService;
  let prisma: any;

  const lookups = () => {
    prisma.category.findMany.mockResolvedValue([{ id: 'cat-1', name: 'Spare Part', code: 'CAT-SP' }]);
    prisma.productGrade.findMany.mockResolvedValue([{ id: 'grade-1', name: 'Original', isActive: true }]);
    prisma.brand.findMany.mockResolvedValue([{ id: 'brand-1', name: 'Merek X', code: 'BRAND-X' }]);
    prisma.unit.findMany.mockResolvedValue([{ id: 'unit-1', name: 'Pcs' }]);
    prisma.size.findMany.mockResolvedValue([{ id: 'size-1', name: 'M' }]);
    prisma.color.findMany.mockResolvedValue([{ id: 'color-1', name: 'Hitam' }]);
    prisma.warehouse.findMany.mockResolvedValue([
      { id: 'wh-0', name: 'Gudang Pusat' },
      { id: 'wh-1', name: 'Gudang Cabang' },
    ]);
    prisma.supplier.findMany.mockResolvedValue([{ id: 'sup-1', name: 'Supplier Y' }]);
    prisma.customerTier.findMany.mockResolvedValue(
      MASTERS.tiers.map((t, i) => ({ id: `tier-${t.toLowerCase()}`, code: t, name: t, level: i })),
    );
    prisma.branch.findMany.mockResolvedValue(MASTERS.branches.map((b) => ({ name: b })));
    prisma.category.findUnique.mockResolvedValue({ id: 'cat-1', name: 'Spare Part' });
    prisma.brand.findUnique.mockResolvedValue({ id: 'brand-1', name: 'Merek X' });
    prisma.color.findUnique.mockResolvedValue(null);
  };

  beforeEach(async () => {
    prisma = {
      product: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn(), update: jest.fn() },
      category: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
      brand: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
      productGrade: {
        findMany: jest.fn().mockResolvedValue([]),
        // Anchor-only (R8 over global master): unknown names resolve null
        // so preview/confirm reject them instead of auto-creating.
        findFirst: jest.fn().mockImplementation(async (args: any) => {
          const name = args?.where?.name?.equals;
          if (name && String(name).toLowerCase() === 'original') {
            return { id: 'grade-1', name: 'Original', isActive: true };
          }
          return null;
        }),
        findUnique: jest.fn().mockImplementation(async (args: any) => {
          if (args?.where?.id === 'grade-1' || args?.where?.id === 'grade-new') {
            return { id: args.where.id, name: 'Original', isActive: true };
          }
          return null;
        }),
        create: jest.fn(),
      },
      color: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
      unit: { findMany: jest.fn() },
      size: { findMany: jest.fn() },
      customerTier: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findMany: jest.fn().mockResolvedValue([]) },
      warehouse: { findMany: jest.fn() },
      supplier: { findMany: jest.fn() },
      productStock: { upsert: jest.fn() },
      productTierPrice: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue([{ next: 7 }]),
    };
    prisma.product.findUnique.mockResolvedValue(null);
    prisma.product.findFirst.mockResolvedValue(null);
    prisma.product.create.mockImplementation(async ({ data }: any) => ({
      id: 'prod-new',
      ...data,
      category: { id: 'cat-1', code: 'CAT-SP', name: 'Spare Part' },
      brand: { id: 'brand-1', code: 'BRAND-X', name: 'Merek X' },
      productStocks: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }));
    prisma.product.update.mockImplementation(async ({ data }: any) => ({
      id: 'prod-1',
      sku: 'PROD-1',
      barcode: '310720160001',
      name: 'Produk A',
      costPrice: 100000,
      ...data,
      category: { id: 'cat-1', code: 'CAT-SP', name: 'Spare Part' },
      brand: null,
      productStocks: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    }));
    lookups();

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<ProductsService>(ProductsService);
  });

  describe('previewProductImport', () => {
    it('looks up existing products in ONE bulk query, never per row (504 regression)', async () => {
      const rows = Array.from({ length: 60 }, (_, i) =>
        fullRow({ Barcode: `31072016${String(i).padStart(4, '0')}`, Item: `Produk Bulk ${i}` }),
      );
      const buf = await xlsx(HEADERS, rows);
      const out = await service.previewProductImport(buf);
      expect(out.rows.length).toBe(60);
      // one findMany for identity, zero per-row findFirst
      expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.product.findFirst).not.toHaveBeenCalled();
    });

    it('marks a row as update when the prefetched barcode/name already exists', async () => {
      prisma.product.findMany.mockResolvedValue([
        { barcode: '310720160001', name: 'Produk A' },
        { barcode: null, name: 'Produk Lain' },
      ]);
      const buf = await xlsx(HEADERS, [
        fullRow({}), // barcode exists -> update
        fullRow({ Barcode: '999', Item: 'Produk Lain' }), // name match -> update
        fullRow({ Barcode: '998', Item: 'Produk Baru Sekali' }), // create
      ]);
      const out = await service.previewProductImport(buf);
      expect(out.rows.map((r: any) => r.action)).toEqual(['update', 'update', 'create']);
    });

    it("treats '-' placeholders in optional columns as empty (template's own example syntax)", async () => {
      // The generated template/export writes '-' for "no value" in Ukuran etc.
      const buf = await xlsx(HEADERS, [
        fullRow({ Ukuran: '-', Merek: '-', Warna: '-' }),
      ]);
      const out = await service.previewProductImport(buf);
      expect(out.errorCount).toBe(0);
      expect(out.rows[0].sizeId).toBeUndefined();
      expect(out.rows[0].brandName).toBeUndefined();
      expect(out.rows[0].colorName).toBeUndefined();
    });

    it('resolves ids/names/prices/memberPricing/stocks and stays read-only', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ 'Stok Gudang Pusat': 10 })]);
      const out = await service.previewProductImport(buf);
      expect(out.errorCount).toBe(0);
      expect(out.validCount).toBe(1);
      const r = out.rows[0];
      expect(r).toMatchObject({
        barcode: '310720160001',
        name: 'Produk A',
        printedName: 'Produk A Cetak',
        categoryId: 'cat-1',
        brandId: 'brand-1',
        unitId: 'unit-1',
        sizeId: 'size-1',
        colorId: 'color-1',
        grade: 'Original',
        gradeId: 'grade-1',
        costPrice: 100000,
        isService: false,
        trackSerial: false,
        supplierId: 'sup-1',
        action: 'create',
      });
      expect(r.memberPricing).toEqual({
        'tier-user': { price: 150000 },
        'tier-silver': { price: 145000 },
        'tier-gold': { price: 140000 },
        'tier-platinum': { price: 135000 },
      });
      expect(r.stocks).toHaveLength(2);
      expect(r.stocks).toEqual(
        expect.arrayContaining([
          { warehouseId: 'wh-0', warehouseName: 'Gudang Pusat', quantity: 10 },
        ]),
      );
      expect(r.stocks.filter((s: any) => s.quantity === 0)).toHaveLength(1);
      // READ-ONLY: no writes of any kind
      expect(prisma.product.create).not.toHaveBeenCalled();
      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(prisma.productStock.upsert).not.toHaveBeenCalled();
      expect(prisma.category.create).not.toHaveBeenCalled();
      expect(prisma.brand.create).not.toHaveBeenCalled();
      expect(prisma.color.create).not.toHaveBeenCalled();
    });

    it('flags missing prices + unknown unit/size, nulls unknown supplier, auto-creates unknown color', async () => {
      const buf = await xlsx(HEADERS, [
        fullRow({ 'Harga USER': '', Satuan: 'Lusin', Ukuran: 'XXL', Warna: 'Biru Langit', Supplier: ' entah ' }),
      ]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.errorCount).toBe(1);
      const errs = out.rows[0].errors.join(' | ');
      expect(errs).toMatch(/Harga USER/);
      expect(errs).toMatch(/Satuan/);
      expect(errs).toMatch(/Ukuran/);
      expect(errs).not.toMatch(/Warna/); // R8: warna auto-creates, no error
      expect(out.rows[0].willCreateColor).toBe(true);
      expect(out.rows[0].supplierId).toBeUndefined(); // unknown supplier -> null, no error
    });

    it('rejects unknown kategori (anchor, no auto-create)', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ Kategori: 'Kategori Fiktif' })]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.rows[0].errors.join(' | ')).toMatch(/Kategori.*tidak dikenal/);
      expect(out.rows[0].willCreateCategory).toBe(false);
    });

    it('rejects unknown grade (anchor, no auto-create)', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ Grade: 'Grade Fiktif' })]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.rows[0].errors.join(' | ')).toMatch(/Grade.*tidak dikenal/);
    });

    it('rejects missing satuan + grade (red mandatory)', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ Satuan: '', Grade: '' })]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      const errs = out.rows[0].errors.join(' | ');
      expect(errs).toMatch(/Satuan wajib diisi/);
      expect(errs).toMatch(/Grade wajib diisi/);
    });

    it('flags unknown brand for auto-create (no error)', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ Merek: 'Merek Baru' })]);
      const out = await service.previewProductImport(buf);
      expect(out.errorCount).toBe(0);
      expect(out.rows[0].willCreateBrand).toBe(true);
      expect(out.rows[0].brandName).toBe('Merek Baru');
    });

    it('defaults empty stock cells to 0 (no error)', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ 'Stok Gudang Pusat': '' })]);
      const out = await service.previewProductImport(buf);
      expect(out.errorCount).toBe(0);
      expect(out.validCount).toBe(1);
      const byWh = new Map(out.rows[0].stocks.map((s: any) => [s.warehouseId, s.quantity]));
      expect(byWh.get('wh-0')).toBe(0);
      expect(byWh.get('wh-1')).toBe(0);
    });

    it('defaults fully blank stock columns to 0 across all warehouses', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ 'Stok Gudang Pusat': '', 'Stok Gudang Cabang': '' })]);
      const out = await service.previewProductImport(buf);
      expect(out.errorCount).toBe(0);
      expect(out.rows[0].stocks).toHaveLength(2);
      expect(out.rows[0].stocks.every((s: any) => s.quantity === 0)).toBe(true);
    });

    it('flags non-numeric and negative stock cells', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ 'Stok Gudang Pusat': 'abc', 'Stok Gudang Cabang': -3 })]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.errorCount).toBe(1);
      expect(out.rows[0].errors).toHaveLength(2);
      expect(out.rows[0].errors[0]).toBe(`Stok 'Stok Gudang Pusat' wajib diisi angka >= 0`);
      expect(out.rows[0].errors[1]).toBe(`Stok 'Stok Gudang Cabang' wajib diisi angka >= 0`);
    });

    it('rejects a stale template missing a newly added tier column', async () => {
      // Live masters gained a VIP tier after the file was downloaded.
      prisma.customerTier.findMany.mockResolvedValue([
        ...MASTERS.tiers.map((t, i) => ({ code: t, name: t, level: i })),
        { code: 'VIP', name: 'VIP', level: 4 },
      ]);
      const buf = await xlsx(HEADERS, [fullRow()]);
      await expect(service.previewProductImport(buf)).rejects.toThrow(/Template kedaluwarsa.*Harga VIP/);
    });

    it('rejects a stale template missing a newly added warehouse column', async () => {
      prisma.warehouse.findMany.mockResolvedValue([
        { id: 'wh-0', name: 'Gudang Pusat' },
        { id: 'wh-1', name: 'Gudang Cabang' },
        { id: 'wh-2', name: 'Gudang Baru' },
      ]);
      const buf = await xlsx(HEADERS, [fullRow()]);
      await expect(service.previewProductImport(buf)).rejects.toThrow(/Template kedaluwarsa.*Stok Gudang Baru/);
    });

    it('rejects an edited-unknown header at parse time', async () => {
      const badHeaders = [...HEADERS];
      badHeaders[1] = 'Itemz Produk';
      const buf = await xlsx(badHeaders, [fullRow()]);
      await expect(service.previewProductImport(buf)).rejects.toThrow(/Header tidak dikenal/);
    });

    it('resolves v3 Masa Garansi per tier, rejects non-numeric days (IGDERP-359)', async () => {
      const good = await xlsx(HEADERS, [fullRow({ 'Masa Garansi USER': 30, 'Masa Garansi SILVER': '60' })]);
      const res = await service.previewProductImport(good);
      expect(res.errorCount).toBe(0);
      expect(res.rows[0].warrantyByTier).toMatchObject({ 'tier-user': 30, 'tier-silver': 60 });

      const bad = await xlsx(HEADERS, [fullRow({ 'Masa Garansi GOLD': 'abc', 'Masa Garansi PLATINUM': -5 })]);
      const res2 = await service.previewProductImport(bad);
      expect(res2.rows[0].warrantyByTier).toEqual({});
      expect(res2.rows[0].errors.join(' | ')).toMatch(/Masa Garansi/);
    });

    it('flags a typo tier/branch price column instead of ignoring it', async () => {
      const typoHeaders = [...HEADERS, 'Harga TypoQ'];
      const row = [...fullRow(), 123];
      const buf = await xlsx(typoHeaders, [row]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.rows[0].errors.join(' | ')).toMatch(/Kolom 'Harga TypoQ' tidak dikenal/);
    });

    it('rejects a filled column for a deleted tier (old template)', async () => {
      // GOLD was deleted after the file was downloaded.
      prisma.customerTier.findMany.mockResolvedValue(
        MASTERS.tiers.filter((t) => t !== 'GOLD').map((t, i) => ({ code: t, name: t, level: i })),
      );
      const buf = await xlsx(HEADERS, [fullRow()]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.rows[0].errors.join(' | ')).toMatch(/Tier 'gold' tidak dikenal/);
    });

    it('rejects an ascending tier ladder (rankN+1 must not exceed rankN)', async () => {
      const buf = await xlsx(
        HEADERS,
        [fullRow({ 'Harga USER': 100, 'Harga SILVER': 120, 'Harga GOLD': 110, 'Harga PLATINUM': 105 })],
      );
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.rows[0].errors).toContain('Harga SILVER (120) tidak boleh lebih besar dari Harga USER (100)');
    });

    it('names the failing Harga column (not Diskon) on non-numeric tier cells', async () => {
      const buf = await xlsx(HEADERS, [fullRow({ 'Harga USER': 'abc' })]);
      const out = await service.previewProductImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.rows[0].errors).toContain('Harga USER harus berupa angka');
      expect(out.rows[0].errors.join(' | ')).not.toMatch(/Diskon/);
    });

    it('ignores an emptied column for a deleted tier', async () => {
      prisma.customerTier.findMany.mockResolvedValue(
        MASTERS.tiers.filter((t) => t !== 'GOLD').map((t, i) => ({ id: `tier-${t.toLowerCase()}`, code: t, name: t, level: i })),
      );
      const buf = await xlsx(HEADERS, [fullRow({ 'Harga GOLD': '' })]);
      const out = await service.previewProductImport(buf);
      expect(out.errorCount).toBe(0);
      expect(out.rows[0].memberPricing).not.toHaveProperty('tier-gold');
    });
  });

  describe('confirmProductImport', () => {
    /** 2-entry stocks covering every live warehouse (default 0). */
    const fullStocks = (over: Record<string, number> = {}) => [
      { warehouseId: 'wh-0', quantity: over['wh-0'] ?? 0 },
      { warehouseId: 'wh-1', quantity: over['wh-1'] ?? 0 },
    ];

    it('creates a new product (auto SKU, grade anchor) + upserts stocks', async () => {
      const out = await service.confirmProductImport(
        {
          fileName: 'template-produk.xlsx',
          rows: [
            {
              rowNumbers: [2],
              barcode: '310720160001',
              name: 'Produk A',
              printedName: 'Produk A Cetak',
              categoryId: 'cat-1',
              brandId: 'brand-1',
              unitId: 'unit-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 100000,
              isService: false,
              trackSerial: false,
              memberPricing: { 'tier-user': { price: 150000 }, 'tier-silver': { price: 145000 }, 'tier-platinum': { price: 5 } },
              warrantyByTier: { 'tier-user': 30, 'tier-silver': 60 }, // IGDERP-359, tier-id keyed
              stocks: fullStocks({ 'wh-0': 10 }),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 1, updated: 0, skipped: 0, failed: 0 });
      expect(out.productIds).toEqual(['prod-new']);
      expect(prisma.product.create).toHaveBeenCalledTimes(1);
      const data = prisma.product.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ name: 'Produk A', grade: 'Original', gradeId: 'grade-1', categoryId: 'cat-1' });
      // Pivot rework: warranty lands on product_tier_prices, not the product row.
      expect(data).not.toHaveProperty('warrantyByTier');
      expect(data).not.toHaveProperty('memberPricing');
      expect(prisma.productTierPrice.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({ productId: 'prod-new', tierId: 'tier-platinum', price: 5 }),
          expect.objectContaining({ productId: 'prod-new', tierId: 'tier-user', price: 150000, warrantyDays: 30 }),
          expect.objectContaining({ productId: 'prod-new', tierId: 'tier-silver', warrantyDays: 60 }),
        ]),
      });
      expect(data.sku).toMatch(/^PROD-/); // auto-generated SKU
      expect(prisma.productStock.upsert).toHaveBeenCalledTimes(1);
      expect(prisma.productStock.upsert).toHaveBeenCalledWith({
        where: { productId_warehouseId: { productId: 'prod-new', warehouseId: 'wh-0' } },
        create: { productId: 'prod-new', warehouseId: 'wh-0', quantityAvailable: 10 },
        update: { quantityAvailable: 10 },
      });
    });

    it('updates the existing product matched by barcode', async () => {
      prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' });
      prisma.product.findUnique.mockImplementation(async ({ where }: any) =>
        where.id === 'prod-1'
          ? { id: 'prod-1', sku: 'PROD-1', barcode: '310720160001', costPrice: 100000 }
          : null,
      );
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          rows: [
            {
              rowNumbers: [2],
              barcode: '310720160001',
              name: 'Produk A Baru',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 110000,
              memberPricing: { 'tier-user': { price: 160000 } },
              stocks: fullStocks(),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 });
      expect(prisma.product.create).not.toHaveBeenCalled();
      expect(prisma.product.update).toHaveBeenCalledTimes(1);
      expect(prisma.productStock.upsert).not.toHaveBeenCalled();
    });

    it('rejects an unknown category at confirm time (no auto-create)', async () => {
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          rows: [
            {
              rowNumbers: [3],
              name: 'Produk B',
              categoryName: 'Kategori Baru',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: fullStocks(),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, failed: 1 });
      expect(out.errors[0].error).toMatch(/Kategori.*tidak dikenal/);
      expect(prisma.category.create).not.toHaveBeenCalled();
      expect(prisma.product.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown grade at confirm time (no auto-create)', async () => {
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          rows: [
            {
              rowNumbers: [3],
              name: 'Produk B',
              categoryId: 'cat-1',
              grade: 'Grade Fiktif',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: fullStocks(),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, failed: 1 });
      expect(out.errors[0].error).toMatch(/Grade.*tidak dikenal/);
      expect(prisma.product.create).not.toHaveBeenCalled();
    });

    it('auto-creates an unknown color at confirm time', async () => {
      prisma.color.findFirst.mockResolvedValue(null);
      prisma.color.findUnique.mockResolvedValue(null);
      prisma.color.create.mockResolvedValue({ id: 'color-new', name: 'Biru Langit', code: 'COLOR-NEW' });
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          rows: [
            {
              rowNumbers: [3],
              name: 'Produk B',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              colorName: 'Biru Langit',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: fullStocks(),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 1, failed: 0 });
      expect(prisma.color.create).toHaveBeenCalledTimes(1);
    });

    it('scopes the stock-coverage guard to ACTIVE warehouses (inactive legacy duplicates cannot block)', async () => {
      // Regression for the prod 4901-row failure: the template/preview column
      // set comes from active warehouses only, so an inactive row with a
      // duplicate name must never make the guard demand a stock entry.
      const active = [
        { id: 'wh-0', name: 'Gudang Pusat', isActive: true },
        { id: 'wh-1', name: 'Gudang Cabang', isActive: true },
      ];
      prisma.warehouse.findMany.mockImplementation(async (args: any) =>
        args?.where?.isActive === true ? active : [...active, { id: 'wh-old', name: 'Gudang Cabang', isActive: false }],
      );

      const out = await service.confirmProductImport(
        {
          fileName: 'template-produk.xlsx',
          rows: [
            {
              rowNumbers: [2],
              barcode: '310720160009',
              name: 'Produk Guard',
              categoryId: 'cat-1',
              brandId: 'brand-1',
              unitId: 'unit-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: fullStocks(),
            },
          ],
        },
        'user-1',
      );

      expect(prisma.warehouse.findMany).toHaveBeenCalledWith({ where: { isActive: true } });
      expect(out).toMatchObject({ created: 1, failed: 0 });
    });

    it('still fails the row when a newly added ACTIVE warehouse has no stock entry', async () => {
      prisma.warehouse.findMany.mockResolvedValue([
        { id: 'wh-0', name: 'Gudang Pusat', isActive: true },
        { id: 'wh-1', name: 'Gudang Cabang', isActive: true },
        { id: 'wh-2', name: 'Gudang Baru', isActive: true },
      ]);

      const out = await service.confirmProductImport(
        {
          fileName: 'template-produk.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Produk Guard 2',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: fullStocks(), // covers wh-0/wh-1 only
            },
          ],
        },
        'user-1',
      );

      expect(out).toMatchObject({ created: 0, failed: 1 });
      expect(out.errors[0].error).toMatch(/Stok 'Stok Gudang Baru' wajib diisi angka >= 0/);
      expect(prisma.product.create).not.toHaveBeenCalled();
    });

    it('fails the row with no writes when a stock entry is missing', async () => {
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Produk C',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: [],
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, updated: 0, failed: 1 });
      expect(out.errors[0].error).toMatch(/wajib diisi angka >= 0/);
      expect(prisma.product.create).not.toHaveBeenCalled();
      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(prisma.productStock.upsert).not.toHaveBeenCalled();
    });

    it('fails the row with no writes when a stock quantity is negative', async () => {
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          rows: [
            {
              rowNumbers: [2],
              name: 'Produk D',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 30000,
              memberPricing: { 'tier-user': { price: 50000 } },
              stocks: fullStocks({ 'wh-1': -5 }),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, updated: 0, failed: 1 });
      expect(out.errors[0].error).toMatch(/wajib diisi angka >= 0/);
      expect(prisma.product.create).not.toHaveBeenCalled();
      expect(prisma.productStock.upsert).not.toHaveBeenCalled();
    });

    it('skips the existing product in skip mode (no update, no stock upsert)', async () => {
      prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' });
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          duplicateMode: 'skip',
          rows: [
            {
              rowNumbers: [2],
              barcode: '310720160001',
              name: 'Produk A',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 100000,
              memberPricing: { 'tier-user': { price: 150000 } },
              stocks: fullStocks({ 'wh-0': 10 }),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, updated: 0, skipped: 1, failed: 0 });
      expect(out.productIds).toEqual([]);
      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(prisma.product.create).not.toHaveBeenCalled();
      expect(prisma.productStock.upsert).not.toHaveBeenCalled();
    });

    it('overwrites the existing product in overwrite mode', async () => {
      prisma.product.findFirst.mockResolvedValue({ id: 'prod-1' });
      prisma.product.findUnique.mockImplementation(async ({ where }: any) =>
        where.id === 'prod-1'
          ? { id: 'prod-1', sku: 'PROD-1', barcode: '310720160001', costPrice: 100000 }
          : null,
      );
      const out = await service.confirmProductImport(
        {
          fileName: 'f.xlsx',
          duplicateMode: 'overwrite',
          rows: [
            {
              rowNumbers: [2],
              barcode: '310720160001',
              name: 'Produk A Baru',
              categoryId: 'cat-1',
              gradeId: 'grade-1',
              grade: 'Original',
              costPrice: 110000,
              memberPricing: { 'tier-user': { price: 160000 } },
              stocks: fullStocks(),
            },
          ],
        },
        'user-1',
      );
      expect(out).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 });
      expect(prisma.product.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('confirmProductImport DTO contract (ValidationPipe)', () => {
    // Same options as backend/src/main.ts global pipe
    const pipe = new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      whitelist: true,
      forbidNonWhitelisted: false,
    });

    it('passes preview rows through ValidationPipe and confirms them', async () => {
      const CAT_ID = '11111111-1111-4111-8111-111111111111';
      const GRADE_ID = '22222222-2222-4222-8222-222222222222';
      const BRAND_ID = '33333333-3333-4333-8333-333333333333';
      const UNIT_ID = '44444444-4444-4444-8444-444444444444';
      const SIZE_ID = '55555555-5555-4555-8555-555555555555';
      const WH0 = '66666666-6666-4666-8666-666666666666';
      const WH1 = '77777777-7777-4777-8777-777777777777';
      const SUP_ID = '88888888-8888-4888-8888-888888888888';
      const COLOR_NEW = '99999999-9999-4999-8999-999999999999';

      prisma.category.findMany.mockResolvedValue([{ id: CAT_ID, name: 'Spare Part', code: 'CAT-SP' }]);
      prisma.category.findUnique.mockResolvedValue({ id: CAT_ID, name: 'Spare Part' });
      prisma.productGrade.findMany.mockResolvedValue([{ id: GRADE_ID, name: 'Original', isActive: true }]);
      prisma.productGrade.findUnique.mockImplementation(async (args: any) =>
        args?.where?.id === GRADE_ID
          ? { id: GRADE_ID, name: 'Original', isActive: true }
          : null,
      );
      prisma.brand.findMany.mockResolvedValue([{ id: BRAND_ID, name: 'Merek X', code: 'BRAND-X' }]);
      prisma.brand.findUnique.mockResolvedValue({ id: BRAND_ID, name: 'Merek X' });
      prisma.unit.findMany.mockResolvedValue([{ id: UNIT_ID, name: 'Pcs' }]);
      prisma.size.findMany.mockResolvedValue([{ id: SIZE_ID, name: 'M' }]);
      prisma.color.findMany.mockResolvedValue([]);
      prisma.warehouse.findMany.mockResolvedValue([
        { id: WH0, name: 'Gudang Pusat' },
        { id: WH1, name: 'Gudang Cabang' },
      ]);
      prisma.supplier.findMany.mockResolvedValue([{ id: SUP_ID, name: 'Supplier Y' }]);
      prisma.color.findFirst.mockResolvedValue(null);
      prisma.color.findUnique.mockResolvedValue(null);
      prisma.color.create.mockResolvedValue({ id: COLOR_NEW, name: 'Biru Langit', code: 'COLOR-NEW' });

      const buf = await xlsx(HEADERS, [fullRow({ Warna: 'Biru Langit' })]);
      const preview = await service.previewProductImport(buf);
      expect(preview.validCount).toBe(1);
      const previewRow = preview.rows[0];
      expect(previewRow.colorName).toBe('Biru Langit');
      expect(previewRow.gradeId).toBe(GRADE_ID);
      expect(previewRow).not.toHaveProperty('sellingPrice');

      const dto = (await pipe.transform(
        { fileName: 'test.xlsx', rows: preview.rows, duplicateMode: 'overwrite' },
        { type: 'body', metatype: ConfirmProductImportDto },
      )) as ConfirmProductImportDto;

      expect(dto.rows[0]).toMatchObject({
        colorName: 'Biru Langit',
        gradeId: GRADE_ID,
      });
      expect((dto.rows[0] as any).action).toBeUndefined();
      expect((dto.rows[0] as any).errors).toBeUndefined();
      expect((dto.rows[0] as any).willCreateColor).toBeUndefined();
      expect(dto.rows[0]).not.toHaveProperty('sellingPrice');

      const result = await service.confirmProductImport(dto, 'user-1');
      expect(result).toMatchObject({ created: 1, failed: 0 });
      expect(prisma.color.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ name: 'Biru Langit' }),
      });
      const data = prisma.product.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ gradeId: GRADE_ID, colorId: COLOR_NEW });
    });
  });
});
