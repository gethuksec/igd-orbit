// ─── Permission display labels ─────────────────────────────────
// Human-readable names for every key in the canonical FE permission catalog
// plus legacy keys kept for display in UserDetail / legacy notices.

import { PERMISSION_CATALOG } from '@/config/permission-catalog';
import { collectLeafKeys } from './permission-visibility';

export const PERMISSION_LABELS: Record<string, string> = {
  // Legacy menu visibility keys (kept for display of old DB configs)
  'menu.dashboard': 'Menu Dashboard',
  'menu.pos': 'Menu POS',
  'menu.service': 'Menu Service',
  'menu.sales': 'Menu Sales',
  'menu.master-data': 'Menu Master Data',
  'menu.inventory': 'Menu Inventory',
  'menu.finance': 'Menu Accounting',
  'menu.purchasing': 'Menu Purchasing',
  'menu.hr': 'Menu HR',
  'menu.users': 'Menu Users',
  'menu.branches': 'Menu Cabang',

  // Generic actions
  'action.view': 'Lihat Data',
  'action.pos.create': 'Tambah Transaksi POS',
  'action.pos.edit': 'Edit Transaksi POS',
  'action.service.view': 'Lihat Servis',
  'action.service.create': 'Tambah Servis',
  'action.service.edit': 'Edit Servis',
  'action.service.delete': 'Hapus Servis',
  'action.service.assign': 'Assign Servis ke Teknisi',
  'action.service.smart_repair.create': 'Buat Smart Repair (Intake)',
  'action.service.smart_repair.work': 'Antrian & Aksi Smart Repair',
  'action.service.smart_repair.queue_all': 'Lihat Semua Antrian Outlet',
  'service.price.edit': 'Ubah Harga Service',

  // Employee App (PWA subdomain)
  'action.employee.access': 'Akses Employee App',

  // Dashboard
  'dashboard.view': 'Akses Dashboard',
  'dashboard.sales.view': 'Dashboard Sales',
  'dashboard.inventory.view': 'Dashboard Inventory',
  'dashboard.service.view': 'Dashboard Service',
  'dashboard.*.view': 'Akses Dashboard (semua sub-halaman)',

  // Master data
  'master_data.customer.view': 'Lihat Pelanggan',
  'master_data.customer.create': 'Tambah Pelanggan',
  'master_data.customer.edit': 'Edit Pelanggan',
  'master_data.customer.delete': 'Hapus Pelanggan',
  'master_data.customer_type.view': 'Lihat Tipe Customer',
  'master_data.customer_tier.view': 'Lihat Level Customer',
  'master_data.payment_term.view': 'Lihat Termin Pembayaran',
  'master_data.payment_method.view': 'Lihat Metode Bayar',
  'master_data.product.view': 'Lihat Produk',
  'master_data.product.create': 'Tambah Produk',
  'master_data.product.edit': 'Edit Produk',
  'master_data.product.delete': 'Hapus Produk',
  'master_data.supplier.view': 'Lihat Supplier',
  'master_data.supplier.create': 'Tambah Supplier',
  'master_data.supplier.edit': 'Edit Supplier',
  'master_data.supplier.delete': 'Hapus Supplier',
  'master_data.category.view': 'Lihat Kategori',
  'master_data.category.create': 'Tambah Kategori',
  'master_data.category.edit': 'Edit Kategori',
  'master_data.category.delete': 'Hapus Kategori',
  'master_data.brand.view': 'Lihat Brand',
  'master_data.brand.create': 'Tambah Brand',
  'master_data.brand.edit': 'Edit Brand',
  'master_data.brand.delete': 'Hapus Brand',
  'master_data.color.view': 'Lihat Warna',
  'master_data.unit.view': 'Lihat Satuan',
  'master_data.size.view': 'Lihat Ukuran',
  'master_data.product_grade.view': 'Lihat Grade Produk',
  'master_data.rack.view': 'Lihat Rak',
  'master_data.expedition.view': 'Lihat Ekspedisi',
  'master_data.branch.view': 'Lihat Outlet',
  'master_data.warehouse.view': 'Lihat Gudang',
  'master_data.stock_correction.view': 'Lihat Koreksi Stok',
  'master_data.service_type.view': 'Lihat Tipe Servis',
  'master_data.service_type.create': 'Tambah Tipe Servis',
  'master_data.service_type.edit': 'Edit Tipe Servis',
  'master_data.service_type.delete': 'Hapus Tipe Servis',
  'master_data.service_checkpoint.view': 'Lihat Kelengkapan Servis',
  'master_data.device_type.view': 'Lihat Tipe Perangkat',
  'master_data.attribute.view': 'Lihat Atribut (Warna/Satuan/Ukuran/dll)',
  'master_data.attribute.create': 'Tambah Atribut',
  'master_data.attribute.edit': 'Edit Atribut',
  'master_data.attribute.delete': 'Hapus Atribut',
  'master_data.*.view': 'Lihat Master Data (semua)',

  // Sales / POS
  'sales.history.view': 'Lihat Riwayat Penjualan',
  'sales.retur.view': 'Lihat Retur Penjualan',
  'sales.retur.create': 'Buat Retur Penjualan',
  'sales.return.create': 'Buat Retur Penjualan (alias lama)',
  'sales.return.edit': 'Edit Retur Penjualan (alias lama)',
  'sales.pos.view': 'Lihat Halaman POS',
  'sales.pos.create': 'Tambah Transaksi POS',
  'sales.pos.edit': 'Edit Transaksi POS',
  'sales.pos.delete': 'Hapus Transaksi POS',
  'sales.returns.create': 'Buat Retur (returns)',
  'sales.*.view': 'Lihat Semua Data Sales',
  'sales.*.create': 'Tambah Semua Data Sales',

  // Service
  'service.order.view': 'Lihat Semua Service Order',
  'service.order.my': 'Lihat Service Saya',
  'service.checkpoint.view': 'Lihat Checkpoint Servis',
  'service.checkpoint.create': 'Tambah Checkpoint',
  'service.checkpoint.edit': 'Edit Checkpoint',
  'service.checkpoint.delete': 'Hapus Checkpoint',
  'service.return.view': 'Lihat Retur Servis',
  'service.return.create': 'Buat Retur Servis',
  'service.return.edit': 'Edit Retur Servis',
  'service.return.approve': 'Setujui Retur Servis',
  'service.*.view': 'Lihat Semua Data Servis',

  // Inventory
  'inventory.stock.view': 'Lihat Stok',
  'inventory.stock.adjust': 'Sesuaikan Stok',
  'inventory.request.view': 'Lihat Request Stok',
  'inventory.request.approve': 'Setujui Request Stok',
  'inventory.stock_in.view': 'Lihat Stok Masuk',
  'inventory.stock_in.create': 'Buat Stok Masuk',
  'inventory.stock_out.view': 'Lihat Stok Keluar',
  'inventory.stock_out.create': 'Buat Stok Keluar',
  'inventory.transfer.view': 'Lihat Transfer Stok',
  'inventory.transfer.create': 'Buat Transfer Stok',
  'inventory.transfer.approve': 'Setujui Transfer Stok',
  'inventory.mutasi.view': 'Lihat Mutasi Stok',
  'inventory.mutasi.create': 'Buat Mutasi Stok',
  'inventory.opname.view': 'Lihat Stock Opname',
  'inventory.opname.create': 'Buat Stock Opname',
  'inventory.opname.approve': 'Setujui Stock Opname',
  'inventory.history.view': 'Lihat Riwayat Perpindahan',
  'inventory.alert.view': 'Lihat Peringatan Stok',
  'inventory.rack.capacity.edit': 'Ubah Kapasitas Rak',
  'inventory.rack.correction.request': 'Ajukan Koreksi Stok',
  'inventory.rack.correction.review': 'Setujui Koreksi Stok',
  'inventory.*.view': 'Lihat Semua Data Inventory',

  // Finance / Accounting
  'finance.coa.view': 'Lihat Chart of Accounts',
  'finance.coa.create': 'Tambah COA',
  'finance.coa.edit': 'Edit COA',
  'finance.journal.view': 'Lihat Jurnal',
  'finance.journal.create': 'Buat Jurnal',
  'finance.cash_transfer.view': 'Lihat Transfer Kas/Bank',
  'finance.cash_transfer.create': 'Buat Transfer Kas/Bank',
  'finance.ap.view': 'Kelola Hutang',
  'finance.expense.view': 'Lihat Pengeluaran',
  'finance.expense.create': 'Kelola Expense',
  'finance.expense.approve': 'Setujui / Tolak Pengeluaran',
  'finance.expense.pay': 'Bayar Pengeluaran',
  'finance.expense.delete': 'Hapus Pengeluaran',
  'finance.ar.view': 'Lihat Piutang',
  'finance.ar.create': 'Kelola Piutang (AR)',
  'finance.asset.view': 'Kelola Aset',
  'finance.prive.view': 'Kelola Prive',
  'finance.petty_cash.view': 'Lihat Petty Cash',
  'finance.petty_cash.create': 'Kelola Petty Cash',
  'finance.report.view': 'Lihat Laporan Keuangan',
  'finance.*.view': 'Lihat Semua Data Keuangan',

  // Purchasing
  'purchasing.supplier.view': 'Lihat Supplier (Pembelian)',
  'purchasing.supplier.create': 'Tambah Supplier (Pembelian)',
  'purchasing.supplier.edit': 'Edit Supplier (Pembelian)',
  'purchasing.po.view': 'Lihat Purchase Order',
  'purchasing.po.create': 'Buat Purchase Order',
  'purchasing.po.approve': 'Setujui Purchase Order',
  'purchasing.po.receive': 'Terima Barang (Goods Receipt)',
  'purchasing.goods_receipt.view': 'Lihat Goods Receipt',
  'purchasing.return.view': 'Lihat Retur Pembelian',
  'purchasing.approval.view': 'Kelola Approval Pembelian',
  'purchasing.edit_after_approval': 'Edit PO setelah approve (alasan + audit)',
  'purchasing.*.view': 'Lihat Semua Data Pembelian',

  // HR / Staff
  'hr.employee.view': 'Lihat Karyawan',
  'hr.employee.create': 'Tambah Karyawan',
  'hr.employee.edit': 'Edit Karyawan',
  'hr.employee.deactivate': 'Nonaktifkan Karyawan',
  'hr.attendance.view': 'Lihat Absensi',
  'hr.attendance.approve': 'Setujui Presensi',
  'hr.contract.view': 'Lihat Kontrak',
  'hr.leave.view': 'Lihat Cuti',
  'hr.leave.approve': 'Setujui Cuti',
  'hr.kpi.view': 'Lihat KPI',
  'hr.kpi.create': 'Kelola KPI',
  'hr.kpi.score': 'Input Nilai KPI',
  'hr.kpi.lock': 'Approve KPI',
  'hr.payroll.view': 'Lihat Payroll',
  'hr.libur.view': 'Lihat Kuota Libur',
  'hr.libur.approve': 'Setujui Pengajuan Libur',
  'hr.shift.view': 'Kelola Shifting',
  'hr.shift_swap.approve': 'Setujui Tukar Shift',
  'hr.overtime.view': 'Lihat Lembur',
  'hr.overtime.approve': 'Setujui Lembur',
  'hr.leave_type.view': 'Lihat Tipe Cuti',
  'hr.penalty_type.view': 'Lihat Tipe Denda',
  'hr.payroll_component.view': 'Lihat Komponen Payroll',
  'hr.department.view': 'Lihat Departemen',
  'hr.division.view': 'Lihat Divisi',
  'hr.grade.view': 'Lihat Grade',
  'hr.position.view': 'Lihat Jabatan',
  'hr.shift_master.view': 'Lihat Shift Kerja',
  'hr.kpi_aspect.view': 'Lihat Aspek KPI',
  'hr.*.view': 'Lihat Semua Data HR',

  // Report
  'report.purchase.view': 'Lihat Laporan Purchase',
  'report.sales.view': 'Lihat Laporan Sales',
  'report.service.view': 'Lihat Laporan Service',
  'report.inventory.view': 'Lihat Laporan Inventory',
  'report.staff.view': 'Lihat Laporan Staff',
  'report.outlet.view': 'Lihat Laporan Outlet',
  'report.outlet.manage': 'Kelola Target Outlet',

  // Users / Roles / Administration
  'users.user.view': 'Lihat User',
  'users.user.create': 'Tambah User',
  'users.user.edit': 'Edit User',
  'users.user.deactivate': 'Nonaktifkan User',
  'users.password.approve': 'Setujui Request Password',
  'roles.role.view': 'Lihat Role',
  'roles.role.create': 'Tambah Role',
  'roles.role.edit': 'Edit Role',
  'roles.role.delete': 'Hapus Role',
  'roles.mandatory.view': 'Lihat Mandatory Rules',
  'admin.audit_log.view': 'Lihat Activity Log',
  'admin.approval.view': 'Kelola Approval',
  'admin.general.view': 'Kelola Pengaturan Umum',
  'admin.general.barcode.view': 'Kelola Barcode Setting',
  'admin.general.notifications.view': 'Kelola Notification Settings',
  'admin.sync.whatsapp.view': 'Kelola Sync WhatsApp',
  'admin.sync.marketplace.view': 'Kelola Sync Marketplace',
  'admin.sync.website.view': 'Kelola Sync Website',
  'admin.sync.platform.view': 'Kelola Sync Platform',
  'users.*.view': 'Lihat Semua Data User',
  'roles.*.view': 'Lihat Semua Data Role',
  'branch.view': 'Lihat Cabang',
};

