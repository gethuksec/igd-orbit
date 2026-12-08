import { BadRequestException } from '@nestjs/common';

export const WAREHOUSE_TYPES = ['GOOD', 'BAD'] as const;
export const WAREHOUSE_SCOPES = ['OUTLET', 'SYSTEM'] as const;

export type WarehouseType = (typeof WAREHOUSE_TYPES)[number];
export type WarehouseScope = (typeof WAREHOUSE_SCOPES)[number];

export interface WarehouseIdentityInput {
  type?: string | null;
  scope?: string | null;
  outletId?: string | null;
}

export interface NormalizedWarehouseIdentity {
  type: WarehouseType;
  scope: WarehouseScope;
  outletId: string | null;
}

/**
 * Apply the inventory warehouse invariants at the application boundary.
 *
 * GOOD and BAD warehouses can both be outlet-owned (scope OUTLET, one outlet
 * each). SYSTEM warehouses are outlet-less and system-wide: exactly one
 * active central-good and one active central-bad. System warehouses never
 * carry an outlet.
 */
export function normalizeWarehouseIdentity(
  input: WarehouseIdentityInput,
): NormalizedWarehouseIdentity {
  const type = (input.type ?? 'GOOD').trim().toUpperCase();
  // Default scope follows the outlet: an outlet owner means OUTLET (GOOD or
  // BAD); outlet-less BAD stays SYSTEM (Central Bad Stock); else OUTLET.
  const outletId = input.outletId ?? null;
  const scope = (input.scope ?? (outletId ? 'OUTLET' : type === 'BAD' ? 'SYSTEM' : 'OUTLET'))
    .trim()
    .toUpperCase();

  if (!WAREHOUSE_TYPES.includes(type as WarehouseType)) {
    throw new BadRequestException('Warehouse type must be GOOD or BAD');
  }

  if (!WAREHOUSE_SCOPES.includes(scope as WarehouseScope)) {
    throw new BadRequestException('Warehouse scope must be OUTLET or SYSTEM');
  }

  if (scope === 'SYSTEM') {
    if (outletId !== null) {
      throw new BadRequestException(
        'System warehouses must not have an outlet (central-good / central-bad)',
      );
    }
  } else if (!outletId) {
    throw new BadRequestException(
      'Outlet warehouses must have an outlet',
    );
  }

  return {
    type: type as WarehouseType,
    scope: scope as WarehouseScope,
    outletId,
  };
}
