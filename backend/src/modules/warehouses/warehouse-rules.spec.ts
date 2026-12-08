import { BadRequestException } from '@nestjs/common';
import { normalizeWarehouseIdentity } from './warehouse-rules';

describe('normalizeWarehouseIdentity', () => {
  it('defaults an outlet warehouse to GOOD and OUTLET', () => {
    expect(normalizeWarehouseIdentity({ outletId: 'outlet-1' })).toEqual({
      type: 'GOOD',
      scope: 'OUTLET',
      outletId: 'outlet-1',
    });
  });

  it('allows the centralized BAD warehouse without an outlet', () => {
    expect(
      normalizeWarehouseIdentity({
        type: 'BAD',
        scope: 'SYSTEM',
        outletId: null,
      }),
    ).toEqual({ type: 'BAD', scope: 'SYSTEM', outletId: null });
  });

  it('allows the centralized GOOD warehouse without an outlet (IGDERP-159)', () => {
    expect(
      normalizeWarehouseIdentity({
        type: 'GOOD',
        scope: 'SYSTEM',
        outletId: null,
      }),
    ).toEqual({ type: 'GOOD', scope: 'SYSTEM', outletId: null });
  });

  it('allows an outlet-owned BAD warehouse (outlet bad stock)', () => {
    expect(
      normalizeWarehouseIdentity({
        type: 'BAD',
        scope: 'OUTLET',
        outletId: 'outlet-1',
      }),
    ).toEqual({ type: 'BAD', scope: 'OUTLET', outletId: 'outlet-1' });
  });

  it('defaults BAD with an outlet to OUTLET scope', () => {
    expect(
      normalizeWarehouseIdentity({ type: 'BAD', outletId: 'outlet-1' }),
    ).toEqual({ type: 'BAD', scope: 'OUTLET', outletId: 'outlet-1' });
  });

  it.each([
    [{ type: 'BAD', scope: 'SYSTEM', outletId: 'outlet-1' }],
    [{ type: 'GOOD', scope: 'SYSTEM', outletId: 'outlet-1' }],
    [{ type: 'GOOD', scope: 'OUTLET', outletId: null }],
    [{ type: 'BAD', scope: 'OUTLET', outletId: null }],
  ])('rejects invalid warehouse identity %#', (input) => {
    expect(() => normalizeWarehouseIdentity(input)).toThrow(BadRequestException);
  });

  it('rejects unknown type and scope values', () => {
    expect(() =>
      normalizeWarehouseIdentity({
        type: 'DAMAGED',
        scope: 'SYSTEM',
        outletId: null,
      }),
    ).toThrow('Warehouse type must be GOOD or BAD');

    expect(() =>
      normalizeWarehouseIdentity({
        type: 'GOOD',
        scope: 'GLOBAL',
        outletId: null,
      }),
    ).toThrow('Warehouse scope must be OUTLET or SYSTEM');
  });
});
