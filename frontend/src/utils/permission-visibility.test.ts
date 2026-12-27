import { describe, it, expect } from 'vitest';
import { PERMISSION_CATALOG } from '@/config/permission-catalog';
import { PERMISSION_CATALOG_KEYS, PERMISSION_LABELS } from './permissionLabels';
import {
  CATALOG_KEYS,
  collectLeafKeys,
  expandPermissions,
  hasCatalogAccessForUser,
  matchesAnyPermission,
  patternMatchesKey,
} from './permission-visibility';

describe('PERMISSION_CATALOG', () => {
  it('has ZERO duplicate keys across the entire tree', () => {
    const keys = collectLeafKeys(PERMISSION_CATALOG);
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has a human label for every catalog key', () => {
    for (const key of CATALOG_KEYS) {
      expect(PERMISSION_LABELS[key], `missing label for ${key}`).toBeTruthy();
    }
  });

  it('derives PERMISSION_CATALOG_KEYS from the catalog without menu.* drift', () => {
    expect(PERMISSION_CATALOG_KEYS).toEqual(CATALOG_KEYS);
    expect(PERMISSION_CATALOG_KEYS.some((k) => k.startsWith('menu.'))).toBe(false);
  });
});

describe('patternMatchesKey', () => {
  it('matches exact and wildcard patterns with arbitrary segment counts', () => {
    expect(patternMatchesKey('dashboard.view', 'dashboard.view')).toBe(true);
    expect(patternMatchesKey('dashboard.*.view', 'dashboard.view')).toBe(true);
    expect(patternMatchesKey('master_data.*.view', 'master_data.customer.view')).toBe(true);
    expect(patternMatchesKey('action.service.smart_repair.*', 'action.service.smart_repair.work')).toBe(true);
    expect(patternMatchesKey('*', 'action.service.smart_repair.work')).toBe(true);
    expect(patternMatchesKey('master_data.customer.create', 'master_data.*.view')).toBe(false);
  });
});

describe('matchesAnyPermission', () => {
  it('treats the user permission as the pattern side only', () => {
    expect(matchesAnyPermission(['dashboard.*.view'], ['dashboard.view'])).toBe(true);
    expect(matchesAnyPermission(['master_data.customer.create'], ['master_data.*.view'])).toBe(false);
  });

  it('keeps sales and report permissions separate', () => {
    expect(matchesAnyPermission(['sales.history.view'], ['report.sales.view'])).toBe(false);
  });

  it('keeps role management and purchasing approval separate', () => {
    expect(matchesAnyPermission(['roles.role.view'], ['purchasing.approval.view'])).toBe(false);
  });

  it('honors any-of required lists', () => {
    expect(
      matchesAnyPermission(['dashboard.view'], [
        'dashboard.view',
        'dashboard.*.view',
      ]),
    ).toBe(true);
    expect(matchesAnyPermission(['dashboard.sales.view'], ['dashboard.view'])).toBe(false);
  });

  it('fails closed for missing user permissions and allows empty requirements', () => {
    expect(matchesAnyPermission([], ['dashboard.view'])).toBe(false);
    expect(matchesAnyPermission([], [])).toBe(true);
  });
});

describe('expandPermissions', () => {
  it('expands dashboard.*.view to all 4 dashboard keys', () => {
    const expanded = expandPermissions(['dashboard.*.view']);
    expect(expanded.has('dashboard.view')).toBe(true);
    expect(expanded.has('dashboard.sales.view')).toBe(true);
    expect(expanded.has('dashboard.inventory.view')).toBe(true);
    expect(expanded.has('dashboard.service.view')).toBe(true);
    expect(expanded.has('report.sales.view')).toBe(false);
  });
});

describe('hasCatalogAccessForUser', () => {
  it('checks the catalog branch matching the label', () => {
    expect(hasCatalogAccessForUser({ permissions: ['action.pos.create'] }, 'POS')).toBe(true);
    expect(hasCatalogAccessForUser({ permissions: ['action.service.smart_repair.create'] }, 'Smart Repair')).toBe(true);
    expect(hasCatalogAccessForUser({ permissions: ['sales.history.view'] }, 'Smart Repair')).toBe(false);
    expect(hasCatalogAccessForUser({ roles: ['SUPERADMIN'] }, 'Smart Repair')).toBe(true);
  });
});
