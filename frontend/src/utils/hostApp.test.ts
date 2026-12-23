import { describe, it, expect } from 'vitest';
import { getHostApp, getHostAppUrl, getSmartRepairLandingPath } from './hostApp';

describe('getHostApp', () => {
  it('detects igdponsel.com subdomains', () => {
    expect(getHostApp('sr.igdponsel.com')).toBe('repair');
    expect(getHostApp('pos.igdponsel.com')).toBe('pos');
    expect(getHostApp('myorbit.igdponsel.com')).toBe('employee');
    expect(getHostApp('orbit.igdponsel.com')).toBe('admin');
    expect(getHostApp('igdponsel.com')).toBe('landing');
  });

  it('detects ad8ya.cloud hosts', () => {
    expect(getHostApp('sr-igd.ad8ya.cloud')).toBe('repair');
    expect(getHostApp('pos-igd.ad8ya.cloud')).toBe('pos');
    expect(getHostApp('employee-igd.ad8ya.cloud')).toBe('employee');
    expect(getHostApp('orbit-igd.ad8ya.cloud')).toBe('admin');
    expect(getHostApp('igd.ad8ya.cloud')).toBe('landing');
  });

  it('falls back sensibly on localhost and unknown hosts', () => {
    expect(getHostApp('localhost')).toBe('landing');
    expect(getHostApp('127.0.0.1')).toBe('admin');
  });
});

describe('getHostAppUrl', () => {
  it('maps targets on igdponsel.com', () => {
    expect(getHostAppUrl('repair', '/services/smart-repair', 'sr.igdponsel.com', 'https:')).toBe(
      'https://sr.igdponsel.com/services/smart-repair',
    );
    expect(getHostAppUrl('pos', 'pos', 'orbit.igdponsel.com', 'https:')).toBe(
      'https://pos.igdponsel.com/pos',
    );
    expect(getHostAppUrl('employee', '/m', 'orbit.igdponsel.com', 'https:')).toBe(
      'https://myorbit.igdponsel.com/m',
    );
    expect(getHostAppUrl('admin', '/admin', 'sr.igdponsel.com', 'https:')).toBe(
      'https://orbit.igdponsel.com/admin',
    );
    expect(getHostAppUrl('landing', '/', 'sr.igdponsel.com', 'https:')).toBe(
      'https://igdponsel.com/',
    );
    expect(getHostAppUrl('repair', '/queue', 'igdponsel.com', 'http:')).toBe(
      'http://sr.igdponsel.com/queue',
    );
  });

  it('maps targets on ad8ya.cloud', () => {
    expect(
      getHostAppUrl('repair', '/services/smart-repair/queue', 'orbit-igd.ad8ya.cloud', 'https:'),
    ).toBe('https://sr-igd.ad8ya.cloud/services/smart-repair/queue');
    expect(getHostAppUrl('pos', '/pos', 'orbit-igd.ad8ya.cloud', 'https:')).toBe(
      'https://pos-igd.ad8ya.cloud/pos',
    );
    expect(getHostAppUrl('employee', '/m', 'orbit-igd.ad8ya.cloud', 'https:')).toBe(
      'https://employee-igd.ad8ya.cloud/m',
    );
    expect(getHostAppUrl('admin', '/admin', 'sr-igd.ad8ya.cloud', 'https:')).toBe(
      'https://orbit-igd.ad8ya.cloud/admin',
    );
    expect(getHostAppUrl('landing', '/', 'sr-igd.ad8ya.cloud', 'https:')).toBe(
      'https://igd.ad8ya.cloud/',
    );
  });

  it('stays same-origin on localhost, IP, and dev hosts', () => {
    expect(getHostAppUrl('repair', '/services/smart-repair/queue', 'localhost', 'http:')).toBe(
      '/services/smart-repair/queue',
    );
    expect(getHostAppUrl('pos', 'pos', '127.0.0.1', 'http:')).toBe('/pos');
    expect(getHostAppUrl('employee', '/m', 'dev.local', 'https:')).toBe('/m');
  });
});

describe('getSmartRepairLandingPath', () => {
  it('sends SUPERADMIN to intake', () => {
    expect(getSmartRepairLandingPath({ roles: ['SUPERADMIN'] })).toBe('/services/smart-repair');
    expect(getSmartRepairLandingPath({ role: { code: 'SUPERADMIN' } })).toBe(
      '/services/smart-repair',
    );
  });

  it('sends a configured role with work-only permission to the queue', () => {
    expect(
      getSmartRepairLandingPath({
        roles: ['TC'],
        permissions: ['action.service.smart_repair.work'],
      }),
    ).toBe('/services/smart-repair/queue');
  });

  it('sends a configured role with create+work permission to intake', () => {
    expect(
      getSmartRepairLandingPath({
        roles: ['CS'],
        permissions: [
          'action.service.smart_repair.create',
          'action.service.smart_repair.work',
        ],
      }),
    ).toBe('/services/smart-repair');
  });

  it('uses Option-1 TC fallback when no smart_repair permissions are configured', () => {
    expect(getSmartRepairLandingPath({ roles: ['TC'] })).toBe('/services/smart-repair/queue');
    expect(getSmartRepairLandingPath({ roles: ['TC'], permissions: [] })).toBe(
      '/services/smart-repair/queue',
    );
    expect(
      getSmartRepairLandingPath({ roles: ['TC'], permissions: ['service.order.view'] }),
    ).toBe('/services/smart-repair/queue');
  });

  it('keeps non-TC Option-1 fallback users on intake', () => {
    expect(getSmartRepairLandingPath({ roles: ['CS'] })).toBe('/services/smart-repair');
    expect(getSmartRepairLandingPath({ roles: ['TC', 'HS'] })).toBe('/services/smart-repair');
  });
});
