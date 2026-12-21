import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreateCoaAccountDto } from '../dto/create-coa-account.dto';

interface COAItem {
  code: string;
  name: string;
  accountType: string;
  parentCode?: string;
  isHeader: boolean;
  description?: string;
}

@Injectable()
export class ChartOfAccountsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Seed Chart of Accounts with complete structure
   */
  async seedChartOfAccounts() {
    // COA_IGD_Group (2026-12-07) — replaces the legacy chart. Header codes
    // stored clean ('1100'); leaves hyphenated ('1101-001'). Duplicates
    // resolved: 2100-005 = Hutang Gaji, 4100-005 = Potongan penjualan.
    const coaStructure: COAItem[] = [
      { code: '1100', name: 'Kas/Bank', accountType: 'ASSET', isHeader: true },
      { code: '1101', name: 'Kas', accountType: 'ASSET', parentCode: '1100', isHeader: true },
      { code: '1101-001', name: 'Kas Sparepart kalisat', accountType: 'ASSET', parentCode: '1101', isHeader: false },
      { code: '1101-002', name: 'Kas Sparepart Jember', accountType: 'ASSET', parentCode: '1101', isHeader: false },
      { code: '1101-003', name: 'Kas Sparepart Isaid', accountType: 'ASSET', parentCode: '1101', isHeader: false },
      { code: '1101-004', name: 'Kas Service kalisat', accountType: 'ASSET', parentCode: '1101', isHeader: false },
      { code: '1101-005', name: 'Kas Service jember', accountType: 'ASSET', parentCode: '1101', isHeader: false },
      { code: '1101-006', name: 'Kas Service Isaid', accountType: 'ASSET', parentCode: '1101', isHeader: false },
      { code: '1102', name: 'Bank', accountType: 'ASSET', parentCode: '1100', isHeader: true },
      { code: '1102-001', name: 'IGD Bank SPP kalisat', accountType: 'ASSET', parentCode: '1102', isHeader: false },
      { code: '1102-002', name: 'IGD Bank SPP Jember', accountType: 'ASSET', parentCode: '1102', isHeader: false },
      { code: '1102-003', name: 'IGD Bank SPP Isaid', accountType: 'ASSET', parentCode: '1102', isHeader: false },
      { code: '1102-004', name: 'IGD Bank Service kalisat', accountType: 'ASSET', parentCode: '1102', isHeader: false },
      { code: '1102-005', name: 'IGD Bank Service Jember', accountType: 'ASSET', parentCode: '1102', isHeader: false },
      { code: '1102-006', name: 'IGD Bank Service Isaid', accountType: 'ASSET', parentCode: '1102', isHeader: false },
      { code: '1103', name: 'Piutang Usaha', accountType: 'ASSET', isHeader: true },
      { code: '1103-001', name: 'Piutang Usaha', accountType: 'ASSET', parentCode: '1103', isHeader: false },
      { code: '1103-002', name: 'Kasbon Staf', accountType: 'ASSET', parentCode: '1103', isHeader: false },
      { code: '1104', name: 'Persedian Barang Dagang', accountType: 'ASSET', isHeader: true },
      { code: '1104-001', name: 'Persedian Barang Dagang', accountType: 'ASSET', parentCode: '1104', isHeader: false },
      { code: '1105', name: 'Biaya Dibayar Dimuka', accountType: 'ASSET', isHeader: true },
      { code: '1105-001', name: 'Sewa dibayar dimuka', accountType: 'ASSET', parentCode: '1105', isHeader: false },
      { code: '1105-002', name: 'Perlengkapan Kantor', accountType: 'ASSET', parentCode: '1105', isHeader: false },
      { code: '1105-003', name: 'PPN masukan', accountType: 'ASSET', parentCode: '1105', isHeader: false },
      { code: '1200', name: 'Asset Tetap', accountType: 'ASSET', isHeader: true },
      { code: '1201-001', name: 'Gedung', accountType: 'ASSET', parentCode: '1200', isHeader: false },
      { code: '1201-002', name: 'Kendaraan', accountType: 'ASSET', parentCode: '1200', isHeader: false },
      { code: '1201-003', name: 'Invetaris', accountType: 'ASSET', parentCode: '1200', isHeader: false },
      { code: '1202', name: 'Akumulasi Penyusutan', accountType: 'ASSET', isHeader: true },
      { code: '1202-001', name: 'Akumulasi Penyusutan Gedung', accountType: 'ASSET', parentCode: '1202', isHeader: false },
      { code: '1202-002', name: 'Akumulasi Penyusutan Kendaraan', accountType: 'ASSET', parentCode: '1202', isHeader: false },
      { code: '1202-003', name: 'Akumulasi Penyusutan Inventaris', accountType: 'ASSET', parentCode: '1202', isHeader: false },
      { code: '2000', name: 'Hutang', accountType: 'LIABILITY', isHeader: true },
      { code: '2100-001', name: 'Hutang Pembelian', accountType: 'LIABILITY', parentCode: '2000', isHeader: false },
      { code: '2100-002', name: 'Deposit Pelanggan (SPP)', accountType: 'LIABILITY', parentCode: '2000', isHeader: false },
      { code: '2100-003', name: 'Deposit Pelanggan (SRV)', accountType: 'LIABILITY', parentCode: '2000', isHeader: false },
      { code: '2100-004', name: 'Hutang PPN Keluaran', accountType: 'LIABILITY', parentCode: '2000', isHeader: false },
      { code: '2100-005', name: 'Hutang Gaji', accountType: 'LIABILITY', parentCode: '2000', isHeader: false },
      { code: '2100-006', name: 'Hutang PPh 23', accountType: 'LIABILITY', parentCode: '2000', isHeader: false },
      { code: '3000', name: 'Modal', accountType: 'EQUITY', isHeader: true },
      { code: '3100-001', name: 'Modal Disetor', accountType: 'EQUITY', parentCode: '3000', isHeader: false },
      { code: '3100-002', name: 'Prive', accountType: 'EQUITY', parentCode: '3000', isHeader: false },
      { code: '3200-001', name: 'Laba ditahan', accountType: 'EQUITY', parentCode: '3000', isHeader: false },
      { code: '3200-002', name: 'Laba tahun berjalan', accountType: 'EQUITY', parentCode: '3000', isHeader: false },
      { code: '3200-003', name: 'Historical Balancing', accountType: 'EQUITY', parentCode: '3000', isHeader: false },
      { code: '4000', name: 'Pendapatan', accountType: 'REVENUE', isHeader: true },
      { code: '4100-001', name: 'Penjualan Barang Dagang (SPP ACC)', accountType: 'REVENUE', parentCode: '4000', isHeader: false },
      { code: '4100-002', name: 'Retur Penjualan (SPP ACC)', accountType: 'REVENUE', parentCode: '4000', isHeader: false },
      { code: '4100-003', name: 'Penjualan Jasa Service', accountType: 'REVENUE', parentCode: '4000', isHeader: false },
      { code: '4100-004', name: 'Retur penjualan Jasa Service', accountType: 'REVENUE', parentCode: '4000', isHeader: false },
      { code: '4100-005', name: 'Potongan penjualan', accountType: 'REVENUE', parentCode: '4000', isHeader: false },
      { code: '5000', name: 'Harga Pokok Penjualan', accountType: 'EXPENSE', isHeader: true },
      { code: '5100-001', name: 'Harga Pokok Penjualan', accountType: 'EXPENSE', parentCode: '5000', isHeader: false },
      { code: '5100-002', name: 'Retur pembelian', accountType: 'EXPENSE', parentCode: '5000', isHeader: false },
      { code: '5100-003', name: 'Potongan Pembelian', accountType: 'EXPENSE', parentCode: '5000', isHeader: false },
      { code: '6000', name: 'Biaya/Expense/Beban', accountType: 'EXPENSE', isHeader: true },
      { code: '6100', name: 'Beban Operasional', accountType: 'EXPENSE', parentCode: '6000', isHeader: true },
      { code: '6100-001', name: 'Gaji Pegawai', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'mencatat biaya gaji' },
      { code: '6100-002', name: 'Beban Office Supplies', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'ATK, suguhan untuk customer, perlengapan toko, Air minum' },
      { code: '6100-003', name: 'Beban Administrasi Umum', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Materai dan biaya administrasi lainnya' },
      { code: '6100-004', name: 'Biaya Iklan dan Promosi', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Iklan store, portal job' },
      { code: '6100-005', name: 'Beban Transportasi/Gasoline', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pembelian bensin, transpotasi karyawan' },
      { code: '6100-006', name: 'Beban Expedisi', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pembayaran ongkir pengiriman barang toko' },
      { code: '6100-007', name: 'Beban Listrik', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pembayaran listrik' },
      { code: '6100-008', name: 'Beban PDAM', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pembayaran pdam' },
      { code: '6100-009', name: 'Beban Internet', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pembayaran indihome' },
      { code: '6100-010', name: 'Beban Pulsa Handphone', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pembelian pulsa hp toko' },
      { code: '6100-011', name: 'Sedekan & Infaq', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'sedekah pusat dan infaq toko' },
      { code: '6100-012', name: 'Beban Insentif', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Bonus bulanan store' },
      { code: '6100-013', name: 'Beban Perbaikan dan perawatan Asset', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'segala pengeluaran yang berhubungan dengan perawatan dan pemeliharaan asset toko' },
      { code: '6100-014', name: 'Beban Entertaiment', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'konsumsi sales dari supplier, olahraga team' },
      { code: '6100-015', name: 'Beban Parkir', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'langganan parkir dan parkir karyawan' },
      { code: '6100-016', name: 'PPH 29', accountType: 'EXPENSE', parentCode: '6100', isHeader: false },
      { code: '6100-017', name: 'PPH 25', accountType: 'EXPENSE', parentCode: '6100', isHeader: false },
      { code: '6100-018', name: 'PPH 21', accountType: 'EXPENSE', parentCode: '6100', isHeader: false },
      { code: '6100-019', name: 'PPH 23', accountType: 'EXPENSE', parentCode: '6100', isHeader: false },
      { code: '6100-020', name: 'Beban Material', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Untuk mencatat pembelian kebutuhan penunjang penjualan (barang dagang)' },
      { code: '6100-021', name: 'Beban Retribusi', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Biaya iuran sampah, RT/RW dll' },
      { code: '6100-022', name: 'Beban Marketing', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'kalender, parcel lebaran customer,' },
      { code: '6100-023', name: 'Beban MDR', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'beban potongan MDR' },
      { code: '6100-024', name: 'Beban meeting', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'biaya kebutuhan meeting, raker' },
      { code: '6100-025', name: 'beban Sedekah Ramadhan', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Takjil dan air minum sedekah ramadhan' },
      { code: '6100-026', name: 'Beban pelatihan dan pengembangan', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'workshop GMC' },
      { code: '6100-027', name: 'Beban THR', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'THR Ramadhan' },
      { code: '6100-028', name: 'Beban Pajak', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'pajak Reklame' },
      { code: '6100-029', name: 'Beban Sewa', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'Sewa Sepeda motor dan sewa toko' },
      { code: '6100-030', name: 'Beban langganan dan software', accountType: 'EXPENSE', parentCode: '6100', isHeader: false, description: 'netflix, langganan tools' },
      { code: '6200', name: 'Biaya Non Operasional', accountType: 'EXPENSE', parentCode: '6000', isHeader: true },
      { code: '6200-001', name: 'Beban penyusutan Gedung', accountType: 'EXPENSE', parentCode: '6200', isHeader: false, description: 'beban amortisasi asset tetap' },
      { code: '6200-002', name: 'Beban penyusutan Kendaraan', accountType: 'EXPENSE', parentCode: '6200', isHeader: false, description: 'beban amortisasi asset tetap' },
      { code: '6200-003', name: 'Beban Penyusutan Inventaris', accountType: 'EXPENSE', parentCode: '6200', isHeader: false, description: 'beban amortisasi asset tetap' },
      { code: '8000', name: 'Pendapatan Lain-lain', accountType: 'REVENUE', isHeader: true },
      { code: '8100-001', name: 'Bunga bank', accountType: 'REVENUE', parentCode: '8000', isHeader: false, description: 'bunga bank' },
      { code: '9000', name: 'Beban Lain-lain', accountType: 'EXPENSE', isHeader: true },
      { code: '9100-001', name: 'Jasa Bank', accountType: 'EXPENSE', parentCode: '9000', isHeader: false, description: 'Biaya admin dan pajak bank' },
    ];

    // Legacy chart retired by COA_IGD_Group — rows stay for journal history.
    const legacyCodes = [
      '10000', '10100', '10101', '10102', '10200', '10201', '10202', '10300',
      '10400', '12000', '12100', '12200', '20000', '20100', '20200', '21000',
      '30000', '31000', '40000', '40100', '40200', '41000', '50000', '51000',
      '51100', '51200', '51300', '51400', '51500', '52000',
    ];

    const results = [];
    const savedByCode = new Map<string, string>();

    for (const item of coaStructure) {
      const existing = await this.prisma.chartOfAccount.findUnique({
        where: { code: item.code },
      });

      if (!existing) {
        const created = await this.prisma.chartOfAccount.create({
          data: {
            code: item.code,
            name: item.name,
            accountType: item.accountType,
            parentId: null,
            isHeader: item.isHeader,
            isActive: true,
            description: item.description,
          },
        });
        savedByCode.set(item.code, created.id);
        results.push({ action: 'created', code: item.code, name: item.name });
      } else {
        await this.prisma.chartOfAccount.update({
          where: { code: item.code },
          data: {
            name: item.name,
            accountType: item.accountType,
            isHeader: item.isHeader,
            isActive: true,
            parentId: null,
            description: item.description ?? null,
          },
        });
        savedByCode.set(item.code, existing.id);
        results.push({ action: 'updated', code: item.code, name: item.name });
      }
    }

    // Second pass: wire parents by code (chart is ordered parents-first).
    for (const item of coaStructure) {
      if (!item.parentCode) continue;
      const parentId = savedByCode.get(item.parentCode);
      if (!parentId) continue;
      await this.prisma.chartOfAccount.update({
        where: { code: item.code },
        data: { parentId },
      });
    }

    // Retire legacy chart rows (never delete — posted journals reference them).
    const retired = await this.prisma.chartOfAccount.updateMany({
      where: { code: { in: legacyCodes }, isActive: true },
      data: { isActive: false },
    });
    results.push({ action: 'retired-legacy', count: retired.count });

    return results;
  }

  /**
   * Create a new transaction account under a header parent.
   */
  async createAccount(dto: CreateCoaAccountDto) {
    const parent = await this.prisma.chartOfAccount.findUnique({
      where: { id: dto.parent_id },
    });
    if (!parent) {
      throw new BadRequestException('Parent account not found');
    }
    if (!parent.isHeader) {
      throw new BadRequestException('Parent account must be a header account');
    }

    const code = dto.code.trim();
    const name = dto.name.trim();
    const description = dto.description?.trim();

    const existing = await this.prisma.chartOfAccount.findUnique({
      where: { code },
    });
    if (existing) {
      throw new ConflictException(`Account with code ${code} already exists`);
    }

    return this.prisma.chartOfAccount.create({
      data: {
        code,
        name,
        accountType: parent.accountType,
        parentId: parent.id,
        isHeader: false,
        isActive: true,
        description,
      },
    });
  }

  /**
   * Compute the next child account code under a header parent.
   */
  async getNextCode(parentId: string) {
    const parent = await this.prisma.chartOfAccount.findUnique({
      where: { id: parentId },
    });
    if (!parent) {
      throw new BadRequestException('Parent account not found');
    }
    if (!parent.isHeader) {
      throw new BadRequestException('Parent account must be a header account');
    }

    const children = await this.prisma.chartOfAccount.findMany({
      where: { parentId: parent.id },
    });
    const prefix = `${parent.code}-`;
    let max = 0;
    for (const child of children) {
      if (!child.code.startsWith(prefix)) continue;
      const rest = child.code.slice(prefix.length);
      if (!/^\d+$/.test(rest)) continue;
      const numeric = Number(rest);
      if (numeric > max) max = numeric;
    }
    const suffix = String(max + 1).padStart(3, '0');
    return { prefix, suffix, fullCode: prefix + suffix };
  }

  /**
   * Get all active accounts
   */
  async findAll() {
    return this.prisma.chartOfAccount.findMany({
      where: { isActive: true },
      include: {
        parent: true,
        children: {
          where: { isActive: true },
        },
      },
      orderBy: { code: 'asc' },
    });
  }

  /**
   * Get account by ID
   */
  async findById(id: string) {
    return this.prisma.chartOfAccount.findUnique({
      where: { id },
      include: {
        parent: true,
        children: {
          where: { isActive: true },
        },
      },
    });
  }

  /**
   * Get account by code
   */
  async findByCode(code: string) {
    return this.prisma.chartOfAccount.findUnique({
      where: { code },
    });
  }

  /**
   * Get accounts by type
   */
  async findByType(accountType: string) {
    return this.prisma.chartOfAccount.findMany({
      where: {
        accountType,
        isActive: true,
        isHeader: false, // Only return transaction accounts
      },
      orderBy: { code: 'asc' },
    });
  }
}

