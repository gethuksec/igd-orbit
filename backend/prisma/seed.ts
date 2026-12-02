import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { RETIRED_ROLE_CODES, ROLE_TREE, ORG_DEPARTMENTS } from './org-tree';
import {
  ORG_DIVISIONS,
  ORG_GRADES,
  ORG_POSITION_TITLES,
} from './org-structure';

const prisma = new PrismaClient();

async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

async function main() {
  console.log('🌱 Starting database seed...');

  // Hash passwords based on tier/level
  // Tier 1 (Highest): Owner
  const tier1Password = await hashPassword('Owner@1234');

  // 1. Create Branches
  console.log('📦 Creating branches...');
  const branch1 = await prisma.branch.upsert({
    where: { code: 'BR-001' },
    update: {
      name: 'IGD Jember',
      phone: '0331-123456',
      email: 'jember.pusat@igdgroup.com',
      address: 'Jl. Sudirman No. 123',
      city: 'Jember',
      province: 'Jawa Timur',
      isActive: true,
    },
    create: {
      code: 'BR-001',
      name: 'IGD Jember',
      phone: '0331-123456',
      email: 'jember.pusat@igdgroup.com',
      address: 'Jl. Sudirman No. 123',
      city: 'Jember',
      province: 'Jawa Timur',
      isActive: true,
    },
  });

  const branch2 = await prisma.branch.upsert({
    where: { code: 'BR-002' },
    update: {
      name: 'IGD Kalisat',
      phone: '0331-234567',
      email: 'jember.kalisat@igdgroup.com',
      address: 'Jl. PB. Sudirman No. 2, Kalisat',
      city: 'Jember',
      province: 'Jawa Timur',
      isActive: true,
    },
    create: {
      code: 'BR-002',
      name: 'IGD Kalisat',
      phone: '0331-234567',
      email: 'jember.kalisat@igdgroup.com',
      address: 'Jl. PB. Sudirman No. 2, Kalisat',
      city: 'Jember',
      province: 'Jawa Timur',
      isActive: true,
    },
  });

  const branch3 = await prisma.branch.upsert({
    where: { code: 'BR-003' },
    update: {
      name: 'iSaid Jember',
      phone: '0331-345678',
      email: 'jember.isaid@igdgroup.com',
      address: 'Jl. Imam Bonjol No. 10, Jember',
      city: 'Jember',
      province: 'Jawa Timur',
      isActive: true,
    },
    create: {
      code: 'BR-003',
      name: 'iSaid Jember',
      phone: '0331-345678',
      email: 'jember.isaid@igdgroup.com',
      address: 'Jl. Imam Bonjol No. 10, Jember',
      city: 'Jember',
      province: 'Jawa Timur',
      isActive: true,
    },
  });

  // 1b. Warehouses — each branch gets GOOD + BAD (OUTLET scope, linked),
  // plus SYSTEM central-good / central-bad / central-marketplace (no outlet).
  console.log('🏭 Creating warehouses...');
  const outletWarehouses = [
    { code: 'WH-JBR-GOOD', name: 'Gudang Baik - IGD Jember', city: 'Jember', address: 'Jl. Sudirman No. 123', phone: '0331-123456', email: 'jember.pusat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch1.id },
    { code: 'WH-JBR-BAD', name: 'Gudang Rusak - IGD Jember', city: 'Jember', address: 'Jl. Sudirman No. 123', phone: '0331-123456', email: 'jember.pusat@igdgroup.com', type: 'BAD', scope: 'OUTLET', outletId: branch1.id },
    { code: 'WH-KLS-GOOD', name: 'Gudang Baik - IGD Kalisat', city: 'Jember', address: 'Jl. PB. Sudirman No. 2, Kalisat', phone: '0331-234567', email: 'jember.kalisat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch2.id },
    { code: 'WH-KLS-BAD', name: 'Gudang Rusak - IGD Kalisat', city: 'Jember', address: 'Jl. PB. Sudirman No. 2, Kalisat', phone: '0331-234567', email: 'jember.kalisat@igdgroup.com', type: 'BAD', scope: 'OUTLET', outletId: branch2.id },
    { code: 'WH-ISA-GOOD', name: 'Gudang Baik - iSaid Jember', city: 'Jember', address: 'Jl. Imam Bonjol No. 10, Jember', phone: '0331-345678', email: 'jember.isaid@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch3.id },
    { code: 'WH-ISA-BAD', name: 'Gudang Rusak - iSaid Jember', city: 'Jember', address: 'Jl. Imam Bonjol No. 10, Jember', phone: '0331-345678', email: 'jember.isaid@igdgroup.com', type: 'BAD', scope: 'OUTLET', outletId: branch3.id },
  ];
  for (const w of outletWarehouses) {
    await prisma.warehouse.upsert({
      where: { code: w.code },
      update: { name: w.name, city: w.city, address: w.address, phone: w.phone, email: w.email, type: w.type, scope: w.scope, outletId: w.outletId, isActive: true },
      create: { code: w.code, name: w.name, city: w.city, address: w.address, phone: w.phone, email: w.email, type: w.type, scope: w.scope, outletId: w.outletId, isActive: true },
    });
  }
  const systemWarehouses = [
    { code: 'CENTRAL-GOOD', name: 'Central Good Stock', type: 'GOOD' },
    { code: 'CENTRAL-BAD', name: 'Central Bad Stock', type: 'BAD' },
    { code: 'CENTRAL-MP', name: 'Central Marketplace Stock', type: 'GOOD' },
  ];
  for (const w of systemWarehouses) {
    await prisma.warehouse.upsert({
      where: { code: w.code },
      update: { name: w.name, city: 'Jember', type: w.type, scope: 'SYSTEM', outletId: null, isActive: true },
      create: { code: w.code, name: w.name, city: 'Jember', type: w.type, scope: 'SYSTEM', outletId: null, isActive: true },
    });
  }

  // 2. Create Roles — ORG-REAL tree (IGDERP-237, chart locked 2026-11-04)
  // L0 SUPERADMIN (system) > L1 OWNER > L2 MU > L3 MM/MO/MS >
  // L4 SPV-MKT / HS / SPV-SC / SPV-FO / SPV-HRD > L5 AS-SE / AS-SRV > L6 staff (15)
  console.log('👥 Creating roles (ORG-REAL tree)...');
  const roleByCode = new Map<string, { id: string }>();
  for (const r of ROLE_TREE) {
    const saved = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, level: r.level, defaultPermissions: r.permissions, isActive: true },
      create: { code: r.code, name: r.name, description: r.description, level: r.level, defaultPermissions: r.permissions, isSystemRole: r.code === 'SUPERADMIN', isActive: true },
    });
    roleByCode.set(r.code, saved);
  }
  // Second pass: wire parentRoleId (parents guaranteed to exist now)
  for (const r of ROLE_TREE) {
    if (!r.parent) continue;
    const parent = roleByCode.get(r.parent);
    const child = roleByCode.get(r.code);
    if (parent && child) {
      await prisma.role.update({ where: { id: child.id }, data: { parentRoleId: parent.id } });
    }
  }
  const superadminRole = roleByCode.get('SUPERADMIN')!;
  const ownerRole = roleByCode.get('OWNER')!;

  // Retired legacy codes (ORG-REAL): deactivated in place so history never breaks
  for (const code of RETIRED_ROLE_CODES) {
    await prisma.role.updateMany({ where: { code }, data: { isActive: false } });
  }
  console.log('🚫 Retired legacy role codes:', RETIRED_ROLE_CODES.join(', '));

  // 2.4. Mandatory rules seed (IGDERP-330, locked mock 2026-12-01):
  // 28 POS rows for CR (Cashier), 4 wajib. Other roles start empty.
  console.log('✅ Seeding mandatory rules (CR/POS)...');
  const crRole = roleByCode.get('CR');
  if (crRole) {
    const posFields = [
      'outlet', 'gudang', 'termin', 'tanggal_faktur', 'tanggal_jatuh_tempo',
      'pelanggan', 'transfer_outlet', 'pengiriman', 'sales', 'tipe_pelanggan',
      'daftar_barang', 'jumlah', 'harga', 'diskon', 'info_bahan', 'isi_excel',
      'tambah_baris', 'catatan_internal', 'catatan_struk', 'metode_bayar',
      'simpan_cetak', 'shortcut_f2', 'shortcut_f3', 'shortcut_f5',
      'faktur_manual', 'duplikasi', 'draf', 'tukar_tambah',
    ];
    const requiredDefaults = new Set(['pelanggan', 'tipe_pelanggan', 'daftar_barang', 'metode_bayar']);
    for (const fieldKey of posFields) {
      await prisma.mandatoryRule.upsert({
        where: { roleId_menuKey_fieldKey: { roleId: crRole.id, menuKey: 'pos', fieldKey } },
        update: { isRequired: requiredDefaults.has(fieldKey) },
        create: { roleId: crRole.id, menuKey: 'pos', fieldKey, isRequired: requiredDefaults.has(fieldKey) },
      });
    }
  }

  // 2.5. Module wildcard keys — D1: legacy junction dropped; wildcards now live in defaultPermissions
  console.log('🔐 Applying module wildcard keys to roles...');
  const moduleWildcards = [
    'dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view',
    'inventory.*.view', 'finance.*.view', 'hr.*.view', 'purchasing.*.view',
    'users.*.view', 'roles.*.view',
  ];
  const moduleAccessByRole: Record<string, string[]> = {
    SUPERADMIN: moduleWildcards,
    OWNER: moduleWildcards,
    MU: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view', 'inventory.*.view', 'finance.*.view', 'hr.*.view', 'purchasing.*.view'],
    MM: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view'],
    MO: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view', 'inventory.*.view', 'purchasing.*.view'],
    MS: ['dashboard.*.view', 'master_data.*.view', 'finance.*.view', 'hr.*.view', 'purchasing.*.view'],
    'SPV-MKT': ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view'],
    HS: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view', 'inventory.*.view', 'hr.*.view'], // IGDERP-308: superior sees approval queues
    'SPV-SC': ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'inventory.*.view', 'purchasing.*.view'],
    'SPV-FO': ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'finance.*.view'],
    'SPV-HRD': ['dashboard.*.view', 'master_data.*.view', 'hr.*.view', 'users.*.view', 'roles.*.view'],
    'AS-SE': ['dashboard.*.view', 'sales.*.view'],
    'AS-SRV': ['dashboard.*.view', 'service.*.view'],
    SMO: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view'],
    ADV: ['dashboard.*.view', 'sales.*.view'],
    SM: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view'],
    CRM: ['dashboard.*.view', 'sales.*.view'],
    SE: ['dashboard.*.view', 'sales.*.view'],
    CR: ['dashboard.*.view', 'sales.*.view'],
    FL: ['dashboard.*.view', 'service.*.view'],
    CS: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view'],
    TC: ['dashboard.*.view', 'service.*.view'],
    SODO: ['dashboard.*.view', 'service.*.view', 'inventory.*.view'],
    MP: ['dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'inventory.*.view'],
    AO: ['dashboard.*.view', 'finance.*.view'],
    HR: ['dashboard.*.view', 'hr.*.view'],
    MT: ['dashboard.*.view', 'sales.*.view', 'service.*.view'],
    IT: ['dashboard.*.view', 'users.*.view'],
  };
  for (const [roleCode, keys] of Object.entries(moduleAccessByRole)) {
    const role = await prisma.role.findUnique({ where: { code: roleCode } });
    if (!role) continue;
    const merged = [...new Set([...role.defaultPermissions, ...keys])];
    if (merged.length !== role.defaultPermissions.length) {
      await prisma.role.update({
        where: { id: role.id },
        data: { defaultPermissions: merged },
      });
    }
  }
  console.log('✅ Module wildcard keys applied to roles');

  // Stock Request approvals (ORG-REAL): MU/MO replace MGR, SODO keeps its key.
  console.log('📝 Applying stock-request approval keys to roles...');
  const requestApproveByRole: Record<string, string[]> = {
    SUPERADMIN: ['inventory.request.approve'],
    OWNER: ['inventory.request.approve'],
    MU: ['inventory.request.approve'],
    MO: ['inventory.request.approve'],
    SODO: ['inventory.request.approve'],
  };
  for (const [roleCode, keys] of Object.entries(requestApproveByRole)) {
    const role = await prisma.role.findUnique({ where: { code: roleCode } });
    if (!role) continue;
    const merged = [...new Set([...role.defaultPermissions, ...keys])];
    if (merged.length !== role.defaultPermissions.length) {
      await prisma.role.update({
        where: { id: role.id },
        data: { defaultPermissions: merged },
      });
    }
  }
  console.log('✅ Stock-request approval keys applied to roles');

  // Rack capacity Simpan (IGDERP-324 R4): SUPERADMIN + OWNER + MU via selector.
  console.log('📦 Applying rack-capacity keys to roles...');
  const rackCapacityByRole: Record<string, string[]> = {
    SUPERADMIN: ['inventory.rack.capacity.edit'],
    OWNER: ['inventory.rack.capacity.edit'],
    MU: ['inventory.rack.capacity.edit'],
  };
  for (const [roleCode, keys] of Object.entries(rackCapacityByRole)) {
    const role = await prisma.role.findUnique({ where: { code: roleCode } });
    if (!role) continue;
    const merged = [...new Set([...role.defaultPermissions, ...keys])];
    if (merged.length !== role.defaultPermissions.length) {
      await prisma.role.update({
        where: { id: role.id },
        data: { defaultPermissions: merged },
      });
    }
  }
  console.log('✅ Rack-capacity keys applied to roles');

  // 3. Bootstrap users (ORG-REAL, empty-first: only the two login accounts)
  console.log('👤 Creating bootstrap users...');
  const superadminPassword = await hashPassword('SuperAdmin@1234');
  const existingSuperadmin = await prisma.user.findUnique({
    where: { email: 'superadmin@igdgroup.com' },
  });
  const superadmin = existingSuperadmin
    ? await prisma.user.update({
        where: { email: 'superadmin@igdgroup.com' },
        data: {
          passwordHash: superadminPassword, // Force update password
          fullName: 'Super Administrator',
          isActive: true,
          isVerified: true,
        },
      })
    : await prisma.user.create({
        data: {
          email: 'superadmin@igdgroup.com',
          username: 'superadmin',
          passwordHash: superadminPassword,
          fullName: 'Super Administrator',
          phone: '08000000000',
          isActive: true,
          isVerified: true,
        },
      });

  // OWNER user (Tier 1)
  const owner = await prisma.user.upsert({
    where: { email: 'owner@igdgroup.com' },
    update: {
      passwordHash: tier1Password,
      fullName: 'Budi Santoso',
    },
    create: {
      email: 'owner@igdgroup.com',
      username: 'owner',
      passwordHash: tier1Password,
      fullName: 'Budi Santoso',
      phone: '081234567890',
      isActive: true,
      isVerified: true,
    },
  });

  // 4. Assign bootstrap roles (superadmin + owner only)
  console.log('🔗 Assigning user roles...');
  
  // SUPERADMIN user role
  const superadminUserRole = await prisma.userBranch.findFirst({
    where: {
      userId: superadmin.id,
      roleId: superadminRole.id,
      branchId: branch1.id,
    },
  });

  if (!superadminUserRole) {
    await prisma.userBranch.create({
      data: {
        userId: superadmin.id,
        roleId: superadminRole.id,
        branchId: branch1.id,
        isPrimary: true,
      },
    });
  } else {
    await prisma.userBranch.update({
      where: { id: superadminUserRole.id },
      data: { isPrimary: true },
    });
  }

  // OWNER user role
  // For null branchId, we need to use a different approach
  const ownerUserRole = await prisma.userBranch.findFirst({
    where: {
      userId: owner.id,
      roleId: ownerRole.id,
      branchId: branch1.id,
    },
  });

  if (!ownerUserRole) {
    await prisma.userBranch.create({
      data: {
        userId: owner.id,
        roleId: ownerRole.id,
        branchId: branch1.id,
        isPrimary: true,
      },
    });
  } else {
    // Update to ensure it's primary
    await prisma.userBranch.update({
      where: { id: ownerUserRole.id },
      data: { isPrimary: true },
    });
  }

  console.log('📁 Creating categories...');
  await prisma.category.upsert({
    where: { code: 'ELEC000001' },
    update: {},
    create: {
      code: 'ELEC000001',
      name: 'Elektronik',
      description: 'Produk elektronik umum',
      isActive: true,
    },
  });

  await prisma.category.upsert({
    where: { code: 'PHONE00001' },
    update: {},
    create: {
      code: 'PHONE00001',
      name: 'Handphone',
      description: 'Smartphone dan aksesoris',
      isActive: true,
    },
  });

  await prisma.category.upsert({
    where: { code: 'LAPTOP0001' },
    update: {},
    create: {
      code: 'LAPTOP0001',
      name: 'Laptop',
      description: 'Laptop dan komputer',
      isActive: true,
    },
  });

  await prisma.category.upsert({
    where: { code: 'SPAREPART1' },
    update: {},
    create: {
      code: 'SPAREPART1',
      name: 'Sparepart',
      description: 'Sparepart untuk perbaikan handphone dan laptop',
      isActive: true,
    },
  });

  await prisma.category.upsert({
    where: { code: 'ACCESSORY1' },
    update: {},
    create: {
      code: 'ACCESSORY1',
      name: 'Accessories',
      description: 'Aksesoris handphone dan laptop',
      isActive: true,
    },
  });

  // IGDERP seeder update 2026-12-02: sparepart sub-categories (skip existing)
  const extraCategories = [
    { code: 'BACKCOVER1', name: 'BACK COVER', description: 'Back cover / housing' },
    { code: 'BATERAI001', name: 'BATERAI', description: 'Baterai handphone dan laptop' },
    { code: 'BUZZER0001', name: 'BUZZER', description: 'Buzzer / speaker sparepart' },
    { code: 'LCDTS00001', name: 'LCD+TS', description: 'LCD + touchscreen' },
    { code: 'TOOLS00001', name: 'TOOLS', description: 'Tools / alat servis' },
  ];
  for (const c of extraCategories) {
    await prisma.category.upsert({
      where: { code: c.code },
      update: {},
      create: { code: c.code, name: c.name, description: c.description, isActive: true },
    });
  }

  // 6. Create Brands
  console.log('🏷️ Creating brands...');
  await prisma.brand.upsert({
    where: { code: 'SAMSUNG001' },
    update: {},
    create: {
      code: 'SAMSUNG001',
      name: 'Samsung',
      description: 'Samsung Electronics',
      isActive: true,
    },
  });

  await prisma.brand.upsert({
    where: { code: 'APPLE00001' },
    update: {},
    create: {
      code: 'APPLE00001',
      name: 'Apple',
      description: 'Apple Inc.',
      isActive: true,
    },
  });

  await prisma.brand.upsert({
    where: { code: 'ASUS000001' },
    update: {},
    create: {
      code: 'ASUS000001',
      name: 'ASUS',
      description: 'ASUS Computer',
      isActive: true,
    },
  });

  await prisma.brand.upsert({
    where: { code: 'GENERIC001' },
    update: {},
    create: {
      code: 'GENERIC001',
      name: 'Generic',
      description: 'Brand generic untuk sparepart dan accessories',
      isActive: true,
    },
  });

  await prisma.brand.upsert({
    where: { code: 'XIAOMI0001' },
    update: {},
    create: {
      code: 'XIAOMI0001',
      name: 'Xiaomi',
      description: 'Xiaomi Electronics',
      isActive: true,
    },
  });

  // IGDERP seeder update 2026-12-02: sparepart/accessory brands (dedupe ODM/BP, skip existing)
  const extraBrands = [
    { code: 'ESSAGER001', name: 'ESSAGER' },
    { code: 'ODM0000001', name: 'ODM' },
    { code: 'TITON00001', name: 'TITON' },
    { code: 'BP00000001', name: 'BP' },
    { code: 'BT00000001', name: 'BT' },
    { code: 'HCB0000001', name: 'HCB' },
    { code: '100A000001', name: '100A' },
    { code: 'ROBOT00001', name: 'ROBOT' },
    { code: 'BASEUS0001', name: 'BASEUS' },
    { code: 'UGREEN0001', name: 'UGREEN' },
    { code: 'OG00000001', name: 'OG' },
    { code: 'MEETOO0001', name: 'MEETOO' },
    { code: 'ZHANLIDA01', name: 'ZHANLIDA' },
    { code: 'GVM0000001', name: 'GVM' },
    { code: 'RELIFE0001', name: 'RELIFE' },
  ];
  for (const b of extraBrands) {
    await prisma.brand.upsert({
      where: { code: b.code },
      update: {},
      create: { code: b.code, name: b.name, description: b.name, isActive: true },
    });
  }

  // 7. Create Units
  console.log('📦 Creating units...');
  await prisma.unit.upsert({
    where: { code: 'PCS0000001' },
    update: {},
    create: { code: 'PCS0000001', name: 'pcs', isActive: true },
  });
  await prisma.unit.upsert({
    where: { code: 'SERVICE001' },
    update: {},
    create: { code: 'SERVICE001', name: 'service', isActive: true },
  });

  // 7. Products — removed 2026-12-02 (master catalog managed elsewhere, not seeded).

  // 9. Create Customer Tiers
  console.log('👥 Creating customer tiers...');
  await prisma.customerTier.upsert({
    where: { code: 'REGULAR' },
    update: {},
    create: {
      code: 'REGULAR',
      name: 'Regular',
      description: 'Pelanggan regular',
      discountPercentage: 0,
      creditLimit: 0,
      isActive: true,
    },
  });

  await prisma.customerTier.upsert({
    where: { code: 'SILVER' },
    update: {},
    create: {
      code: 'SILVER',
      name: 'Silver',
      description: 'Pelanggan silver',
      discountPercentage: 5,
      creditLimit: 5000000,
      isActive: true,
    },
  });

  await prisma.customerTier.upsert({
    where: { code: 'GOLD' },
    update: {},
    create: {
      code: 'GOLD',
      name: 'Gold',
      description: 'Pelanggan gold',
      discountPercentage: 10,
      creditLimit: 10000000,
      isActive: true,
    },
  });

  await prisma.customerTier.upsert({
    where: { code: 'PLATINUM' },
    update: {},
    create: {
      code: 'PLATINUM',
      name: 'Platinum',
      description: 'Pelanggan platinum',
      discountPercentage: 15,
      creditLimit: 20000000,
      isActive: true,
    },
  });

  // 10-11. Customers + suppliers — removed 2026-12-02 (no customer/supplier seed).

  // 12. Create Service Types
  console.log('🔧 Creating service types...');
  const serviceTypes = [
    {
      code: 'SVC-INTERFACE',
      name: 'Interface',
      description: 'Perbaikan interface dan konektivitas perangkat',
      basePrice: 400000,
      slaHours: 24,
      isActive: true,
    },
    {
      code: 'SVC-HARDWARE',
      name: 'Hardware',
      description: 'Perbaikan komponen hardware perangkat',
      basePrice: 800000,
      slaHours: 48,
      isActive: true,
    },
    {
      code: 'SVC-SOFTWARE',
      name: 'Software',
      description: 'Perbaikan software, install ulang, dan optimasi sistem',
      basePrice: 200000,
      slaHours: 6,
      isActive: true,
    },
  ];

  const createdServiceTypes = [];
  for (const st of serviceTypes) {
    const created = await prisma.serviceType.upsert({
      where: { code: st.code },
      update: {},
      create: st,
    });
    createdServiceTypes.push(created);
  }

  // 13-14. Service orders + sales — removed 2026-12-02 (no transactional seed).

  // 15. Chart of Accounts — removed 2026-12-02 (will be added later).

  // 16. Create Departments — ORG-DEPT-DIV-GRADE (IGDERP-277)
  // 3 roots (level 1): Marketing / Operasional / Support.
  console.log('🏢 Creating departments...');
  const deptByCode = new Map<string, { id: string }>();
  for (const d of ORG_DEPARTMENTS) {
    const saved = await prisma.department.upsert({
      where: { code: d.code },
      update: { name: d.name, level: 1, parentDepartmentId: null, isActive: true },
      create: { code: d.code, name: d.name, level: 1, isActive: true },
    });
    deptByCode.set(d.code, saved);
  }
  console.log('🏗️ Creating divisions...');
  const divByCode = new Map<string, { id: string }>();
  for (const d of ORG_DIVISIONS) {
    const dept = deptByCode.get(d.department)!;
    const saved = await prisma.division.upsert({
      where: { code: d.code },
      update: { name: d.name, departmentId: dept.id, isActive: true },
      create: { code: d.code, name: d.name, departmentId: dept.id, isActive: true },
    });
    divByCode.set(d.code, saved);
  }
  // 16a. Grades + Positions — flat 26 title rows, no grade expansion (IGDERP-277).
  console.log('🏗️ Creating grades, positions...');
  const gradeByCode = new Map<string, { id: string }>();
  for (const g of ORG_GRADES) {
    const saved = await prisma.grade.upsert({
      where: { code: g.code },
      update: { name: g.name, rank: g.rank, isActive: true },
      create: { code: g.code, name: g.name, rank: g.rank, isActive: true },
    });
    gradeByCode.set(g.code, saved);
  }
  let positionCount = 0;
  for (const t of ORG_POSITION_TITLES) {
    const divisionId = t.division ? divByCode.get(t.division)!.id : null;
    const departmentId = t.department ? deptByCode.get(t.department)!.id : null;
    const defaultRoleId = roleByCode.get(t.titleCode)?.id ?? null;
    // Flat titles: one row per title code, no grade (gradeId always null).
    await prisma.position.upsert({
      where: { code: t.titleCode },
      update: {
        name: t.name, rank: t.rank, divisionId, departmentId,
        gradeId: null, defaultRoleId, isActive: true,
      },
      create: {
        code: t.titleCode, name: t.name, rank: t.rank, divisionId, departmentId,
        gradeId: null, defaultRoleId, isActive: true,
      },
    });
    positionCount++;
  }
  console.log(`✅ Positions seeded: ${positionCount} rows`);
  // N+1 wiring (thread 20261125-hierarchy): second pass sets
  // parentPositionId from ORG_POSITION_TITLES.parentTitleCode.
  for (const t of ORG_POSITION_TITLES) {
    const parentCode = t.parentTitleCode ?? null;
    let parentId: string | null = null;
    if (parentCode) {
      const parentRow = await prisma.position.findFirst({
        where: { code: parentCode, isActive: true },
      });
      if (!parentRow) throw new Error(`N+1 seed: parent title ${parentCode} has no position row`);
      parentId = parentRow.id;
    }
    await prisma.position.update({
      where: { code: t.titleCode },
      data: { parentPositionId: parentId },
    });
  }
  console.log('✅ N+1 chain wired (flat titles, no grades)');
  // 16b. HR master data — IGDERP-261 (7-Nov agreed rules; nominal HR fills denda amounts)
  console.log('📋 Creating HR master data...');
  const leaveTypes = [
    { code: 'CUTI-TAHUNAN', name: 'Cuti Tahunan', isPaid: true, quotaDays: 12, maxApplyDelayDays: null, maxRequestsPerMonth: null, requiresAttachment: false },
    { code: 'SAKIT', name: 'Sakit', description: 'Max pengajuan hari H, sebulan 1x', isPaid: true, quotaDays: 12, maxApplyDelayDays: 0, maxRequestsPerMonth: 1, requiresAttachment: true },
    { code: 'DARURAT', name: 'Darurat', isPaid: true, quotaDays: 3, maxApplyDelayDays: null, maxRequestsPerMonth: null, requiresAttachment: true },
    { code: 'TANPA-GAJI', name: 'Tanpa Gaji', isPaid: false, quotaDays: 0, maxApplyDelayDays: null, maxRequestsPerMonth: null, requiresAttachment: false },
  ];
  for (const lt of leaveTypes) {
    await prisma.leaveType.upsert({ where: { code: lt.code }, update: { ...lt, isActive: true }, create: lt });
  }
  const penaltyTypes = [
    { code: 'DENDA-TERLAMBAT', name: 'Denda Terlambat', calculation: 'fixed', defaultAmount: 0, priority: 5, approverRole: 'HS' },
    { code: 'DENDA-LEBIH-LIBUR', name: 'Denda Lebih Libur', description: 'Kalah vs alpha (nominal tertinggi menang)', calculation: 'fixed', defaultAmount: 0, priority: 4, approverRole: 'HS', linksHolidayWork: true },
    { code: 'DENDA-ALPHA', name: 'Denda Alpha / Tanpa Keterangan', description: 'Menang vs lebih-libur (priority tertinggi)', calculation: 'fixed', defaultAmount: 0, priority: 10, approverRole: 'HS' },
    { code: 'DENDA-PULANG-CEPAT', name: 'Denda Pulang Cepat', description: 'Tier 25-100% dari nominal layer organisasi', calculation: 'percent-tier', defaultAmount: 0, tiers: [{ min: 25, max: 100 }], priority: 5, approverRole: 'HS' },
    { code: 'DENDA-KELALAIAN', name: 'Denda Kelalaian', description: 'Nominal flexible', calculation: 'flexible', defaultAmount: 0, priority: 3, approverRole: 'HS' },
    { code: 'DENDA-INDISIPLINER', name: 'Denda Indisipliner', calculation: 'flexible', defaultAmount: 0, priority: 6, approverRole: 'HS' },
  ];
  for (const pt of penaltyTypes) {
    await prisma.penaltyType.upsert({ where: { code: pt.code }, update: { ...pt, isActive: true }, create: pt as any });
  }
  // 16b2. Payroll component master — IGDERP-284 (thread 20261120).
  // Non-denda income/deduction backing the create-period checklist + template
  // columns. Source: Format_HR_ORBIT.xlsx Payroll sheet formulas-as-text.
  // Evidence (Payroll sheet): kolom U TUNJ-JABATAN diisi manual per baris;
  // ladder nested-IF justru menggerakkan kolom AN (KPI AMOUNT). Jadi jabatan
  // = manual, tiers dikosongkan (tetap didukung untuk master custom).
  console.log('💰 Creating payroll component master...');
  const payrollComponents = [
    { code: 'GAJI-POKOK', name: 'Gaji Pokok', category: 'earning', source: 'manual', description: 'Prefill kontrak basicSalary', sortOrder: 10 },
    { code: 'TOTAL-GAJI-HARIAN', name: 'Total Gaji Harian', category: 'earning', source: 'computed', description: 'Gaji harian x jumlah kehadiran', sortOrder: 20 },
    { code: 'TUNJ-MASA-KERJA', name: 'Tunjangan Masa Kerja', category: 'earning', source: 'computed', description: 'Tenure DATEDIF', sortOrder: 30 },
    { code: 'SELISIH', name: 'Selisih', category: 'earning', source: 'manual', description: 'Manual HR', sortOrder: 40 },
    { code: 'TUNJ-JABATAN', name: 'Tunjangan Jabatan', category: 'earning', source: 'manual', description: 'Manual HR (nilai per karyawan)', tiers: null, sortOrder: 50 },
    { code: 'TUNJ-KELUARGA', name: 'Tunjangan Keluarga', category: 'earning', source: 'computed', description: 'SWITCH status keluarga', sortOrder: 60 },
    { code: 'TUNJ-PENDIDIKAN', name: 'Tunjangan Pendidikan', category: 'earning', source: 'computed', description: 'SWITCH pendidikan', sortOrder: 70 },
    { code: 'TRANSPORTASI', name: 'Transportasi', category: 'earning', source: 'fixed', description: 'Nominal tetap HR', defaultAmount: 0, sortOrder: 80 },
    { code: 'NOMINAL-LEMBUR', name: 'Nominal Lembur', category: 'earning', source: 'computed', description: 'Jam x 15.000', sortOrder: 90 },
    { code: 'TOTAL-KPI', name: 'Total KPI', category: 'earning', source: 'computed', description: 'Tunjangan x nilai KPI (selalu ada)', sortOrder: 100 },
    { code: 'KEKURANGAN-BLN-LALU', name: 'Kekurangan Bulan Lalu', category: 'earning', source: 'manual', description: 'Manual HR', sortOrder: 110 },
    { code: 'NOMINAL-TFS', name: 'Nominal T/F/S (Terlambat)', category: 'deduction', source: 'computed', description: 'Links DENDA-TERLAMBAT, 15.000/hari', sortOrder: 120 },
    { code: 'NOMINAL-BA', name: 'Nominal B/A (Bentrok/Alpha)', category: 'deduction', source: 'computed', description: 'Links DENDA-ALPHA, 100.000/hari', sortOrder: 130 },
    { code: 'NOMINAL-LBL-LIBUR', name: 'Nominal Lebih Libur', category: 'deduction', source: 'computed', description: '60.000/hari', sortOrder: 140 },
    { code: 'NOMINAL-PLG-CEPAT', name: 'Nominal Pulang Cepat', category: 'deduction', source: 'computed', description: '40.000 x 0.25', sortOrder: 150 },
    { code: 'KELALAIAN', name: 'Kelalaian', category: 'deduction', source: 'manual', description: 'Manual HR, prefill gaji/30x3', sortOrder: 160 },
    { code: 'PENYESUAIAN', name: 'Penyesuaian / Gaji Ditahan', category: 'deduction', source: 'manual', description: 'Manual HR', sortOrder: 170 },
    { code: 'BPJS-KESEHATAN', name: 'BPJS Kesehatan', category: 'deduction', source: 'fixed', description: 'Dormant di file sumber', defaultAmount: 0, sortOrder: 180, isActive: false },
    { code: 'BPJS-JKK', name: 'BPJS JKK', category: 'deduction', source: 'fixed', description: 'Dormant di file sumber', defaultAmount: 0, sortOrder: 190, isActive: false },
    { code: 'BPJS-JHT', name: 'BPJS JHT', category: 'deduction', source: 'fixed', description: 'Dormant di file sumber', defaultAmount: 0, sortOrder: 200, isActive: false },
    { code: 'BPJS-JKM', name: 'BPJS JKM', category: 'deduction', source: 'fixed', description: 'Dormant di file sumber', defaultAmount: 0, sortOrder: 210, isActive: false },
    { code: 'BPJS-JP', name: 'BPJS JP', category: 'deduction', source: 'fixed', description: 'Dormant di file sumber', defaultAmount: 0, sortOrder: 220, isActive: false },
  ];
  for (const pc of payrollComponents) {
    const { isActive, ...rest } = pc as any;
    await (prisma as any).payrollComponentMaster.upsert({
      where: { code: pc.code },
      update: { ...rest, isActive: isActive ?? true },
      create: { ...rest, isActive: isActive ?? true },
    });
  }
  // 16c. Working locations (IGDERP-270) — HQ + one row per branch,
  // each branch row linked via branchId. HQ-like sites live here, never
  // as branches, so outlet dropdowns stay pure.
  console.log('📍 Creating working locations...');
  await prisma.workingLocation.upsert({
    where: { code: 'HQ-JBR' },
    update: { name: 'HQ Jember', address: 'Jl. Sudirman No. 123, Jember', latitude: -8.1845, longitude: 113.6687, radiusM: 100, branchId: null, isActive: true },
    create: { code: 'HQ-JBR', name: 'HQ Jember', address: 'Jl. Sudirman No. 123, Jember', latitude: -8.1845, longitude: 113.6687, radiusM: 100, isActive: true },
  });
  const branchLocations = [
    { code: 'WL-JBR', name: 'IGD Jember', address: 'Jl. Sudirman No. 123', branchId: branch1.id },
    { code: 'WL-KLS', name: 'IGD Kalisat', address: 'Jl. PB. Sudirman No. 2, Kalisat', branchId: branch2.id },
    { code: 'WL-ISA', name: 'iSaid Jember', address: 'Jl. Imam Bonjol No. 10, Jember', branchId: branch3.id },
  ];
  for (const wl of branchLocations) {
    await prisma.workingLocation.upsert({
      where: { code: wl.code },
      update: { name: wl.name, address: wl.address, branchId: wl.branchId, radiusM: 100, isActive: true },
      create: { code: wl.code, name: wl.name, address: wl.address, branchId: wl.branchId, radiusM: 100, isActive: true },
    });
  }
  // Service returns — removed 2026-12-02 (no transactional seed).

  // ============================================
  // SERVICE CHECKPOINTS (Kelengkapan)
  // ============================================
  console.log('☑️ Creating service checkpoints (Kelengkapan)...');

  const defaultCheckpoints = [
    'Slot SIM',
    'Speaker Atas',
    'Tombol',
    'Back casing',
    'SIM',
    'Memory Card',
    'LCD',
    'Kamera',
    'Mic Speaker',
    'Buzzer',
  ];

  for (let i = 0; i < defaultCheckpoints.length; i++) {
    const name = defaultCheckpoints[i];
    const existing = await prisma.serviceCheckpoint.findFirst({
      where: { name },
    });
    if (!existing) {
      await prisma.serviceCheckpoint.create({
        data: {
          name,
          isActive: true,
          sortOrder: i,
        },
      });
    }
  }

  console.log('✅ Service checkpoints created');

  // IGDERP-169: device type master (strict source for intake — codes stay stable)
  console.log('📱 Creating device types...');
  const defaultDeviceTypes = [
    { code: 'handphone', name: 'Handphone', sortOrder: 0 },
    { code: 'tablet', name: 'Tablet', sortOrder: 1 },
    { code: 'laptop', name: 'Laptop', sortOrder: 2 },
    { code: 'smartwatch', name: 'Smartwatch', sortOrder: 3 },
  ];
  for (const dt of defaultDeviceTypes) {
    const existing = await prisma.deviceType.findFirst({ where: { code: dt.code } });
    if (!existing) {
      await prisma.deviceType.create({ data: { ...dt, isActive: true } });
    }
  }
  console.log('✅ Device types created');

  console.log('✅ Database seed completed!');
  console.log('✅ Database seed completed!');
  console.log('\n📋 Seed accounts (ORG-REAL, empty-first):');
  console.log('  👑 Super Administrator : superadmin@igdgroup.com / SuperAdmin@1234');
  console.log('  👑 Owner               : owner@igdgroup.com / Owner@1234');
}

main()
  .catch((e) => {
    console.error('❌ Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