/**
 * Every concrete leaf key in the FE permission catalog, derived directly from
 * PERMISSION_CATALOG so it can never drift from the tree.
 */
export const PERMISSION_CATALOG_KEYS: string[] = collectLeafKeys(PERMISSION_CATALOG);

/** Fallback: turn a key into a readable-ish string. */
export function humanizePermissionKey(key: string): string {
  return key
    .replace(/\.\*/g, ' (semua)')
    .replace(/[._]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Display name for a permission key (fallback: humanized key). */
export function labelForPermission(key: string): string {
  return PERMISSION_LABELS[key] || humanizePermissionKey(key);
}

/** Module group for a permission key (permission page grouping). */
export function groupForPermission(key: string): string {
  if (key.startsWith('menu.')) return 'Menu & Navigasi';
  if (key.startsWith('master_data.') || key.startsWith('branch.')) return 'Master Data';
  if (key.startsWith('dashboard.')) return 'Dashboard';
  if (key.startsWith('sales.') || key.startsWith('action.pos')) return 'Penjualan / POS';
  if (key.startsWith('service.') || key.startsWith('action.service')) return 'Servis';
  if (key.startsWith('inventory.')) return 'Inventory';
  if (key.startsWith('finance.')) return 'Accounting';
  if (key.startsWith('purchasing.')) return 'Purchase';
  if (key.startsWith('hr.')) return 'Karyawan / HR';
  if (key.startsWith('report.')) return 'Report';
  if (key.startsWith('admin.') || key.startsWith('users.') || key.startsWith('roles.')) return 'User & Role';
  if (key.startsWith('action.')) return 'Aksi Umum';
  return 'Lainnya';
}

export const PERMISSION_GROUP_ORDER = [
  'Dashboard',
  'Master Data',
  'Penjualan / POS',
  'Servis',
  'Inventory',
  'Accounting',
  'Purchase',
  'Karyawan / HR',
  'Report',
  'User & Role',
  'Menu & Navigasi',
  'Aksi Umum',
  'Lainnya',
];
