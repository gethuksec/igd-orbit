import {
  patternMatchesKey,
  isPermissionWithinDefaults,
  computeEffectivePermissions,
  GRANTABLE_PERMISSIONS,
  PERMISSION_CATALOG,
  LEGACY_PERMISSION_KEYS,
  hasUserPermission,
  hasAnyUserPermission,
} from './permissions.util';

describe('patternMatchesKey (wildcard-aware matching)', () => {
  it('matches exact keys', () => {
    expect(patternMatchesKey('purchasing.po.create', 'purchasing.po.create')).toBe(true);
    expect(patternMatchesKey('purchasing.po.create', 'purchasing.po.approve')).toBe(false);
  });

  it('matches single-segment wildcard', () => {
    expect(patternMatchesKey('master_data.*.view', 'master_data.customer.view')).toBe(true);
    expect(patternMatchesKey('master_data.*.view', 'master_data.customer_type.view')).toBe(true);
    expect(patternMatchesKey('master_data.*.view', 'master_data.customer.create')).toBe(false);
  });

  it('matches zero-segment wildcard (wildcard consumes nothing)', () => {
    expect(patternMatchesKey('dashboard.*.view', 'dashboard.view')).toBe(true);
    expect(patternMatchesKey('inventory.*.view', 'inventory.stock.view')).toBe(true);
  });

  it('matches multi-segment consumption', () => {
    expect(patternMatchesKey('admin.sync.*', 'admin.sync.whatsapp.view')).toBe(true);
    expect(patternMatchesKey('admin.*', 'admin.approval.view')).toBe(true);
  });

  it('rejects non-matching module/action', () => {
    expect(patternMatchesKey('hr.*.view', 'finance.report.view')).toBe(false);
    expect(patternMatchesKey('sales.*.view', 'purchasing.po.create')).toBe(false);
  });

  it('exact keys do not act as prefixes', () => {
    expect(patternMatchesKey('master_data', 'master_data.customer.view')).toBe(false);
  });
});

describe('isPermissionWithinDefaults', () => {
  it('true when exact key present', () => {
    expect(
      isPermissionWithinDefaults('purchasing.po.create', [
        'menu.purchasing',
        'purchasing.*.view',
        'purchasing.po.create',
      ]),
    ).toBe(true);
  });

  it('true when covered by a wildcard default', () => {
    expect(
      isPermissionWithinDefaults('purchasing.invoice.view', ['purchasing.*.view']),
    ).toBe(true);
  });

  it('false when not covered', () => {
    expect(isPermissionWithinDefaults('hr.kasbon.view', ['purchasing.*.view'])).toBe(false);
  });
});

describe('computeEffectivePermissions', () => {
  it('unions role defaults and subtracts denied permissions (deny-only model)', () => {
    const roles = [
      { role: { code: 'MGR', defaultPermissions: ['purchasing.*.view', 'sales.history.view'] }, deniedPermissions: ['sales.history.view'] },
      { role: { code: 'CS', defaultPermissions: ['sales.history.view'] }, deniedPermissions: [] },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).toContain('purchasing.*.view');
    // Denied on the MGR assignment — deny wins for the key across roles
    expect(effective).not.toContain('sales.history.view');
    expect(effective.length).toBe(1);
  });

  it('returns union when nothing is denied', () => {
    const roles = [
      { role: { code: 'MGR', defaultPermissions: ['purchasing.*.view'] }, deniedPermissions: [] },
      { role: { code: 'CS', defaultPermissions: ['sales.history.view', 'service.order.view'] }, deniedPermissions: [] },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).toEqual(
      expect.arrayContaining(['purchasing.*.view', 'sales.history.view', 'service.order.view']),
    );
  });

  it('expands a wildcard and removes only the denied leaf (wildcard-before-deny)', () => {
    const roles = [
      {
        role: { code: 'MGR', defaultPermissions: ['master_data.*.view'] },
        deniedPermissions: ['master_data.customer.view'],
      },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).not.toContain('master_data.*.view');
    expect(effective).not.toContain('master_data.customer.view');
    expect(effective).toContain('master_data.product.view');
    expect(effective).toContain('master_data.supplier.view');
    expect(effective).toContain('master_data.category.view');
  });

  it('removes all keys covered by a denied wildcard pattern', () => {
    const roles = [
      {
        role: { code: 'MGR', defaultPermissions: ['master_data.*.view'] },
        deniedPermissions: ['master_data.*.view'],
      },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective.filter((perm) => perm.startsWith('master_data.'))).toEqual([]);
  });
});

describe('computeEffectivePermissions — feature grants (IGDERP-141)', () => {
  it('adds allowlisted grants beyond role defaults', () => {
    const roles = [
      {
        role: { code: 'CS', defaultPermissions: ['menu.sales', 'action.view'] },
        deniedPermissions: [],
        grantedPermissions: ['action.pos.create'],
      },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).toContain('action.pos.create');
    expect(effective).toContain('menu.sales');
  });

  it('ignores grants outside the allowlist', () => {
    const roles = [
      {
        role: { code: 'CS', defaultPermissions: ['action.view'] },
        deniedPermissions: [],
        grantedPermissions: ['finance.coa.create', 'users.user.create'],
      },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).not.toContain('finance.coa.create');
    expect(effective).not.toContain('users.user.create');
    expect(effective).toEqual(['action.view']);
  });

  it('deny always wins over grant for the same key', () => {
    const roles = [
      {
        role: { code: 'CS', defaultPermissions: [] },
        deniedPermissions: ['action.pos.create'],
        grantedPermissions: ['action.pos.create'],
      },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).not.toContain('action.pos.create');
  });

  it('grants on a different assignment still apply (per-user union), deny wins globally', () => {
    const roles = [
      {
        role: { code: 'CS', defaultPermissions: [] },
        deniedPermissions: [],
        grantedPermissions: ['action.pos.create'],
      },
      { role: { code: 'CS', defaultPermissions: [] }, deniedPermissions: [] },
    ];
    const effective = computeEffectivePermissions(roles as any);
    expect(effective).toContain('action.pos.create');
  });

  it('allowlist contains only the POS feature keys (guards against accidental admin keys)', () => {
    expect(GRANTABLE_PERMISSIONS).toEqual(['action.pos.create', 'action.pos.edit']);
  });
});

