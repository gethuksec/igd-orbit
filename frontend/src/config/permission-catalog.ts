// ─── Permission Catalog ───────────────────────────────────
// Single 1-to-1 source of truth for sidebar visibility, route guards, and the
// role permission editor. Every leaf has a unique `key`; no key is shared
// across sections or submenus.
//
// Restructured 2026-08-22 per client sidebar reference:
//   Dashboard | Master Data | Purchase | Sales | Service | Inventory
//   | Accounting | Staff | Report | Administrator | Employee

import type { PermissionNode } from '@/types/permission';

export const PERMISSION_CATALOG: PermissionNode[] = [
  // ── Dashboard ──
  {
    label: 'Dashboard',
    children: [
      {
        label: 'Dashboard',
        children: [
          { label: 'Executive', key: 'dashboard.view' },
          { label: 'Sales', key: 'dashboard.sales.view' },
          { label: 'Inventory', key: 'dashboard.inventory.view' },
          { label: 'Service', key: 'dashboard.service.view' },
        ],
      },
    ],
  },

  // ── Master Data ──
  {
    label: 'Master Data',
    children: [
      {
        label: 'Customer',
        children: [
          {
            label: 'Pelanggan',
            children: [
              { label: 'Lihat Pelanggan', key: 'master_data.customer.view' },
              { label: 'Tambah Pelanggan', key: 'master_data.customer.create' },
              { label: 'Edit Pelanggan', key: 'master_data.customer.edit' },
              { label: 'Hapus Pelanggan', key: 'master_data.customer.delete' },
            ],
          },
          { label: 'Tipe Customer', key: 'master_data.customer_type.view' },
          { label: 'Level', key: 'master_data.customer_tier.view' },
          { label: 'Termin', key: 'master_data.payment_term.view' },
          { label: 'Metode Bayar', key: 'master_data.payment_method.view' },
        ],
      },
      {
        label: 'Product',
        children: [
          {
            label: 'Produk',
            children: [
              { label: 'Lihat Produk', key: 'master_data.product.view' },
              { label: 'Tambah Produk', key: 'master_data.product.create' },
              { label: 'Edit Produk', key: 'master_data.product.edit' },
              { label: 'Hapus Produk', key: 'master_data.product.delete' },
            ],
          },
          {
            label: 'Kategori',
            children: [
              { label: 'Lihat Kategori', key: 'master_data.category.view' },
              { label: 'Tambah Kategori', key: 'master_data.category.create' },
              { label: 'Edit Kategori', key: 'master_data.category.edit' },
              { label: 'Hapus Kategori', key: 'master_data.category.delete' },
            ],
          },
          {
            label: 'Merek',
            children: [
              { label: 'Lihat Merek', key: 'master_data.brand.view' },
              { label: 'Tambah Merek', key: 'master_data.brand.create' },
              { label: 'Edit Merek', key: 'master_data.brand.edit' },
              { label: 'Hapus Merek', key: 'master_data.brand.delete' },
            ],
          },
          { label: 'Warna', key: 'master_data.color.view' },
          { label: 'Satuan', key: 'master_data.unit.view' },
          { label: 'Ukuran', key: 'master_data.size.view' },
          { label: 'Grade', key: 'master_data.product_grade.view' },
          { label: 'Rak', key: 'master_data.rack.view' },
        ],
      },
      {
        label: 'Logistik',
        children: [
          {
            label: 'Supplier',
            children: [
              { label: 'Lihat Supplier', key: 'master_data.supplier.view' },
              { label: 'Tambah Supplier', key: 'master_data.supplier.create' },
              { label: 'Edit Supplier', key: 'master_data.supplier.edit' },
              { label: 'Hapus Supplier', key: 'master_data.supplier.delete' },
            ],
          },
          { label: 'Ekspedisi', key: 'master_data.expedition.view' },
        ],
      },
      {
        label: 'Outlet',
        children: [
          { label: 'Lihat Outlet', key: 'master_data.branch.view' },
        ],
      },
      {
        label: 'Gudang',
        children: [
          { label: 'Gudang', key: 'master_data.warehouse.view' },
          { label: 'Koreksi Stok', key: 'master_data.stock_correction.view' },
        ],
      },
      {
        label: 'Servis',
        children: [
          {
            label: 'Layanan',
            children: [
              { label: 'Lihat Layanan', key: 'master_data.service_type.view' },
              { label: 'Tambah Layanan', key: 'master_data.service_type.create' },
              { label: 'Edit Layanan', key: 'master_data.service_type.edit' },
              { label: 'Hapus Layanan', key: 'master_data.service_type.delete' },
            ],
          },
          { label: 'Kelengkapan', key: 'master_data.service_checkpoint.view' },
          { label: 'Tipe Perangkat', key: 'master_data.device_type.view' },
        ],
      },
    ],
  },

  // ── Purchase ──
  {
    label: 'Purchase',
    children: [
      {
        label: 'Purchase Order',
        children: [
          { label: 'Lihat Purchase Order', key: 'purchasing.po.view' },
          { label: 'Buat Purchase Order', key: 'purchasing.po.create' },
          { label: 'Setujui Purchase Order', key: 'purchasing.po.approve' },
          { label: 'Edit PO setelah approve', key: 'purchasing.edit_after_approval' },
        ],
      },
      {
        label: 'Goods Receipt',
        children: [
          { label: 'Lihat Goods Receipt', key: 'purchasing.goods_receipt.view' },
          { label: 'Terima Barang', key: 'purchasing.po.receive' },
        ],
      },
      {
        label: 'Retur',
        children: [
          { label: 'Lihat Retur Pembelian', key: 'purchasing.return.view' },
        ],
      },
      {
        label: 'Approval',
        children: [
          { label: 'Kelola Approval', key: 'purchasing.approval.view' },
        ],
      },
    ],
  },

  // ── Sales ──
  {
    label: 'Sales',
    children: [
      {
        label: 'POS',
        children: [
          { label: 'Buat Transaksi', key: 'action.pos.create' },
          { label: 'Edit Transaksi', key: 'action.pos.edit' },
        ],
      },
      {
        label: 'Riwayat Penjualan',
        children: [
          { label: 'Lihat Riwayat', key: 'sales.history.view' },
        ],
      },
      {
        label: 'Retur Penjualan',
        children: [
          { label: 'Lihat Daftar Retur', key: 'sales.retur.view' },
          { label: 'Buat Retur', key: 'sales.retur.create' },
        ],
      },
    ],
  },

  // ── Service ──
  {
    label: 'Service',
    children: [
      {
        label: 'Smart Repair',
        children: [
          { label: 'Buat Smart Repair (Intake)', key: 'action.service.smart_repair.create' },
          { label: 'Antrian & Aksi Smart Repair', key: 'action.service.smart_repair.work' },
          { label: 'Lihat Semua Antrian Outlet', key: 'action.service.smart_repair.queue_all' },
          { label: 'Ubah Harga Service', key: 'service.price.edit' },
        ],
      },
      {
        label: 'Semua Service Order',
        children: [
          { label: 'Lihat Semua', key: 'service.order.view' },
          { label: 'Buat Service', key: 'action.service.create' },
          { label: 'Edit Service', key: 'action.service.edit' },
          { label: 'Hapus Service', key: 'action.service.delete' },
          { label: 'Assign Service ke Teknisi', key: 'action.service.assign' },
        ],
      },
      {
        label: 'Retur & Komplain',
        children: [
          { label: 'Lihat Retur', key: 'service.return.view' },
          { label: 'Buat Retur', key: 'service.return.create' },
          { label: 'Edit Retur', key: 'service.return.edit' },
          { label: 'Setujui Retur', key: 'service.return.approve' },
        ],
      },
    ],
  },

  // ── Inventory ──
  {
    label: 'Inventory',
    children: [
      {
        label: 'Stok',
        children: [
          { label: 'Lihat Stok', key: 'inventory.stock.view' },
          { label: 'Sesuaikan Stok', key: 'inventory.stock.adjust' },
        ],
      },
      {
        label: 'Request',
        children: [
          { label: 'Lihat Request', key: 'inventory.request.view' },
          { label: 'Setujui Request', key: 'inventory.request.approve' },
        ],
      },
      {
        label: 'Stok Masuk',
        children: [
          { label: 'Lihat Stok Masuk', key: 'inventory.stock_in.view' },
          { label: 'Buat Stok Masuk', key: 'inventory.stock_in.create' },
        ],
      },
      {
        label: 'Stok Keluar',
        children: [
          { label: 'Lihat Stok Keluar', key: 'inventory.stock_out.view' },
          { label: 'Buat Stok Keluar', key: 'inventory.stock_out.create' },
        ],
      },
      {
        label: 'Transfer Stok',
        children: [
          { label: 'Lihat Transfer', key: 'inventory.transfer.view' },
          { label: 'Buat Transfer', key: 'inventory.transfer.create' },
          { label: 'Setujui Transfer', key: 'inventory.transfer.approve' },
        ],
      },
      {
        label: 'Mutasi Stok',
        children: [
          { label: 'Lihat Mutasi', key: 'inventory.mutasi.view' },
          { label: 'Buat Mutasi', key: 'inventory.mutasi.create' },
        ],
      },
      {
        label: 'Stock Opname',
        children: [
          { label: 'Lihat Opname', key: 'inventory.opname.view' },
          { label: 'Buat Opname', key: 'inventory.opname.create' },
          { label: 'Setujui Opname', key: 'inventory.opname.approve' },
        ],
      },
      {
        label: 'Riwayat Pergerakan',
        children: [
          { label: 'Lihat Riwayat', key: 'inventory.history.view' },
        ],
      },
      {
        label: 'Peringatan Stok',
        children: [
          { label: 'Lihat Peringatan', key: 'inventory.alert.view' },
        ],
      },
      {
        label: 'Rak Penyimpanan',
        children: [
          { label: 'Ubah Kapasitas Rak', key: 'inventory.rack.capacity.edit' },
          { label: 'Ajukan Koreksi Stok', key: 'inventory.rack.correction.request' },
          { label: 'Setujui Koreksi Stok', key: 'inventory.rack.correction.review' },
        ],
      },
    ],
  },

  // ── Accounting ──
  {
    label: 'Accounting',
    children: [
      {
        label: 'Chart of Accounts',
        children: [
          { label: 'Lihat', key: 'finance.coa.view' },
          { label: 'Tambah', key: 'finance.coa.create' },
          { label: 'Edit', key: 'finance.coa.edit' },
        ],
      },
      {
        label: 'Jurnal',
        children: [
          { label: 'Lihat Jurnal', key: 'finance.journal.view' },
          { label: 'Buat Jurnal', key: 'finance.journal.create' },
        ],
      },
      {
        label: 'Transfer Kas/Bank',
        children: [
          { label: 'Lihat Transfer', key: 'finance.cash_transfer.view' },
          { label: 'Buat Transfer Kas/Bank', key: 'finance.cash_transfer.create' },
        ],
      },
      {
        label: 'Hutang',
        children: [
          { label: 'Kelola Hutang', key: 'finance.ap.view' },
        ],
      },
      {
        label: 'Expense',
        children: [
          { label: 'Lihat', key: 'finance.expense.view' },
          { label: 'Buat / Edit', key: 'finance.expense.create' },
          { label: 'Setujui / Tolak', key: 'finance.expense.approve' },
          { label: 'Bayar', key: 'finance.expense.pay' },
          { label: 'Hapus', key: 'finance.expense.delete' },
        ],
      },
      {
        label: 'Piutang',
        children: [
          { label: 'Lihat Piutang', key: 'finance.ar.view' },
          { label: 'Kelola Piutang', key: 'finance.ar.create' },
        ],
      },
      {
        label: 'Aset',
        children: [
          { label: 'Kelola Aset', key: 'finance.asset.view' },
        ],
      },
      {
        label: 'Prive',
        children: [
          { label: 'Kelola Prive', key: 'finance.prive.view' },
        ],
      },
      {
        label: 'Petty Cash',
        children: [
          { label: 'Lihat Petty Cash', key: 'finance.petty_cash.view' },
          { label: 'Kelola Petty Cash', key: 'finance.petty_cash.create' },
        ],
      },
      {
        label: 'Laporan Keuangan',
        children: [
          { label: 'Lihat Laporan', key: 'finance.report.view' },
        ],
      },
    ],
  },

  // ── Staff ──
  {
    label: 'Staff',
    children: [
      {
        label: 'Data Karyawan',
        children: [
          { label: 'Lihat', key: 'hr.employee.view' },
          { label: 'Tambah', key: 'hr.employee.create' },
          { label: 'Edit', key: 'hr.employee.edit' },
          { label: 'Nonaktifkan', key: 'hr.employee.deactivate' },
        ],
      },
      {
        label: 'Presensi',
        children: [
          { label: 'Lihat Absensi', key: 'hr.attendance.view' },
        ],
      },
      {
        label: 'Kontrak',
        children: [
          { label: 'Lihat Kontrak', key: 'hr.contract.view' },
        ],
      },
      {
        label: 'KPI',
        children: [
          { label: 'Lihat KPI', key: 'hr.kpi.view' },
          { label: 'Kelola KPI', key: 'hr.kpi.create' },
          { label: 'Input Nilai KPI', key: 'hr.kpi.score' },
          { label: 'Approve KPI', key: 'hr.kpi.lock' },
        ],
      },
      {
        label: 'Payroll',
        children: [
          { label: 'Lihat Payroll', key: 'hr.payroll.view' },
        ],
      },
      {
        label: 'Libur',
        children: [
          { label: 'Lihat Kuota Libur', key: 'hr.libur.view' },
        ],
      },
      {
        label: 'Shifting',
        children: [
          { label: 'Kelola Shifting', key: 'hr.shift.view' },
        ],
      },
      {
        label: 'Approval',
        children: [
          {
            label: 'Cuti',
            children: [
              { label: 'Lihat Cuti', key: 'hr.leave.view' },
              { label: 'Setujui Cuti', key: 'hr.leave.approve' },
            ],
          },
          {
            label: 'Pengajuan libur',
            children: [
              { label: 'Setujui Pengajuan Libur', key: 'hr.libur.approve' },
            ],
          },
          {
            label: 'Presensi',
            children: [
              { label: 'Setujui Presensi', key: 'hr.attendance.approve' },
            ],
          },
          {
            label: 'Tukar shift',
            children: [
              { label: 'Setujui Tukar Shift', key: 'hr.shift_swap.approve' },
            ],
          },
          {
            label: 'Lembur',
            children: [
              { label: 'Lihat Lembur', key: 'hr.overtime.view' },
              { label: 'Setujui Lembur', key: 'hr.overtime.approve' },
            ],
          },
        ],
      },
      {
        label: 'Master Data',
        children: [
          {
            label: 'Tipe Cuti',
            children: [
              { label: 'Lihat Tipe Cuti', key: 'hr.leave_type.view' },
            ],
          },
          {
            label: 'Tipe Denda',
            children: [
              { label: 'Lihat Tipe Denda', key: 'hr.penalty_type.view' },
            ],
          },
          {
            label: 'Komponen Payroll',
            children: [
              { label: 'Lihat Komponen Payroll', key: 'hr.payroll_component.view' },
            ],
          },
          {
            label: 'Departemen',
            children: [
              { label: 'Lihat Departemen', key: 'hr.department.view' },
            ],
          },
          {
            label: 'Divisi',
            children: [
              { label: 'Lihat Divisi', key: 'hr.division.view' },
            ],
          },
          {
            label: 'Grade',
            children: [
              { label: 'Lihat Grade', key: 'hr.grade.view' },
            ],
          },
          {
            label: 'Jabatan',
            children: [
              { label: 'Lihat Jabatan', key: 'hr.position.view' },
            ],
          },
          {
            label: 'Shift kerja',
            children: [
              { label: 'Lihat Shift Kerja', key: 'hr.shift_master.view' },
            ],
          },
          {
            label: 'Aspek KPI',
            children: [
              { label: 'Lihat Aspek KPI', key: 'hr.kpi_aspect.view' },
            ],
          },
        ],
      },
    ],
  },

  // ── Report ──
  {
    label: 'Report',
    children: [
      {
        label: 'Purchase',
        children: [{ label: 'Lihat Laporan', key: 'report.purchase.view' }],
      },
      {
        label: 'Sales',
        children: [{ label: 'Lihat Laporan', key: 'report.sales.view' }],
      },
      {
        label: 'Service',
        children: [{ label: 'Lihat Laporan', key: 'report.service.view' }],
      },
      {
        label: 'Inventory',
        children: [{ label: 'Lihat Laporan', key: 'report.inventory.view' }],
      },
      {
        label: 'Staff',
        children: [{ label: 'Lihat Laporan', key: 'report.staff.view' }],
      },
      {
        label: 'Outlet',
        children: [
          { label: 'Lihat Laporan', key: 'report.outlet.view' },
          { label: 'Kelola Target Outlet', key: 'report.outlet.manage' },
        ],
      },
    ],
  },

  // ── Administrator ──
  {
    label: 'Administrator',
    children: [
      {
        label: 'Users',
        children: [
          { label: 'Lihat Users', key: 'users.user.view' },
          { label: 'Tambah User', key: 'users.user.create' },
          { label: 'Edit User', key: 'users.user.edit' },
          { label: 'Nonaktifkan User', key: 'users.user.deactivate' },
        ],
      },
      {
        label: 'Roles',
        children: [
          { label: 'Lihat Role', key: 'roles.role.view' },
          { label: 'Tambah Role', key: 'roles.role.create' },
          { label: 'Edit Role', key: 'roles.role.edit' },
          { label: 'Hapus Role', key: 'roles.role.delete' },
        ],
      },
      {
        label: 'Mandatory Rules',
        children: [
          { label: 'Lihat Mandatory Rules', key: 'roles.mandatory.view' },
        ],
      },
      {
        label: 'Activity Log',
        children: [
          { label: 'Lihat Activity Log', key: 'admin.audit_log.view' },
        ],
      },
      {
        label: 'Approval',
        children: [
          { label: 'Kelola Approval', key: 'admin.approval.view' },
        ],
      },
      {
        label: 'General',
        children: [
          {
            label: 'Barcode Setting',
            children: [
              { label: 'Kelola Barcode', key: 'admin.general.barcode.view' },
            ],
          },
          {
            label: 'Notification Settings',
            children: [
              { label: 'Kelola Notifikasi', key: 'admin.general.notifications.view' },
            ],
          },
          {
            label: 'Umum',
            children: [
              { label: 'Kelola Pengaturan Umum', key: 'admin.general.view' },
            ],
          },
        ],
      },
      {
        label: 'Sync',
        children: [
          {
            label: 'WhatsApp',
            children: [
              { label: 'Kelola Sync WhatsApp', key: 'admin.sync.whatsapp.view' },
            ],
          },
          {
            label: 'Marketplace',
            children: [
              { label: 'Kelola Sync Marketplace', key: 'admin.sync.marketplace.view' },
            ],
          },
          {
            label: 'Website',
            children: [
              { label: 'Kelola Sync Website', key: 'admin.sync.website.view' },
            ],
          },
          {
            label: 'Platform',
            children: [
              { label: 'Kelola Sync Platform', key: 'admin.sync.platform.view' },
            ],
          },
        ],
      },
      {
        label: 'Password Requests',
        children: [
          { label: 'Setujui Request', key: 'users.password.approve' },
        ],
      },
    ],
  },

  // ── Employee App (PWA subdomain, IGDERP-274) ──
  {
    label: 'Employee',
    children: [
      {
        label: 'Employee App',
        children: [
          { label: 'Akses Employee App', key: 'action.employee.access' },
        ],
      },
    ],
  },
];
