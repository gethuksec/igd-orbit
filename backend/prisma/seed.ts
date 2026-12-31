import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { ROLE_TREE, ORG_DEPARTMENTS } from './org-tree';
import {
  ORG_DIVISIONS,
  ORG_GRADES,
  ORG_POSITION_TITLES,
} from './org-structure';
import {
  COA_CHART,
  LEGACY_COA_CODES,
  DEFAULT_GLOBAL_COA_MAPPINGS,
  DEFAULT_BRANCH_COA_MAPPINGS,
} from '../src/modules/finance/constants/coa-chart.constant';
import { seedWilayah } from './seeds/wilayah.seed';

const prisma = new PrismaClient();

// 15. Chart of Accounts — COA_IGD_Group (2026-12-07). Single source of truth
// lives in src/modules/finance/constants/coa-chart.constant.ts.

async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

// Match branches.service.ts intake identity format exactly.
function slugifyBranchName(name: string): string {
  const base = (name || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return base || 'outlet';
}

function shortToken(): string {
  const n = randomBytes(4).readUInt32BE(0) % 36 ** 4;
  return n.toString(36).padStart(4, '0');
}

function generateIntakeToken(): string {
  return randomBytes(24).toString('hex');
}

async function generateUniqueIntakeToken(maxAttempts = 10): Promise<string> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const intakeToken = generateIntakeToken();
    const existing = await prisma.branch.findFirst({ where: { intakeToken, deletedAt: null } });
    if (!existing) return intakeToken;
  }
  throw new Error('Failed to generate unique intake token after multiple attempts');
}

async function generateUniqueIntakeSlug(name: string, maxAttempts = 10): Promise<string> {
  const base = slugifyBranchName(name);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const intakeSlug = `${base}-${shortToken()}`;
    const existing = await prisma.branch.findFirst({ where: { intakeSlug, deletedAt: null } });
    if (!existing) return intakeSlug;
  }
  throw new Error('Failed to generate unique intake slug after multiple attempts');
}

async function ensureBranchIntakeIdentity(branchId: string): Promise<void> {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, name: true, intakeToken: true, intakeSlug: true },
  });
  if (!branch) return;
  const data: { intakeToken?: string; intakeSlug?: string } = {};
  if (!branch.intakeToken) data.intakeToken = await generateUniqueIntakeToken();
  if (!branch.intakeSlug) data.intakeSlug = await generateUniqueIntakeSlug(branch.name);
  if (Object.keys(data).length > 0) {
    await prisma.branch.update({ where: { id: branch.id }, data });
  }
}

