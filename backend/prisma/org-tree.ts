  import { PERMISSION_CATALOG } from '../src/shared/utils/permissions.util';

  // ORG-REAL role tree contract (IGDERP-237). Single source of truth for
  // seed.ts and backend specs — level is a grade tier (parent sits above,
  // not necessarily exactly one level up: L6 staff under SPVs report to L4).
  export interface OrgRoleDef {
    code: string;
    name: string;
    description: string;
    level: number;
    permissions: string[];
    parent?: string;
    // IGDERP-383: PoS sales-dropdown visibility default (fresh seeds only).
    showOnPos?: boolean;
  }

export const ROLE_TREE: OrgRoleDef[] = [
    { code: 'SUPERADMIN', name: 'Super Administrator', description: 'System administrator with full access', level: 0, permissions: [...new Set(['dashboard.view', 'master_data.customer.view', 'master_data.customer.create', 'master_data.customer.edit', 'master_data.customer.delete', 'master_data.product.view', 'master_data.product.create', 'master_data.product.edit', 'master_data.product.delete', 'master_data.supplier.view', 'master_data.supplier.create', 'master_data.supplier.edit', 'master_data.supplier.delete', 'master_data.category.view', 'master_data.category.create', 'master_data.category.edit', 'master_data.category.delete', 'master_data.brand.view', 'master_data.brand.create', 'master_data.brand.edit', 'master_data.brand.delete', 'master_data.attribute.view', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete', 'master_data.service_type.view', 'master_data.service_type.create', 'master_data.service_type.edit', 'master_data.service_type.delete', 'action.pos.create', 'action.pos.edit', 'sales.history.view', 'sales.return.create', 'sales.return.edit', 'service.order.view', 'action.service.create', 'action.service.edit', 'action.service.delete', 'action.service.assign', 'service.return.create', 'service.return.edit', 'inventory.stock.view', 'inventory.stock.adjust', 'inventory.stock_in.create', 'inventory.stock_out.create', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.opname.create', 'inventory.opname.approve', 'inventory.history.view', 'inventory.alert.view', 'finance.coa.view', 'finance.coa.create', 'finance.coa.edit', 'finance.journal.create', 'finance.expense.view', 'finance.expense.create', 'finance.expense.approve', 'finance.expense.pay', 'finance.expense.delete', 'finance.petty_cash.create', 'finance.ar.create', 'finance.report.view', 'purchasing.supplier.view', 'purchasing.supplier.create', 'purchasing.supplier.edit', 'purchasing.po.create', 'purchasing.po.approve', 'purchasing.po.receive', 'hr.employee.view', 'hr.employee.create', 'hr.employee.edit', 'hr.employee.deactivate', 'hr.attendance.view', 'hr.leave.approve', 'hr.payroll.view', 'hr.kpi.create', 'branch.view', 'users.user.view', 'users.user.create', 'users.user.edit', 'users.user.deactivate', 'roles.role.view', 'roles.role.create', 'roles.role.edit', 'roles.role.delete', 'users.password.approve', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'action.service.smart_repair.queue_all', 'service.checkpoint.view', 'service.checkpoint.create', 'service.checkpoint.edit', 'service.checkpoint.delete', 'service.price.edit', ...PERMISSION_CATALOG])] },
    { code: 'OWNER', name: 'Pemilik', description: 'Full access to all modules', level: 1, permissions: ['menu.dashboard', 'menu.pos', 'menu.service', 'menu.sales', 'menu.master-data', 'menu.inventory', 'menu.finance', 'menu.purchasing', 'menu.hr', 'menu.users', 'menu.branches', 'action.view', 'action.pos.create', 'action.pos.edit', 'action.service.create', 'action.service.edit', 'action.service.delete', 'action.service.assign', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'action.service.smart_repair.queue_all', 'service.price.edit', 'service.checkpoint.view', 'service.checkpoint.create', 'service.checkpoint.edit', 'service.checkpoint.delete', 'finance.expense.view', 'finance.expense.create', 'finance.expense.approve', 'finance.expense.pay', 'finance.expense.delete', 'report.*.view', 'report.outlet.manage', 'admin.*.view'] },
    { code: 'MU', name: 'Manager Unit', description: 'Pimpinan unit, reports to OWNER', level: 2, parent: 'OWNER',
      permissions: ['menu.dashboard', 'finance.expense.view', 'finance.expense.approve'] },
    { code: 'MM', name: 'Manager Marketing', description: 'Manajer marketing, reports to MU', level: 3, parent: 'MU',
      permissions: ['menu.dashboard'] },
    { code: 'MO', name: 'Manager Operasional', description: 'Manajer operasional, reports to MU', level: 3, parent: 'MU',
      permissions: ['menu.dashboard'] },
    { code: 'MS', name: 'Manager Support', description: 'Manajer support, reports to MU', level: 3, parent: 'MU',
      permissions: ['menu.dashboard'] },
    { code: 'SPV-MKT', name: 'SPV Marketing', description: 'Supervisor marketing, reports to MM', level: 4, parent: 'MM',
      permissions: ['menu.dashboard'] },
    { code: 'HS', name: 'Headstore', description: 'Kepala toko per cabang, reports to MO', level: 4, parent: 'MO',
      permissions: ['menu.dashboard', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'action.service.smart_repair.queue_all'], showOnPos: true },
    { code: 'SPV-SC', name: 'SPV Supply Chain', description: 'Supervisor supply chain, reports to MS', level: 4, parent: 'MS',
      permissions: ['menu.dashboard'] },
    { code: 'SPV-FO', name: 'SPV Finance & Accounting', description: 'Supervisor finance & accounting, reports to MS', level: 4, parent: 'MS',
      permissions: ['menu.dashboard', 'finance.expense.view', 'finance.expense.create', 'finance.expense.approve', 'finance.expense.pay', 'finance.expense.delete'] },
    { code: 'SPV-HRD', name: 'SPV Human Resource Development', description: 'Supervisor HRD, reports to MS', level: 4, parent: 'MS',
      permissions: ['menu.dashboard'] },
    { code: 'AS-SE', name: 'Assistant Store Sales', description: 'Asisten toko sales, reports to HS', level: 5, parent: 'HS',
      permissions: ['menu.dashboard'], showOnPos: true },
    { code: 'AS-SRV', name: 'Assistant Store Service', description: 'Asisten toko service, reports to HS', level: 5, parent: 'HS',
      permissions: ['menu.dashboard'] },
    { code: 'SMO', name: 'Sales & Marketing Officer', description: 'Staff SMO, reports to SPV-MKT', level: 6, parent: 'SPV-MKT',
      permissions: ['menu.dashboard'] },
    { code: 'ADV', name: 'Advertiser', description: 'Staff advertiser, reports to SPV-MKT', level: 6, parent: 'SPV-MKT',
      permissions: ['menu.dashboard'] },
    { code: 'SM', name: 'Staff Marketing', description: 'Staff marketing, reports to SPV-MKT', level: 6, parent: 'SPV-MKT',
      permissions: ['menu.dashboard'] },
    { code: 'CRM', name: 'Staff CRM', description: 'Staff CRM, reports to SPV-MKT', level: 6, parent: 'SPV-MKT',
      permissions: ['menu.dashboard'] },
    { code: 'SE', name: 'Sales Executive', description: 'Staff sales executive, reports to AS-SE', level: 6, parent: 'AS-SE',
      permissions: ['menu.dashboard'], showOnPos: true },
    { code: 'CR', name: 'Cashier', description: 'Kasir POS, reports to AS-SE', level: 6, parent: 'AS-SE',
      permissions: ['menu.dashboard'] },
    { code: 'FL', name: 'Frontliner', description: 'Staff frontliner, reports to AS-SRV', level: 6, parent: 'AS-SRV',
      permissions: ['menu.dashboard'] },
    { code: 'CS', name: 'Customer Service', description: 'Customer service, reports to AS-SRV', level: 6, parent: 'AS-SRV',
      permissions: ['menu.dashboard', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'action.service.smart_repair.queue_all'], showOnPos: true },
    { code: 'TC', name: 'Technician', description: 'Teknisi servis, reports to AS-SRV', level: 6, parent: 'AS-SRV',
      permissions: ['menu.dashboard', 'action.service.smart_repair.work'] },
    { code: 'SODO', name: 'SO/DO', description: 'Sales Order & Delivery Order, reports to SPV-SC', level: 6, parent: 'SPV-SC',
      permissions: ['menu.dashboard'] },
    { code: 'MP', name: 'Marketplace', description: 'Staff marketplace, reports to SPV-SC', level: 6, parent: 'SPV-SC',
      permissions: ['menu.dashboard'] },
    { code: 'AO', name: 'Finance & Accounting', description: 'Staff finance & accounting (merges AR+AS), reports to SPV-FO', level: 6, parent: 'SPV-FO',
      permissions: ['menu.dashboard', 'finance.expense.view', 'finance.expense.create', 'finance.expense.pay'] },
    { code: 'HR', name: 'Human Resource', description: 'Staff HR, reports to SPV-HRD', level: 6, parent: 'SPV-HRD',
      permissions: ['menu.dashboard'] },
    { code: 'MT', name: 'MT Sales & Service', description: 'Management trainee sales & service, reports to SPV-HRD', level: 6, parent: 'SPV-HRD',
      permissions: ['menu.dashboard'] },
    { code: 'IT', name: 'IT', description: 'Staff IT, reports to SPV-HRD', level: 6, parent: 'SPV-HRD',
      permissions: ['menu.dashboard'] },
  ];

export const RETIRED_ROLE_CODES = ['CFO', 'CSO', 'CMO', 'CHR', 'MGR', 'SPV', 'AR', 'AS', 'ASA'];

export const ORG_DEPARTMENTS = [
  { code: 'DEPT-MKT', name: 'Marketing' },
  { code: 'DEPT-OPS', name: 'Operasional' },
  { code: 'DEPT-SUP', name: 'Support' },
];

// Retired 2026-11-16 (IGDERP-277): SC/FIN/HRD stop being departments and
// become divisions under Support. Seed deactivates them after remapping FKs.
export const RETIRED_DEPARTMENT_CODES = ['DEPT-SC', 'DEPT-FIN', 'DEPT-HRD'];
