import { describe, it, expect } from 'vitest';
import { getRequiredPermissions } from './ProtectedRoute';

describe('getRequiredPermissions', () => {
  it('requires any-of create/work for Smart Repair intake', () => {
    expect(getRequiredPermissions('/services/smart-repair')).toEqual([
      'action.service.smart_repair.create',
      'action.service.smart_repair.work',
    ]);
  });

  it('requires work permission for the Smart Repair queue', () => {
    expect(getRequiredPermissions('/services/smart-repair/queue')).toEqual([
      'action.service.smart_repair.work',
    ]);
  });

  it('requires work permission for a Smart Repair detail route', () => {
    expect(getRequiredPermissions('/services/smart-repair/abc-123')).toEqual([
      'action.service.smart_repair.work',
    ]);
  });

  it('keeps service module permission for service order detail routes', () => {
    expect(getRequiredPermissions('/service-orders/abc-123')).toEqual(['service.*.view']);
  });

  it('requires any-of create/edit for POS', () => {
    expect(getRequiredPermissions('/pos')).toEqual(['action.pos.create', 'action.pos.edit']);
  });
});