async function main() {
  console.log('🌱 Starting database seed...');

  // Hash passwords based on tier/level
  // Tier 1 (Highest): Owner
  const tier1Password = await hashPassword('Owner@1234');

  // 1. Create Branches
  console.log('📦 Creating branches...');
  const branch1Intake = {
    intakeToken: await generateUniqueIntakeToken(),
    intakeSlug: await generateUniqueIntakeSlug('IGD Jember'),
  };
  const branch1Existing = await prisma.branch.findFirst({
    where: { code: 'BR-001', deletedAt: null },
  });
  const branch1 = branch1Existing
    ? await prisma.branch.update({
        where: { id: branch1Existing.id },
        data: {
          name: 'IGD Jember',
          phone: '0331-123456',
          email: 'jember.pusat@igdgroup.com',
          address: 'Jl. Sudirman No. 123',
          city: 'Jember',
          province: 'Jawa Timur',
          isActive: true,
        },
      })
    : await prisma.branch.create({
        data: {
          code: 'BR-001',
          name: 'IGD Jember',
          phone: '0331-123456',
          email: 'jember.pusat@igdgroup.com',
          address: 'Jl. Sudirman No. 123',
          city: 'Jember',
          province: 'Jawa Timur',
          isActive: true,
          ...branch1Intake,
        },
      });

  const branch2Intake = {
    intakeToken: await generateUniqueIntakeToken(),
    intakeSlug: await generateUniqueIntakeSlug('IGD Kalisat'),
  };
  const branch2Existing = await prisma.branch.findFirst({
    where: { code: 'BR-002', deletedAt: null },
  });
  const branch2 = branch2Existing
    ? await prisma.branch.update({
        where: { id: branch2Existing.id },
        data: {
          name: 'IGD Kalisat',
          phone: '0331-234567',
          email: 'jember.kalisat@igdgroup.com',
          address: 'Jl. PB. Sudirman No. 2, Kalisat',
          city: 'Jember',
          province: 'Jawa Timur',
          isActive: true,
        },
      })
    : await prisma.branch.create({
        data: {
          code: 'BR-002',
          name: 'IGD Kalisat',
          phone: '0331-234567',
          email: 'jember.kalisat@igdgroup.com',
          address: 'Jl. PB. Sudirman No. 2, Kalisat',
          city: 'Jember',
          province: 'Jawa Timur',
          isActive: true,
          ...branch2Intake,
        },
      });

  const branch3Intake = {
    intakeToken: await generateUniqueIntakeToken(),
    intakeSlug: await generateUniqueIntakeSlug('iSaid Jember'),
  };
  const branch3Existing = await prisma.branch.findFirst({
    where: { code: 'BR-003', deletedAt: null },
  });
  const branch3 = branch3Existing
    ? await prisma.branch.update({
        where: { id: branch3Existing.id },
        data: {
          name: 'iSaid Jember',
          phone: '0331-345678',
          email: 'jember.isaid@igdgroup.com',
          address: 'Jl. Imam Bonjol No. 10, Jember',
          city: 'Jember',
          province: 'Jawa Timur',
          isActive: true,
        },
      })
    : await prisma.branch.create({
        data: {
          code: 'BR-003',
          name: 'iSaid Jember',
          phone: '0331-345678',
          email: 'jember.isaid@igdgroup.com',
          address: 'Jl. Imam Bonjol No. 10, Jember',
          city: 'Jember',
          province: 'Jawa Timur',
          isActive: true,
          ...branch3Intake,
        },
      });

  // Backfill only missing intake identity fields on existing seeded SALES branches.
  for (const branch of [branch1, branch2, branch3]) {
    await ensureBranchIntakeIdentity(branch.id);
  }

  // 1b. Warehouses — each branch gets SPAREPART + SALES + BAD (OUTLET scope, linked),
  // plus SYSTEM central-good / central-bad / central-marketplace (no outlet).
  // 05 Dec S13 locked: outlet 3 gudang (sparepart, sales, bad stock).
  // Legacy WH-*-GOOD rows are kept untouched (migration-safe, old DBs keep working);
  // new code resolves -SLS (sales) / -SPR (sparepart) first, legacy -GOOD as fallback.
  console.log('🏭 Creating warehouses...');
  const outletWarehouses = [
    { code: 'WH-JBR-GOOD', name: 'Gudang Baik - IGD Jember', city: 'Jember', address: 'Jl. Sudirman No. 123', phone: '0331-123456', email: 'jember.pusat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch1.id },
    { code: 'WH-JBR-SPR', name: 'Gudang Sparepart - IGD Jember', city: 'Jember', address: 'Jl. Sudirman No. 123', phone: '0331-123456', email: 'jember.pusat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch1.id },
    { code: 'WH-JBR-SLS', name: 'Gudang Sales - IGD Jember', city: 'Jember', address: 'Jl. Sudirman No. 123', phone: '0331-123456', email: 'jember.pusat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch1.id },
    { code: 'WH-JBR-BAD', name: 'Gudang Rusak - IGD Jember', city: 'Jember', address: 'Jl. Sudirman No. 123', phone: '0331-123456', email: 'jember.pusat@igdgroup.com', type: 'BAD', scope: 'OUTLET', outletId: branch1.id },
    { code: 'WH-KLS-GOOD', name: 'Gudang Baik - IGD Kalisat', city: 'Jember', address: 'Jl. PB. Sudirman No. 2, Kalisat', phone: '0331-234567', email: 'jember.kalisat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch2.id },
    { code: 'WH-KLS-SPR', name: 'Gudang Sparepart - IGD Kalisat', city: 'Jember', address: 'Jl. PB. Sudirman No. 2, Kalisat', phone: '0331-234567', email: 'jember.kalisat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch2.id },
    { code: 'WH-KLS-SLS', name: 'Gudang Sales - IGD Kalisat', city: 'Jember', address: 'Jl. PB. Sudirman No. 2, Kalisat', phone: '0331-234567', email: 'jember.kalisat@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch2.id },
    { code: 'WH-KLS-BAD', name: 'Gudang Rusak - IGD Kalisat', city: 'Jember', address: 'Jl. PB. Sudirman No. 2, Kalisat', phone: '0331-234567', email: 'jember.kalisat@igdgroup.com', type: 'BAD', scope: 'OUTLET', outletId: branch2.id },
    { code: 'WH-ISA-GOOD', name: 'Gudang Baik - iSaid Jember', city: 'Jember', address: 'Jl. Imam Bonjol No. 10, Jember', phone: '0331-345678', email: 'jember.isaid@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch3.id },
    { code: 'WH-ISA-SPR', name: 'Gudang Sparepart - iSaid Jember', city: 'Jember', address: 'Jl. Imam Bonjol No. 10, Jember', phone: '0331-345678', email: 'jember.isaid@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch3.id },
    { code: 'WH-ISA-SLS', name: 'Gudang Sales - iSaid Jember', city: 'Jember', address: 'Jl. Imam Bonjol No. 10, Jember', phone: '0331-345678', email: 'jember.isaid@igdgroup.com', type: 'GOOD', scope: 'OUTLET', outletId: branch3.id },
    { code: 'WH-ISA-BAD', name: 'Gudang Rusak - iSaid Jember', city: 'Jember', address: 'Jl. Imam Bonjol No. 10, Jember', phone: '0331-345678', email: 'jember.isaid@igdgroup.com', type: 'BAD', scope: 'OUTLET', outletId: branch3.id },
  ];
  for (const w of outletWarehouses) {
    const existing = await prisma.warehouse.findFirst({
      where: { code: w.code, deletedAt: null },
    });
    if (existing) {
      await prisma.warehouse.update({
        where: { id: existing.id },
        data: { name: w.name, city: w.city, address: w.address, phone: w.phone, email: w.email, type: w.type, scope: w.scope, outletId: w.outletId, isActive: true },
      });
    } else {
      await prisma.warehouse.create({
        data: { code: w.code, name: w.name, city: w.city, address: w.address, phone: w.phone, email: w.email, type: w.type, scope: w.scope, outletId: w.outletId, isActive: true },
      });
    }
  }
  const systemWarehouses = [
    { code: 'CENTRAL-GOOD', name: 'Central Good Stock', type: 'GOOD', isMarketplace: false },
    { code: 'CENTRAL-BAD', name: 'Central Bad Stock', type: 'BAD', isMarketplace: false },
    // IGDERP-340: dedicated marketplace warehouse (SYSTEM, single active).
    { code: 'CENTRAL-MP', name: 'Central Marketplace Stock', type: 'GOOD', isMarketplace: true },
  ];
  for (const w of systemWarehouses) {
    const existing = await prisma.warehouse.findFirst({
      where: { code: w.code, deletedAt: null },
    });
    if (existing) {
      await prisma.warehouse.update({
        where: { id: existing.id },
        data: { name: w.name, city: 'Jember', type: w.type, scope: 'SYSTEM', outletId: null, isActive: true, isMarketplace: w.isMarketplace },
      });
    } else {
      await prisma.warehouse.create({
        data: { code: w.code, name: w.name, city: 'Jember', type: w.type, scope: 'SYSTEM', outletId: null, isActive: true, isMarketplace: w.isMarketplace },
      });
    }
  }

  // 2. Create Roles — ORG-REAL tree (IGDERP-237, chart locked 2026-11-04)
  // L0 SUPERADMIN (system) > L1 OWNER > L2 MU > L3 MM/MO/MS >
  // L4 SPV-MKT / HS / SPV-SC / SPV-FO / SPV-HRD > L5 AS-SE / AS-SRV > L6 staff (15)
  console.log('👥 Creating roles (ORG-REAL tree)...');
  const roleByCode = new Map<string, { id: string }>();
  for (const r of ROLE_TREE) {
    const existing = await prisma.role.findFirst({
      where: { code: r.code, deletedAt: null },
    });
    const saved = existing
      ? await prisma.role.update({
          where: { id: existing.id },
          data: { name: r.name, description: r.description, level: r.level, isActive: true },
        })
      : await prisma.role.create({
          // IGDERP-383: showOnPos is create-only by design (like isSystemRole) —
          // reseed must never clobber an admin's toggle. Existing rows converge
          // via migration 20261208150000_role_show_on_pos_r383 backfill.
          data: { code: r.code, name: r.name, description: r.description, level: r.level, defaultPermissions: r.permissions, isSystemRole: r.code === 'SUPERADMIN', isActive: true, showOnPos: r.showOnPos ?? false },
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


  // 2.4. Mandatory rules seed (IGDERP-330, locked mock 2026-12-01;
  // IGDERP-334: capabilities model — CR gets 20 ON: everything visible
  // today. OFF: tanggal_jatuh_tempo (never worked) + dead 7
  // (transfer_outlet, pengiriman, info_bahan, simpan_cetak,
  // faktur_manual, duplikasi, tukar_tambah — always disabled).
  // Other roles start empty (= legacy behavior until configured).
  console.log('✅ Seeding mandatory rules (CR/POS)...');
  const crRole = roleByCode.get('CR');
  if (crRole) {
    const posFields = [
      'outlet', 'gudang', 'termin', 'termin_non_tunai', 'tanggal_faktur', 'tanggal_jatuh_tempo',
      'pelanggan', 'transfer_outlet', 'pengiriman', 'sales', 'tipe_pelanggan',
      'daftar_barang', 'jumlah', 'harga', 'diskon', 'info_bahan', 'isi_excel',
      'tambah_baris', 'catatan_internal', 'catatan_struk', 'metode_bayar',
      'simpan_cetak', 'shortcut_f2', 'shortcut_f3', 'shortcut_f5',
      'faktur_manual', 'duplikasi', 'draf', 'tukar_tambah',
    ];
    const offDefaults = new Set([
      'termin_non_tunai',
      'tanggal_jatuh_tempo',
      'transfer_outlet', 'pengiriman', 'info_bahan', 'simpan_cetak',
      'faktur_manual', 'duplikasi', 'tukar_tambah',
    ]);
    const requiredDefaults = new Set(posFields.filter((f) => !offDefaults.has(f)));
    for (const fieldKey of posFields) {
      await prisma.mandatoryRule.upsert({
        where: { roleId_menuKey_fieldKey: { roleId: crRole.id, menuKey: 'pos', fieldKey } },
        update: { isRequired: requiredDefaults.has(fieldKey) },
        create: { roleId: crRole.id, menuKey: 'pos', fieldKey, isRequired: requiredDefaults.has(fieldKey) },
      });
    }
  }

  // 2.4b. IGDERP-387: Tunai system term + default term role matrix.
  // Tunai is immutable (no edit/delete/deactivate) and implicitly allowed to
  // every role. Non-Tunai terms default to AS-SE / AS-SRV / HS.
  console.log('💳 Seeding payment terms (Tunai + role access)...');
  const existingTunai = await prisma.paymentTerm.findFirst({
    where: { code: 'TUNAI', deletedAt: null },
  });
  if (existingTunai) {
    await prisma.paymentTerm.update({
      where: { id: existingTunai.id },
      data: { isSystem: true },
    });
  } else {
    await prisma.paymentTerm.create({
      data: { code: 'TUNAI', name: 'Tunai', days: 0, isActive: true, isSystem: true },
    });
  }
  const termAccessRoles = ['AS-SE', 'AS-SRV', 'HS']
    .map((code) => roleByCode.get(code))
    .filter(Boolean) as Array<{ id: string }>;
  const otherTerms = await prisma.paymentTerm.findMany({
    where: { code: { not: 'TUNAI' }, deletedAt: null },
    select: { id: true },
  });
  for (const termRow of otherTerms) {
    // Never resurrect an access list an admin deliberately cleared.
    const existingAccess = await prisma.paymentTermRole.count({
      where: { paymentTermId: termRow.id },
    });
    if (existingAccess > 0) continue;
    for (const role of termAccessRoles) {
      await prisma.paymentTermRole.create({
        data: { paymentTermId: termRow.id, roleId: role.id },
      });
    }
  }
  console.log('✅ Payment terms seeded (Tunai system + role access)');

  // 2.4c. IGDERP-388: payment method master seed (canonical codes + surface flags).
  // Re-seeds never overwrite admin toggles — only missing rows are created and
  // the cash row is pinned as the immutable system method.
  console.log('💳 Seeding payment methods (canonical + surface toggles)...');
  const paymentMethodSeeds = [
    { code: 'cash', name: 'Tunai', isSystem: true, showInPos: true, showInSr: true, showInService: true, sortOrder: 0 },
    { code: 'transfer', name: 'Transfer', isSystem: false, showInPos: true, showInSr: true, showInService: true, sortOrder: 1 },
    { code: 'e-wallet', name: 'E-Wallet', isSystem: false, showInPos: true, showInSr: false, showInService: true, sortOrder: 2 },
    { code: 'card', name: 'Kartu', isSystem: false, showInPos: true, showInSr: false, showInService: false, sortOrder: 3 },
    { code: 'credit', name: 'Kredit', isSystem: false, showInPos: false, showInSr: false, showInService: false, sortOrder: 4 },
    { code: 'deposit', name: 'Deposit', isSystem: false, showInPos: false, showInSr: false, showInService: false, sortOrder: 5 },
  ];
  for (const seed of paymentMethodSeeds) {
    const existing = await prisma.paymentMethod.findFirst({
      where: { code: seed.code, deletedAt: null },
    });
    if (!existing) {
      await prisma.paymentMethod.create({ data: { ...seed, isActive: true } });
    } else if (seed.isSystem) {
      await prisma.paymentMethod.update({
        where: { id: existing.id },
        data: { isSystem: true },
      });
    }
  }
  console.log('✅ Payment methods seeded (canonical + surface toggles)');

  // 2.5. Module wildcard keys — D1: legacy junction dropped; wildcards now live in defaultPermissions
  console.log('🔐 Applying module wildcard keys to roles...');
  const moduleWildcards = [
    'dashboard.*.view', 'master_data.*.view', 'sales.*.view', 'service.*.view',
    'inventory.*.view', 'finance.*.view', 'hr.*.view', 'purchasing.*.view',
    'report.*.view', 'admin.*.view', 'users.*.view', 'roles.*.view',
  ];
  const moduleAccessByRole: Record<string, string[]> = {
    SUPERADMIN: moduleWildcards,
    OWNER: moduleWildcards,
  };
  for (const [roleCode, keys] of Object.entries(moduleAccessByRole)) {
    const role = await prisma.role.findFirst({ where: { code: roleCode, deletedAt: null } });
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
  };
  for (const [roleCode, keys] of Object.entries(requestApproveByRole)) {
    const role = await prisma.role.findFirst({ where: { code: roleCode, deletedAt: null } });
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
  };
  for (const [roleCode, keys] of Object.entries(rackCapacityByRole)) {
    const role = await prisma.role.findFirst({ where: { code: roleCode, deletedAt: null } });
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
  const existingSuperadmin = await prisma.user.findFirst({
    where: { email: 'superadmin@igdgroup.com', deletedAt: null },
  });
  const superadmin = existingSuperadmin
    ? await prisma.user.update({
        where: { id: existingSuperadmin.id },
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
  const existingOwner = await prisma.user.findFirst({
    where: { email: 'owner@igdgroup.com', deletedAt: null },
  });
  const owner = existingOwner
    ? await prisma.user.update({
        where: { id: existingOwner.id },
        data: {
          passwordHash: tier1Password,
          fullName: 'Budi Santoso',
        },
      })
    : await prisma.user.create({
        data: {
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
  const existingElektronik = await prisma.category.findFirst({
    where: { code: 'ELEC000001', deletedAt: null },
  });
  if (!existingElektronik) {
    await prisma.category.create({
      data: {
        code: 'ELEC000001',
        name: 'Elektronik',
        description: 'Produk elektronik umum',
        isActive: true,
      },
    });
  }

  const existingHandphone = await prisma.category.findFirst({
    where: { code: 'PHONE00001', deletedAt: null },
  });
  if (!existingHandphone) {
    await prisma.category.create({
      data: {
        code: 'PHONE00001',
        name: 'Handphone',
        description: 'Smartphone dan aksesoris',
        isActive: true,
      },
    });
  }

  const existingLaptop = await prisma.category.findFirst({
    where: { code: 'LAPTOP0001', deletedAt: null },
  });
  if (!existingLaptop) {
    await prisma.category.create({
      data: {
        code: 'LAPTOP0001',
        name: 'Laptop',
        description: 'Laptop dan komputer',
        isActive: true,
      },
    });
  }

  const existingSparepart = await prisma.category.findFirst({
    where: { code: 'SPAREPART1', deletedAt: null },
  });
  if (!existingSparepart) {
    await prisma.category.create({
      data: {
        code: 'SPAREPART1',
        name: 'Sparepart',
        description: 'Sparepart untuk perbaikan handphone dan laptop',
        isActive: true,
      },
    });
  }

  const existingAccessory = await prisma.category.findFirst({
    where: { code: 'ACCESSORY1', deletedAt: null },
  });
  if (!existingAccessory) {
    await prisma.category.create({
      data: {
        code: 'ACCESSORY1',
        name: 'Accessories',
        description: 'Aksesoris handphone dan laptop',
        isActive: true,
      },
    });
  }

  // IGDERP seeder update 2026-12-02: sparepart sub-categories (skip existing)
  const extraCategories = [
    { code: 'BACKCOVER1', name: 'BACK COVER', description: 'Back cover / housing' },
    { code: 'BATERAI001', name: 'BATERAI', description: 'Baterai handphone dan laptop' },
    { code: 'BUZZER0001', name: 'BUZZER', description: 'Buzzer / speaker sparepart' },
    { code: 'LCDTS00001', name: 'LCD+TS', description: 'LCD + touchscreen' },
    { code: 'TOOLS00001', name: 'TOOLS', description: 'Tools / alat servis' },
  ];
  for (const c of extraCategories) {
    const existing = await prisma.category.findFirst({
      where: { code: c.code, deletedAt: null },
    });
    if (!existing) {
      await prisma.category.create({
        data: { code: c.code, name: c.name, description: c.description, isActive: true },
      });
    }
  }

  // 6. Create Brands
  console.log('🏷️ Creating brands...');
  const existingSamsung = await prisma.brand.findFirst({
    where: { code: 'SAMSUNG001', deletedAt: null },
  });
  if (!existingSamsung) {
    await prisma.brand.create({
      data: {
        code: 'SAMSUNG001',
        name: 'Samsung',
        description: 'Samsung Electronics',
        isActive: true,
      },
    });
  }

  const existingApple = await prisma.brand.findFirst({
    where: { code: 'APPLE00001', deletedAt: null },
  });
  if (!existingApple) {
    await prisma.brand.create({
      data: {
        code: 'APPLE00001',
        name: 'Apple',
        description: 'Apple Inc.',
        isActive: true,
      },
    });
  }

  const existingAsus = await prisma.brand.findFirst({
    where: { code: 'ASUS000001', deletedAt: null },
  });
  if (!existingAsus) {
    await prisma.brand.create({
      data: {
        code: 'ASUS000001',
        name: 'ASUS',
        description: 'ASUS Computer',
        isActive: true,
      },
    });
  }

  const existingGeneric = await prisma.brand.findFirst({
    where: { code: 'GENERIC001', deletedAt: null },
  });
  if (!existingGeneric) {
    await prisma.brand.create({
      data: {
        code: 'GENERIC001',
        name: 'Generic',
        description: 'Brand generic untuk sparepart dan accessories',
        isActive: true,
      },
    });
  }

  const existingXiaomi = await prisma.brand.findFirst({
    where: { code: 'XIAOMI0001', deletedAt: null },
  });
  if (!existingXiaomi) {
    await prisma.brand.create({
      data: {
        code: 'XIAOMI0001',
        name: 'Xiaomi',
        description: 'Xiaomi Electronics',
        isActive: true,
      },
    });
  }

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
    const existing = await prisma.brand.findFirst({
      where: { code: b.code, deletedAt: null },
    });
    if (!existing) {
      await prisma.brand.create({
        data: { code: b.code, name: b.name, description: b.name, isActive: true },
      });
    }
  }

  // 7. Create Units
  console.log('📦 Creating units...');
  const existingPcs = await prisma.unit.findFirst({
    where: { code: 'PCS0000001', deletedAt: null },
  });
  if (!existingPcs) {
    await prisma.unit.create({
      data: { code: 'PCS0000001', name: 'pcs', isActive: true },
    });
  }
  const existingServiceUnit = await prisma.unit.findFirst({
    where: { code: 'SERVICE001', deletedAt: null },
  });
  if (!existingServiceUnit) {
    await prisma.unit.create({
      data: { code: 'SERVICE001', name: 'service', isActive: true },
    });
  }

  // 7. Products — removed 2026-12-02 (master catalog managed elsewhere, not seeded).

  // 9. Create Customer Tiers — USER is the base rank (level 0); rank = level
  // asc. Regular customers are tiered (R2): USER is their tier row.
  // NOTE (IGDERP-389): code is no longer @unique (partial unique index with
  // WHERE deleted_at IS NULL), so upsert-by-code does not compile — seed via
  // findFirst + create, same create-if-missing semantics; canonical levels
  // are enforced on re-seed (C1).
  console.log('👥 Creating customer tiers...');
  for (const t of [
    { code: 'USER', name: 'User', description: 'Pelanggan biasa', level: 0, creditLimit: 0 },
    { code: 'SILVER', name: 'Silver', description: 'Pelanggan silver', level: 1, creditLimit: 5000000 },
    { code: 'GOLD', name: 'Gold', description: 'Pelanggan gold', level: 2, creditLimit: 10000000 },
    { code: 'PLATINUM', name: 'Platinum', description: 'Pelanggan platinum', level: 3, creditLimit: 20000000 },
  ]) {
    const existing = await prisma.customerTier.findFirst({
      where: { code: t.code, deletedAt: null },
    });
    if (!existing) {
      await prisma.customerTier.create({
        data: { ...t, isActive: true },
      });
    } else if (existing.level !== t.level) {
      await prisma.customerTier.update({
        where: { id: existing.id },
        data: { level: t.level },
      });
    }
  }

  // 10-11. Customers + suppliers — removed 2026-12-02 (no customer/supplier seed).

  // 11b. POS sales channel types (customer_types, POS-only): direct, whatsapp, marketplace.
  console.log('🏷️ Creating customer types (POS channels)...');
  const customerTypes = [
    { code: 'DIRECT', name: 'Direct' },
    { code: 'WHATSAPP', name: 'Whatsapp' },
    { code: 'MARKETPLACE', name: 'Marketplace' },
  ];
  for (const ct of customerTypes) {
    const existing = await prisma.customerType.findFirst({
      where: { code: ct.code, deletedAt: null },
    });
    if (existing) {
      await prisma.customerType.update({
        where: { id: existing.id },
        data: { name: ct.name, isActive: true },
      });
    } else {
      await prisma.customerType.create({
        data: { code: ct.code, name: ct.name, isActive: true },
      });
    }
  }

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
    const existing = await prisma.serviceType.findFirst({
      where: { code: st.code, deletedAt: null },
    });
    const created = existing ?? await prisma.serviceType.create({ data: st });
    createdServiceTypes.push(created);
  }

  // 13-14. Service orders + sales — removed 2026-12-02 (no transactional seed).

  // 15. Chart of Accounts — COA_IGD_Group (2026-12-07).
  console.log('📒 Seeding chart of accounts...');
  const coaByCode = new Map<string, { id: string }>();
  for (const a of COA_CHART) {
    const saved = await prisma.chartOfAccount.upsert({
      where: { code: a.code },
      update: {
        name: a.name,
        accountType: a.accountType,
        accountSubType: a.accountSubType ?? null,
        isHeader: a.isHeader,
        description: a.description ?? null,
        isActive: true,
        parentId: null,
      },
      create: {
        code: a.code,
        name: a.name,
        accountType: a.accountType,
        accountSubType: a.accountSubType ?? null,
        isHeader: a.isHeader,
        description: a.description ?? null,
        isActive: true,
      },
    });
    coaByCode.set(a.code, saved);
  }
  // Second pass: wire parents by code (chart is ordered parents-first).
  for (const a of COA_CHART) {
    if (!a.parentCode) continue;
    const parent = coaByCode.get(a.parentCode);
    if (!parent) {
      console.warn(`⚠️ CoA parent ${a.parentCode} not found for ${a.code}`);
      continue;
    }
    await prisma.chartOfAccount.update({
      where: { code: a.code },
      data: { parentId: parent.id },
    });
  }
  // Retire legacy chart rows (never delete — posted journals reference them).
  const retired = await prisma.chartOfAccount.updateMany({
    where: { code: { in: LEGACY_COA_CODES }, isActive: true },
    data: { isActive: false },
  });
  console.log(`✅ Chart of accounts seeded: ${coaByCode.size} rows, ${retired.count} legacy rows retired`);

  // 15b. CoA mappings — 22 global defaults + 5 defaults per branch.
  // Re-seed updates labels/module/description/allowed types but NEVER
  // overwrites coaId (admin-configured accounts survive re-seeds).
  console.log('🔗 Seeding CoA mappings...');
  const branchByCode = new Map<string, { id: string }>([
    ['BR-001', branch1],
    ['BR-002', branch2],
    ['BR-003', branch3],
  ]);
  const mappingSeeds: Array<{
    scopeKey: string;
    branchId: string | null;
    def: (typeof DEFAULT_GLOBAL_COA_MAPPINGS)[number];
  }> = DEFAULT_GLOBAL_COA_MAPPINGS.map((def) => ({
    scopeKey: 'GLOBAL',
    branchId: null,
    def,
  }));
  for (const [branchCode, defs] of Object.entries(DEFAULT_BRANCH_COA_MAPPINGS)) {
    const branch = branchByCode.get(branchCode);
    if (!branch) continue;
    for (const def of defs) {
      mappingSeeds.push({ scopeKey: branch.id, branchId: branch.id, def });
    }
  }
  let mappingCount = 0;
  for (const { scopeKey, branchId, def } of mappingSeeds) {
    const coa = coaByCode.get(def.coaCode);
    if (!coa) {
      console.warn(`⚠️ CoA mapping ${def.mappingKey} default code ${def.coaCode} not found`);
      continue;
    }
    await prisma.coaMapping.upsert({
      where: {
        mappingKey_scopeKey: { mappingKey: def.mappingKey, scopeKey },
      },
      update: {
        label: def.label,
        module: def.module,
        description: def.description ?? null,
        allowedAccountTypes: def.allowedAccountTypes,
        isSystem: true,
      },
      create: {
        mappingKey: def.mappingKey,
        scopeKey,
        module: def.module,
        label: def.label,
        description: def.description ?? null,
        branchId,
        coaId: coa.id,
        allowedAccountTypes: def.allowedAccountTypes,
        isSystem: true,
      },
    });
    mappingCount++;
  }
  console.log(`✅ CoA mappings seeded: ${mappingCount} rows`);

  // 16. Create Departments — ORG-DEPT-DIV-GRADE (IGDERP-277)
  // 3 roots (level 1): Marketing / Operasional / Support.
  console.log('🏢 Creating departments...');
  const deptByCode = new Map<string, { id: string }>();
  for (const d of ORG_DEPARTMENTS) {
    const existing = await prisma.department.findFirst({
      where: { code: d.code, deletedAt: null },
    });
    const saved = existing
      ? await prisma.department.update({
          where: { id: existing.id },
          data: { name: d.name, level: 1, parentDepartmentId: null, isActive: true },
        })
      : await prisma.department.create({
          data: { code: d.code, name: d.name, level: 1, isActive: true },
        });
    deptByCode.set(d.code, saved);
  }
  console.log('🏗️ Creating divisions...');
  const divByCode = new Map<string, { id: string }>();
  for (const d of ORG_DIVISIONS) {
    const dept = deptByCode.get(d.department)!;
    const existing = await prisma.division.findFirst({
      where: { code: d.code, deletedAt: null },
    });
    const saved = existing
      ? await prisma.division.update({
          where: { id: existing.id },
          data: { name: d.name, departmentId: dept.id, isActive: true },
        })
      : await prisma.division.create({
          data: { code: d.code, name: d.name, departmentId: dept.id, isActive: true },
        });
    divByCode.set(d.code, saved);
  }
  // 16a. Grades + Positions — one row per title + position_grades pivot
  // (IGDERP-380). Staff titles link G1-G6, L0-L5 link G1 only.
  console.log('🏗️ Creating grades, positions...');
  const gradeByCode = new Map<string, { id: string }>();
  for (const g of ORG_GRADES) {
    const existing = await prisma.grade.findFirst({
      where: { code: g.code, deletedAt: null },
    });
    const saved = existing
      ? await prisma.grade.update({
          where: { id: existing.id },
          data: { name: g.name, rank: g.rank, isActive: true },
        })
      : await prisma.grade.create({
          data: { code: g.code, name: g.name, rank: g.rank, isActive: true },
        });
    gradeByCode.set(g.code, saved);
  }
  const STAFF_RANK_SEED = 6;
  // IGDERP-393: jabatan picker-eligibility defaults (client Q2; admin can retick).
  // PoS Sales = CS-side chain + store leadership + SE; SR Recipient = same + SE.
  const POS_PICKER_CODES = new Set([
    'CS', 'CR', 'FL', 'SE', 'HS', 'AS-SE', 'AS-SRV',
    'SPV-MKT', 'SPV-SC', 'SPV-FO', 'SPV-HRD',
    'MU', 'MM', 'MO', 'MS',
  ]);
  const SR_PICKER_CODES = new Set([...POS_PICKER_CODES, 'SE']);
  let positionCount = 0;
  const positionByCode = new Map<string, { id: string }>();
  for (const t of ORG_POSITION_TITLES) {
    const divisionId = t.division ? divByCode.get(t.division)!.id : null;
    const departmentId = t.department ? deptByCode.get(t.department)!.id : null;
    const defaultRoleId = roleByCode.get(t.titleCode)?.id ?? null;
    const pickerFlags = {
      showOnPosPicker: POS_PICKER_CODES.has(t.titleCode),
      showOnSrPicker: SR_PICKER_CODES.has(t.titleCode),
      showOnTechnicianPicker: t.titleCode === 'TC' || t.name.toLowerCase().includes('teknisi'),
      showOnStockRequestPicker: ['ASA', 'CS', 'CSO', 'SE'].includes(t.titleCode),
    };
    const existing = await prisma.position.findFirst({
      where: { code: t.titleCode, deletedAt: null },
    });
    const saved = existing
      ? await prisma.position.update({
          where: { id: existing.id },
          data: {
            name: t.name, rank: t.rank, divisionId, departmentId,
            defaultRoleId, isActive: true,
            // NOTE: picker flags intentionally NOT in update — admin reticks
            // in Position master must survive re-seeds; defaults apply on create.
          },
        })
      : await prisma.position.create({
          data: {
            code: t.titleCode, name: t.name, rank: t.rank, divisionId, departmentId,
            defaultRoleId, isActive: true,
            ...pickerFlags,
          },
        });
    positionByCode.set(t.titleCode, saved);
    // Allowed rungs: staff G1-G6, non-staff G1 only.
    const rungCodes = t.rank === STAFF_RANK_SEED
      ? ORG_GRADES.map((g) => g.code)
      : ['G1'];
    for (const rung of rungCodes) {
      await prisma.positionGrade.upsert({
        where: { positionId_gradeId: { positionId: saved.id, gradeId: gradeByCode.get(rung)!.id } },
        update: { isActive: true },
        create: { positionId: saved.id, gradeId: gradeByCode.get(rung)!.id, isActive: true },
      });
    }
    positionCount++;
  }
  console.log(`✅ Positions seeded: ${positionCount} rows (+ pivots)`);
  // N+1 wiring (thread 20261125-hierarchy): second pass sets
  // parentPositionId from ORG_POSITION_TITLES.parentTitleCode.
  for (const t of ORG_POSITION_TITLES) {
    const parentCode = t.parentTitleCode ?? null;
    let parentId: string | null = null;
    if (parentCode) {
      const parentRow = await prisma.position.findFirst({
        where: { code: parentCode, isActive: true, deletedAt: null },
      });
      if (!parentRow) throw new Error(`N+1 seed: parent title ${parentCode} has no position row`);
      parentId = parentRow.id;
    }
    const childRow = positionByCode.get(t.titleCode)!;
    await prisma.position.update({
      where: { id: childRow.id },
      data: { parentPositionId: parentId },
    });
  }
  console.log('✅ N+1 chain wired (one row per title + pivot rungs)');
  // 16b. HR master data — IGDERP-261 (7-Nov agreed rules; nominal HR fills denda amounts)
  console.log('📋 Creating HR master data...');
  const leaveTypes = [
    { code: 'CUTI-TAHUNAN', name: 'Cuti Tahunan', isPaid: true, quotaDays: 12, maxApplyDelayDays: null, maxRequestsPerMonth: null, requiresAttachment: false },
    { code: 'SAKIT', name: 'Sakit', description: 'Max pengajuan hari H, sebulan 1x', isPaid: true, quotaDays: 12, maxApplyDelayDays: 0, maxRequestsPerMonth: 1, requiresAttachment: true },
    { code: 'DARURAT', name: 'Darurat', isPaid: true, quotaDays: 3, maxApplyDelayDays: null, maxRequestsPerMonth: null, requiresAttachment: true },
    { code: 'TANPA-GAJI', name: 'Tanpa Gaji', isPaid: false, quotaDays: 0, maxApplyDelayDays: null, maxRequestsPerMonth: null, requiresAttachment: false },
  ];
  for (const lt of leaveTypes) {
    const existing = await prisma.leaveType.findFirst({
      where: { code: lt.code, deletedAt: null },
    });
    if (existing) {
      await prisma.leaveType.update({
        where: { id: existing.id },
        data: { ...lt, isActive: true },
      });
    } else {
      await prisma.leaveType.create({ data: lt });
    }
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
    const existing = await prisma.penaltyType.findFirst({
      where: { code: pt.code, deletedAt: null },
    });
    if (existing) {
      await prisma.penaltyType.update({
        where: { id: existing.id },
        data: { ...pt, isActive: true },
      });
    } else {
      await prisma.penaltyType.create({ data: pt as any });
    }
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
    const existing = await (prisma as any).payrollComponentMaster.findFirst({
      where: { code: pc.code, deletedAt: null },
    });
    if (existing) {
      await (prisma as any).payrollComponentMaster.update({
        where: { id: existing.id },
        data: { ...rest, isActive: isActive ?? true },
      });
    } else {
      await (prisma as any).payrollComponentMaster.create({
        data: { ...rest, isActive: isActive ?? true },
      });
    }
  }
  // 16c. Working locations (IGDERP-270) — HQ + one row per branch,
  // each branch row linked via branchId. HQ-like sites live here, never
  // as branches, so outlet dropdowns stay pure.
  console.log('📍 Creating working locations...');
  const existingHqLocation = await prisma.workingLocation.findFirst({
    where: { code: 'HQ-JBR', deletedAt: null },
  });
  if (existingHqLocation) {
    await prisma.workingLocation.update({
      where: { id: existingHqLocation.id },
      data: { name: 'HQ Jember', address: 'Jl. Sudirman No. 123, Jember', latitude: -8.1845, longitude: 113.6687, radiusM: 100, branchId: null, isActive: true },
    });
  } else {
    await prisma.workingLocation.create({
      data: { code: 'HQ-JBR', name: 'HQ Jember', address: 'Jl. Sudirman No. 123, Jember', latitude: -8.1845, longitude: 113.6687, radiusM: 100, isActive: true },
    });
  }
  const branchLocations = [
    { code: 'WL-JBR', name: 'IGD Jember', address: 'Jl. Sudirman No. 123', branchId: branch1.id },
    { code: 'WL-KLS', name: 'IGD Kalisat', address: 'Jl. PB. Sudirman No. 2, Kalisat', branchId: branch2.id },
    { code: 'WL-ISA', name: 'iSaid Jember', address: 'Jl. Imam Bonjol No. 10, Jember', branchId: branch3.id },
  ];
  for (const wl of branchLocations) {
    const existing = await prisma.workingLocation.findFirst({
      where: { code: wl.code, deletedAt: null },
    });
    if (existing) {
      await prisma.workingLocation.update({
        where: { id: existing.id },
        data: { name: wl.name, address: wl.address, branchId: wl.branchId, radiusM: 100, isActive: true },
      });
    } else {
      await prisma.workingLocation.create({
        data: { code: wl.code, name: wl.name, address: wl.address, branchId: wl.branchId, radiusM: 100, isActive: true },
      });
    }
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
    const existing = await prisma.deviceType.findFirst({ where: { code: dt.code, deletedAt: null } });
    if (!existing) {
      await prisma.deviceType.create({ data: { ...dt, isActive: true } });
    }
  }
  console.log('✅ Device types created');

  // 17. National wilayah seed (provinces, regencies, districts) — idempotent.
  console.log('🗺️ Seeding wilayah (provinces, regencies, districts)...');
  const wilayah = await seedWilayah(prisma);
  console.log(
    `✅ Wilayah seeded: provinces=${wilayah.provinces} regencies=${wilayah.regencies} districts=${wilayah.districts}`,
  );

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

