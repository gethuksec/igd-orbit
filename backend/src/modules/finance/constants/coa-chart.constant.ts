// Single source of truth for the COA_IGD_Group chart of accounts, legacy
// codes, CoA mapping defaults, and ORG-REAL finance role lists.
// Imported by prisma/seed.ts, ChartOfAccountsService, and mapping services.

export type CoaAccountType =
  | 'ASSET'
  | 'LIABILITY'
  | 'EQUITY'
  | 'REVENUE'
  | 'EXPENSE';

export type CoaAccountSubType =
  | 'Kas/Bank'
  | 'Piutang Usaha'
  | 'Piutang lain-lain'
  | 'Persediaan'
  | 'Asset Lancar lainnya'
  | 'Asset Tetap'
  | 'Akumulasi penyusutan'
  | 'Hutang'
  | 'Ekuitas'
  | 'Pendapatan'
  | 'Harga Pokok Penjualan'
  | 'Beban'
  | 'Pendapatan lain-lain'
  | 'Beban Lain-lain';

export interface CoaChartRow {
  code: string;
  name: string;
  accountType: CoaAccountType;
  accountSubType: CoaAccountSubType;
  parentCode?: string;
  isHeader: boolean;
  description?: string;
}

// COA_IGD_Group — 96 rows (17 headers + 79 leaves). Header codes are clean
// ('1100'); leaves keep hyphenated codes ('1101-001'). Duplicate resolutions:
// 2100-004 = Hutang PPN Keluaran / 2100-005 = Hutang Gaji / 2100-006 = Hutang PPh 23,
// 4100-003 = Penjualan Jasa Service / 4100-005 = Potongan penjualan.
export const COA_CHART: CoaChartRow[] = [
  { code: '1100', name: 'Kas/Bank', accountType: 'ASSET', accountSubType: 'Kas/Bank', isHeader: true },
  { code: '1101', name: 'Kas', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1100', isHeader: true },
  { code: '1101-001', name: 'Kas Sparepart kalisat', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1101', isHeader: false },
  { code: '1101-002', name: 'Kas Sparepart Jember', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1101', isHeader: false },
  { code: '1101-003', name: 'Kas Sparepart Isaid', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1101', isHeader: false },
  { code: '1101-004', name: 'Kas Service kalisat', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1101', isHeader: false },
  { code: '1101-005', name: 'Kas Service jember', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1101', isHeader: false },
  { code: '1101-006', name: 'Kas Service Isaid', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1101', isHeader: false },
  { code: '1102', name: 'Bank', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1100', isHeader: true },
  { code: '1102-001', name: 'IGD Bank SPP kalisat', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1102', isHeader: false },
  { code: '1102-002', name: 'IGD Bank SPP Jember', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1102', isHeader: false },
  { code: '1102-003', name: 'IGD Bank SPP Isaid', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1102', isHeader: false },
  { code: '1102-004', name: 'IGD Bank Service kalisat', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1102', isHeader: false },
  { code: '1102-005', name: 'IGD Bank Service Jember', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1102', isHeader: false },
  { code: '1102-006', name: 'IGD Bank Service Isaid', accountType: 'ASSET', accountSubType: 'Kas/Bank', parentCode: '1102', isHeader: false },
  { code: '1103', name: 'Piutang Usaha', accountType: 'ASSET', accountSubType: 'Piutang Usaha', isHeader: true },
  { code: '1103-001', name: 'Piutang Usaha', accountType: 'ASSET', accountSubType: 'Piutang Usaha', parentCode: '1103', isHeader: false },
  { code: '1103-002', name: 'Kasbon Staf', accountType: 'ASSET', accountSubType: 'Piutang lain-lain', parentCode: '1103', isHeader: false },
  { code: '1104', name: 'Persedian Barang Dagang', accountType: 'ASSET', accountSubType: 'Persediaan', isHeader: true },
  { code: '1104-001', name: 'Persedian Barang Dagang', accountType: 'ASSET', accountSubType: 'Persediaan', parentCode: '1104', isHeader: false },
  { code: '1105', name: 'Biaya Dibayar Dimuka', accountType: 'ASSET', accountSubType: 'Asset Lancar lainnya', isHeader: true },
  { code: '1105-001', name: 'Sewa dibayar dimuka', accountType: 'ASSET', accountSubType: 'Asset Lancar lainnya', parentCode: '1105', isHeader: false },
  { code: '1105-002', name: 'Perlengkapan Kantor', accountType: 'ASSET', accountSubType: 'Asset Lancar lainnya', parentCode: '1105', isHeader: false },
  { code: '1105-003', name: 'PPN masukan', accountType: 'ASSET', accountSubType: 'Asset Lancar lainnya', parentCode: '1105', isHeader: false },
  { code: '1200', name: 'Asset Tetap', accountType: 'ASSET', accountSubType: 'Asset Tetap', isHeader: true },
  { code: '1201-001', name: 'Gedung', accountType: 'ASSET', accountSubType: 'Asset Tetap', parentCode: '1200', isHeader: false },
  { code: '1201-002', name: 'Kendaraan', accountType: 'ASSET', accountSubType: 'Asset Tetap', parentCode: '1200', isHeader: false },
  { code: '1201-003', name: 'Invetaris', accountType: 'ASSET', accountSubType: 'Asset Tetap', parentCode: '1200', isHeader: false },
  { code: '1202', name: 'Akumulasi Penyusutan', accountType: 'ASSET', accountSubType: 'Akumulasi penyusutan', isHeader: true },
  { code: '1202-001', name: 'Akumulasi Penyusutan Gedung', accountType: 'ASSET', accountSubType: 'Akumulasi penyusutan', parentCode: '1202', isHeader: false },
  { code: '1202-002', name: 'Akumulasi Penyusutan Kendaraan', accountType: 'ASSET', accountSubType: 'Akumulasi penyusutan', parentCode: '1202', isHeader: false },
  { code: '1202-003', name: 'Akumulasi Penyusutan Inventaris', accountType: 'ASSET', accountSubType: 'Akumulasi penyusutan', parentCode: '1202', isHeader: false },
  { code: '2000', name: 'Hutang', accountType: 'LIABILITY', accountSubType: 'Hutang', isHeader: true },
  { code: '2100-001', name: 'Hutang Pembelian', accountType: 'LIABILITY', accountSubType: 'Hutang', parentCode: '2000', isHeader: false },
  { code: '2100-002', name: 'Deposit Pelanggan (SPP)', accountType: 'LIABILITY', accountSubType: 'Hutang', parentCode: '2000', isHeader: false },
  { code: '2100-003', name: 'Deposit Pelanggan (SRV)', accountType: 'LIABILITY', accountSubType: 'Hutang', parentCode: '2000', isHeader: false },
  { code: '2100-004', name: 'Hutang PPN Keluaran', accountType: 'LIABILITY', accountSubType: 'Hutang', parentCode: '2000', isHeader: false },
  { code: '2100-005', name: 'Hutang Gaji', accountType: 'LIABILITY', accountSubType: 'Hutang', parentCode: '2000', isHeader: false },
  { code: '2100-006', name: 'Hutang PPh 23', accountType: 'LIABILITY', accountSubType: 'Hutang', parentCode: '2000', isHeader: false },
  { code: '3000', name: 'Modal', accountType: 'EQUITY', accountSubType: 'Ekuitas', isHeader: true },
  { code: '3100-001', name: 'Modal Disetor', accountType: 'EQUITY', accountSubType: 'Ekuitas', parentCode: '3000', isHeader: false },
  { code: '3100-002', name: 'Prive', accountType: 'EQUITY', accountSubType: 'Ekuitas', parentCode: '3000', isHeader: false },
  { code: '3200-001', name: 'Laba ditahan', accountType: 'EQUITY', accountSubType: 'Ekuitas', parentCode: '3000', isHeader: false },
  { code: '3200-002', name: 'Laba tahun berjalan', accountType: 'EQUITY', accountSubType: 'Ekuitas', parentCode: '3000', isHeader: false },
  { code: '3200-003', name: 'Historical Balancing', accountType: 'EQUITY', accountSubType: 'Ekuitas', parentCode: '3000', isHeader: false },
  { code: '4000', name: 'Pendapatan', accountType: 'REVENUE', accountSubType: 'Pendapatan', isHeader: true },
  { code: '4100-001', name: 'Penjualan Barang Dagang (SPP ACC)', accountType: 'REVENUE', accountSubType: 'Pendapatan', parentCode: '4000', isHeader: false },
  { code: '4100-002', name: 'Retur Penjualan (SPP ACC)', accountType: 'REVENUE', accountSubType: 'Pendapatan', parentCode: '4000', isHeader: false },
  { code: '4100-003', name: 'Penjualan Jasa Service', accountType: 'REVENUE', accountSubType: 'Pendapatan', parentCode: '4000', isHeader: false },
  { code: '4100-004', name: 'Retur penjualan Jasa Service', accountType: 'REVENUE', accountSubType: 'Pendapatan', parentCode: '4000', isHeader: false },
  { code: '4100-005', name: 'Potongan penjualan', accountType: 'REVENUE', accountSubType: 'Pendapatan', parentCode: '4000', isHeader: false },
  { code: '5000', name: 'Harga Pokok Penjualan', accountType: 'EXPENSE', accountSubType: 'Harga Pokok Penjualan', isHeader: true },
  { code: '5100-001', name: 'Harga Pokok Penjualan', accountType: 'EXPENSE', accountSubType: 'Harga Pokok Penjualan', parentCode: '5000', isHeader: false },
  { code: '5100-002', name: 'Retur pembelian', accountType: 'EXPENSE', accountSubType: 'Harga Pokok Penjualan', parentCode: '5000', isHeader: false },
  { code: '5100-003', name: 'Potongan Pembelian', accountType: 'EXPENSE', accountSubType: 'Harga Pokok Penjualan', parentCode: '5000', isHeader: false },
  { code: '6000', name: 'Biaya/Expense/Beban', accountType: 'EXPENSE', accountSubType: 'Beban', isHeader: true },
  { code: '6100', name: 'Beban Operasional', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6000', isHeader: true },
  { code: '6100-001', name: 'Gaji Pegawai', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'mencatat biaya gaji' },
  { code: '6100-002', name: 'Beban Office Supplies', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'ATK, suguhan untuk customer, perlengapan toko, Air minum' },
  { code: '6100-003', name: 'Beban Administrasi Umum', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Materai dan biaya administrasi lainnya' },
  { code: '6100-004', name: 'Biaya Iklan dan Promosi', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Iklan store, portal job' },
  { code: '6100-005', name: 'Beban Transportasi/Gasoline', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pembelian bensin, transpotasi karyawan' },
  { code: '6100-006', name: 'Beban Expedisi', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pembayaran ongkir pengiriman barang toko' },
  { code: '6100-007', name: 'Beban Listrik', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pembayaran listrik' },
  { code: '6100-008', name: 'Beban PDAM', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pembayaran pdam' },
  { code: '6100-009', name: 'Beban Internet', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pembayaran indihome' },
  { code: '6100-010', name: 'Beban Pulsa Handphone', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pembelian pulsa hp toko' },
  { code: '6100-011', name: 'Sedekan & Infaq', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'sedekah pusat dan infaq toko' },
  { code: '6100-012', name: 'Beban Insentif', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Bonus bulanan store' },
  { code: '6100-013', name: 'Beban Perbaikan dan perawatan Asset', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'segala pengeluaran yang berhubungan dengan perawatan dan pemeliharaan asset toko' },
  { code: '6100-014', name: 'Beban Entertaiment', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'konsumsi sales dari supplier, olahraga team' },
  { code: '6100-015', name: 'Beban Parkir', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'langganan parkir dan parkir karyawan' },
  { code: '6100-016', name: 'PPH 29', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false },
  { code: '6100-017', name: 'PPH 25', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false },
  { code: '6100-018', name: 'PPH 21', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false },
  { code: '6100-019', name: 'PPH 23', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false },
  { code: '6100-020', name: 'Beban Material', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Untuk mencatat pembelian kebutuhan penunjang penjualan (barang dagang)' },
  { code: '6100-021', name: 'Beban Retribusi', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Biaya iuran sampah, RT/RW dll' },
  { code: '6100-022', name: 'Beban Marketing', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'kalender, parcel lebaran customer,' },
  { code: '6100-023', name: 'Beban MDR', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'beban potongan MDR' },
  { code: '6100-024', name: 'Beban meeting', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'biaya kebutuhan meeting, raker' },
  { code: '6100-025', name: 'beban Sedekah Ramadhan', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Takjil dan air minum sedekah ramadhan' },
  { code: '6100-026', name: 'Beban pelatihan dan pengembangan', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'workshop GMC' },
  { code: '6100-027', name: 'Beban THR', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'THR Ramadhan' },
  { code: '6100-028', name: 'Beban Pajak', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'pajak Reklame' },
  { code: '6100-029', name: 'Beban Sewa', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'Sewa Sepeda motor dan sewa toko' },
  { code: '6100-030', name: 'Beban langganan dan software', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6100', isHeader: false, description: 'netflix, langganan tools' },
  { code: '6200', name: 'Biaya Non Operasional', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6000', isHeader: true },
  { code: '6200-001', name: 'Beban penyusutan Gedung', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6200', isHeader: false, description: 'beban amortisasi asset tetap' },
  { code: '6200-002', name: 'Beban penyusutan Kendaraan', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6200', isHeader: false, description: 'beban amortisasi asset tetap' },
  { code: '6200-003', name: 'Beban Penyusutan Inventaris', accountType: 'EXPENSE', accountSubType: 'Beban', parentCode: '6200', isHeader: false, description: 'beban amortisasi asset tetap' },
  { code: '8000', name: 'Pendapatan Lain-lain', accountType: 'REVENUE', accountSubType: 'Pendapatan lain-lain', isHeader: true },
  { code: '8100-001', name: 'Bunga bank', accountType: 'REVENUE', accountSubType: 'Pendapatan lain-lain', parentCode: '8000', isHeader: false, description: 'bunga bank' },
  { code: '8100-002', name: 'Pendapatan Pengiriman / Ongkir', accountType: 'REVENUE', accountSubType: 'Pendapatan lain-lain', parentCode: '8000', isHeader: false, description: 'pendapatan ongkos kirim penjualan' },
  { code: '9000', name: 'Beban Lain-lain', accountType: 'EXPENSE', accountSubType: 'Beban Lain-lain', isHeader: true },
  { code: '9100-001', name: 'Jasa Bank', accountType: 'EXPENSE', accountSubType: 'Beban Lain-lain', parentCode: '9000', isHeader: false, description: 'Biaya admin dan pajak bank' },
];

// Legacy chart (pre-2026-12-07 seedChartOfAccounts). Retired — never deleted,
// so posted journals keep their history; rows are flipped isActive=false.
export const LEGACY_COA_CODES: string[] = [
  '10000', '10100', '10101', '10102', '10200', '10201', '10202', '10300',
  '10400', '12000', '12100', '12200', '20000', '20100', '20200', '21000',
  '30000', '31000', '40000', '40100', '40200', '41000', '50000', '51000',
  '51100', '51200', '51300', '51400', '51500', '52000',
];

export const BRANCH_MAPPING_KEYS = [
  'CASH_SPP',
  'CASH_SRV',
  'BANK_SPP',
  'BANK_SRV',
  'PETTY_CASH',
] as const;

export type BranchMappingKey = (typeof BRANCH_MAPPING_KEYS)[number];

export const GLOBAL_COA_MAPPING_KEYS = [
  'SALES_REVENUE_SPP',
  'SALES_RETURN_SPP',
  'SALES_DISCOUNT',
  'PPN_OUT',
  'SALES_SHIPPING',
  'COGS',
  'SERVICE_REVENUE',
  'SERVICE_PARTS_REVENUE',
  'SERVICE_RETURN',
  'AR',
  'AR_WRITEOFF',
  'DEPOSIT_SPP',
  'DEPOSIT_SRV',
  'AP',
  'PPN_IN',
  'PURCHASE_RETURN',
  'PURCHASE_DISCOUNT',
  'INVENTORY',
  'STOCK_IN_DEFAULT',
  'STOCK_OUT_DEFAULT',
  'STOCK_OPNAME_VARIANCE',
  'SALARY_EXPENSE',
  'SALARY_PAYABLE',
] as const;

export type GlobalCoaMappingKey = (typeof GLOBAL_COA_MAPPING_KEYS)[number];

export const COA_MAPPING_KEYS = [
  ...GLOBAL_COA_MAPPING_KEYS,
  ...BRANCH_MAPPING_KEYS,
] as const;

export type CoaMappingKey = (typeof COA_MAPPING_KEYS)[number];

export type CoaMappingModule =
  | 'SALES_POS'
  | 'SERVICE'
  | 'AR_DEPOSIT'
  | 'PURCHASING_AP'
  | 'INVENTORY'
  | 'HR_PAYROLL'
  | 'BRANCH_ACCOUNTS';

export interface CoaMappingDefault {
  mappingKey: CoaMappingKey;
  module: CoaMappingModule;
  label: string;
  description?: string;
  coaCode: string;
  allowedAccountTypes: CoaAccountType[];
}

// 23 global defaults (scopeKey='GLOBAL', branchId=null).
export const DEFAULT_GLOBAL_COA_MAPPINGS: CoaMappingDefault[] = [
  { mappingKey: 'SALES_REVENUE_SPP', module: 'SALES_POS', label: 'Penjualan Barang Dagang (SPP)', coaCode: '4100-001', allowedAccountTypes: ['REVENUE'] },
  { mappingKey: 'SALES_RETURN_SPP', module: 'SALES_POS', label: 'Retur Penjualan (SPP)', coaCode: '4100-002', allowedAccountTypes: ['REVENUE'] },
  { mappingKey: 'SALES_DISCOUNT', module: 'SALES_POS', label: 'Potongan Penjualan', coaCode: '4100-005', allowedAccountTypes: ['REVENUE'] },
  { mappingKey: 'PPN_OUT', module: 'SALES_POS', label: 'PPN Keluaran', coaCode: '2100-004', allowedAccountTypes: ['LIABILITY'] },
  { mappingKey: 'SALES_SHIPPING', module: 'SALES_POS', label: 'Pendapatan Pengiriman / Ongkir', coaCode: '8100-002', allowedAccountTypes: ['REVENUE', 'LIABILITY'] },
  { mappingKey: 'COGS', module: 'SALES_POS', label: 'Harga Pokok Penjualan', coaCode: '5100-001', allowedAccountTypes: ['EXPENSE'] },

  { mappingKey: 'SERVICE_REVENUE', module: 'SERVICE', label: 'Pendapatan Jasa Service', coaCode: '4100-003', allowedAccountTypes: ['REVENUE'] },
  { mappingKey: 'SERVICE_PARTS_REVENUE', module: 'SERVICE', label: 'Pendapatan Sparepart Service', coaCode: '4100-003', allowedAccountTypes: ['REVENUE'] },
  { mappingKey: 'SERVICE_RETURN', module: 'SERVICE', label: 'Retur Penjualan Jasa Service', coaCode: '4100-004', allowedAccountTypes: ['REVENUE'] },

  { mappingKey: 'AR', module: 'AR_DEPOSIT', label: 'Piutang Usaha', coaCode: '1103-001', allowedAccountTypes: ['ASSET'] },
  { mappingKey: 'AR_WRITEOFF', module: 'AR_DEPOSIT', label: 'Beban Piutang Tak Tertagih', coaCode: '6100-003', allowedAccountTypes: ['EXPENSE'] },
  { mappingKey: 'DEPOSIT_SPP', module: 'AR_DEPOSIT', label: 'Deposit Pelanggan (SPP)', coaCode: '2100-002', allowedAccountTypes: ['LIABILITY'] },
  { mappingKey: 'DEPOSIT_SRV', module: 'AR_DEPOSIT', label: 'Deposit Pelanggan (SRV)', coaCode: '2100-003', allowedAccountTypes: ['LIABILITY'] },

  { mappingKey: 'AP', module: 'PURCHASING_AP', label: 'Hutang Pembelian', coaCode: '2100-001', allowedAccountTypes: ['LIABILITY'] },
  { mappingKey: 'PPN_IN', module: 'PURCHASING_AP', label: 'PPN Masukan', coaCode: '1105-003', allowedAccountTypes: ['ASSET'] },
  { mappingKey: 'PURCHASE_RETURN', module: 'PURCHASING_AP', label: 'Retur Pembelian', coaCode: '5100-002', allowedAccountTypes: ['EXPENSE', 'ASSET'] },
  { mappingKey: 'PURCHASE_DISCOUNT', module: 'PURCHASING_AP', label: 'Potongan Pembelian', coaCode: '5100-003', allowedAccountTypes: ['EXPENSE', 'REVENUE'] },

  { mappingKey: 'INVENTORY', module: 'INVENTORY', label: 'Persediaan Barang Dagang', coaCode: '1104-001', allowedAccountTypes: ['ASSET'] },
  { mappingKey: 'STOCK_IN_DEFAULT', module: 'INVENTORY', label: 'Stok Masuk Default', coaCode: '3200-003', allowedAccountTypes: ['EQUITY', 'EXPENSE', 'LIABILITY'] },
  { mappingKey: 'STOCK_OUT_DEFAULT', module: 'INVENTORY', label: 'Stok Keluar Default', coaCode: '5100-001', allowedAccountTypes: ['EXPENSE', 'EQUITY'] },
  { mappingKey: 'STOCK_OPNAME_VARIANCE', module: 'INVENTORY', label: 'Selisih Stock Opname', coaCode: '5100-001', allowedAccountTypes: ['EXPENSE', 'EQUITY'] },

  { mappingKey: 'SALARY_EXPENSE', module: 'HR_PAYROLL', label: 'Beban Gaji Pegawai', coaCode: '6100-001', allowedAccountTypes: ['EXPENSE'] },
  { mappingKey: 'SALARY_PAYABLE', module: 'HR_PAYROLL', label: 'Hutang Gaji', coaCode: '2100-005', allowedAccountTypes: ['LIABILITY'] },
];

// 5 branch defaults per branch code.
export const DEFAULT_BRANCH_COA_MAPPINGS: Record<string, CoaMappingDefault[]> = {
  'BR-001': [
    { mappingKey: 'CASH_SPP', module: 'BRANCH_ACCOUNTS', label: 'Kas SPP', coaCode: '1101-002', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'CASH_SRV', module: 'BRANCH_ACCOUNTS', label: 'Kas Service', coaCode: '1101-005', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'BANK_SPP', module: 'BRANCH_ACCOUNTS', label: 'Bank SPP', coaCode: '1102-002', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'BANK_SRV', module: 'BRANCH_ACCOUNTS', label: 'Bank Service', coaCode: '1102-005', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'PETTY_CASH', module: 'BRANCH_ACCOUNTS', label: 'Petty Cash', coaCode: '1101-002', allowedAccountTypes: ['ASSET'] },
  ],
  'BR-002': [
    { mappingKey: 'CASH_SPP', module: 'BRANCH_ACCOUNTS', label: 'Kas SPP', coaCode: '1101-001', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'CASH_SRV', module: 'BRANCH_ACCOUNTS', label: 'Kas Service', coaCode: '1101-004', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'BANK_SPP', module: 'BRANCH_ACCOUNTS', label: 'Bank SPP', coaCode: '1102-001', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'BANK_SRV', module: 'BRANCH_ACCOUNTS', label: 'Bank Service', coaCode: '1102-004', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'PETTY_CASH', module: 'BRANCH_ACCOUNTS', label: 'Petty Cash', coaCode: '1101-001', allowedAccountTypes: ['ASSET'] },
  ],
  'BR-003': [
    { mappingKey: 'CASH_SPP', module: 'BRANCH_ACCOUNTS', label: 'Kas SPP', coaCode: '1101-003', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'CASH_SRV', module: 'BRANCH_ACCOUNTS', label: 'Kas Service', coaCode: '1101-006', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'BANK_SPP', module: 'BRANCH_ACCOUNTS', label: 'Bank SPP', coaCode: '1102-003', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'BANK_SRV', module: 'BRANCH_ACCOUNTS', label: 'Bank Service', coaCode: '1102-006', allowedAccountTypes: ['ASSET'] },
    { mappingKey: 'PETTY_CASH', module: 'BRANCH_ACCOUNTS', label: 'Petty Cash', coaCode: '1101-003', allowedAccountTypes: ['ASSET'] },
  ],
};

// ORG-REAL finance role constants.
export const FINANCE_ROLES = {
  VIEW: ['SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO'],
  MANAGE: ['SUPERADMIN', 'OWNER', 'SPV-FO'],
} as const;