describe('PERMISSION_CATALOG vocabulary', () => {
  it('contains the canonical keys across modules', () => {
    for (const key of [
      'dashboard.view',
      'dashboard.sales.view',
      'master_data.branch.view',
      'master_data.warehouse.view',
      'master_data.customer_type.view',
      'purchasing.po.view',
      'purchasing.goods_receipt.view',
      'purchasing.return.view',
      'inventory.request.view',
      'inventory.request.approve',
      'inventory.mutasi.view',
      'finance.ap.view',
      'finance.asset.view',
      'finance.prive.view',
      'finance.journal.view',
      'hr.shift_swap.approve',
      'hr.leave_type.view',
      'hr.division.view',
      'report.sales.view',
      'report.staff.view',
      'report.outlet.manage',
      'admin.audit_log.view',
      'admin.sync.platform.view',
      'users.user.view',
      'roles.mandatory.view',
      'action.employee.access',
      'service.checkpoint.view',
    ]) {
      expect(PERMISSION_CATALOG).toContain(key);
    }
  });

  it('contains the finance.expense action keys', () => {
    for (const key of [
      'finance.expense.view',
      'finance.expense.create',
      'finance.expense.approve',
      'finance.expense.pay',
      'finance.expense.delete',
    ]) {
      expect(PERMISSION_CATALOG).toContain(key);
    }
  });

  it('has no dead menu.* keys in active catalog; keeps them in legacy export', () => {
    expect(PERMISSION_CATALOG.some((key) => key.startsWith('menu.'))).toBe(false);
    expect(LEGACY_PERMISSION_KEYS).toContain('menu.dashboard');
  });

  it('has no duplicate keys', () => {
    expect(new Set(PERMISSION_CATALOG).size).toBe(PERMISSION_CATALOG.length);
  });
});

describe('hasUserPermission', () => {
  it('bypasses checks for SUPERADMIN via roles or role.code', () => {
    expect(
      hasUserPermission({ roles: ['SUPERADMIN'], permissions: [] }, 'finance.coa.create'),
    ).toBe(true);
    expect(
      hasUserPermission({ role: { code: 'SUPERADMIN' }, permissions: [] }, 'finance.coa.create'),
    ).toBe(true);
  });

  it('true on exact permission match', () => {
    expect(
      hasUserPermission(
        { permissions: ['action.service.smart_repair.work'] },
        'action.service.smart_repair.work',
      ),
    ).toBe(true);
    expect(
      hasUserPermission(
        { permissions: ['action.service.smart_repair.work'] },
        'action.service.smart_repair.queue_all',
      ),
    ).toBe(false);
  });

  it('true when a wildcard permission matches', () => {
    expect(
      hasUserPermission({ permissions: ['service.*.view'] }, 'service.order.view'),
    ).toBe(true);
    expect(
      hasUserPermission({ permissions: ['service.*.view'] }, 'service.order.edit'),
    ).toBe(false);
  });

  it('false for missing user, empty permissions, or missing permissions field', () => {
    expect(hasUserPermission(undefined, 'service.order.view')).toBe(false);
    expect(hasUserPermission({ permissions: [] }, 'service.order.view')).toBe(false);
    expect(hasUserPermission({}, 'service.order.view')).toBe(false);
  });

  it('supports 2-, 3-, and 4-segment keys', () => {
    expect(hasUserPermission({ permissions: ['dashboard.view'] }, 'dashboard.view')).toBe(true);
    expect(
      hasUserPermission({ permissions: ['action.service.smart_repair.work'] }, 'action.service.smart_repair.work'),
    ).toBe(true);
    expect(
      hasUserPermission({ permissions: ['action.service.smart_repair.*'] }, 'action.service.smart_repair.queue_all'),
    ).toBe(true);
  });

  it('matches decorator-held wildcards against concrete user permissions', () => {
    expect(
      hasUserPermission({ permissions: ['sales.pos.create'] }, 'sales.*.create'),
    ).toBe(true);
    expect(
      hasUserPermission({ permissions: ['sales.pos.create'] }, 'sales.pos.*'),
    ).toBe(true);
    expect(
      hasUserPermission({ permissions: ['sales.pos.create'] }, 'sales.*.view'),
    ).toBe(false);
  });
});

describe('hasAnyUserPermission', () => {
  it('applies OR logic across required permissions', () => {
    const user = { permissions: ['sales.retur.create'] };
    expect(hasAnyUserPermission(user, ['sales.history.view', 'sales.retur.create'])).toBe(true);
    expect(hasAnyUserPermission(user, ['sales.history.view', 'finance.coa.view'])).toBe(false);
  });

  it('supports wildcards and SUPERADMIN bypass', () => {
    expect(
      hasAnyUserPermission({ permissions: ['action.service.smart_repair.*'] }, ['action.service.smart_repair.work']),
    ).toBe(true);
    expect(hasAnyUserPermission({ roles: ['SUPERADMIN'] }, ['admin.audit_log.view'])).toBe(true);
  });

  it('returns true for empty requiredPermissions', () => {
    expect(hasAnyUserPermission({ permissions: [] }, [])).toBe(true);
  });
});
