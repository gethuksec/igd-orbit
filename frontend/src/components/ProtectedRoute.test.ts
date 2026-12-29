import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ProtectedRoute, { getRequiredPermissions } from './ProtectedRoute';

describe('getRequiredPermissions', () => {
  it('requires any-of create/work/queue_all for Smart Repair intake', () => {
    expect(getRequiredPermissions('/services/smart-repair')).toEqual([
      'action.service.smart_repair.create',
      'action.service.smart_repair.work',
      'action.service.smart_repair.queue_all',
    ]);
  });

  it('requires work/queue_all/service.order.view for the Smart Repair queue', () => {
    expect(getRequiredPermissions('/services/smart-repair/queue')).toEqual([
      'action.service.smart_repair.work',
      'action.service.smart_repair.queue_all',
      'service.order.view',
    ]);
  });

  it('requires create/work/queue_all/service.order.view for a Smart Repair detail route', () => {
    expect(getRequiredPermissions('/services/smart-repair/abc-123')).toEqual([
      'action.service.smart_repair.create',
      'action.service.smart_repair.work',
      'action.service.smart_repair.queue_all',
      'service.order.view',
    ]);
  });

  it('requires service.order.view for service order routes', () => {
    expect(getRequiredPermissions('/service-orders')).toEqual(['service.order.view']);
    expect(getRequiredPermissions('/service-orders/abc-123')).toEqual(['service.order.view']);
  });

  it('requires any-of create/edit for POS', () => {
    expect(getRequiredPermissions('/pos')).toEqual(['action.pos.create', 'action.pos.edit']);
  });

  it('requires canonical dashboard keys for /admin', () => {
    expect(getRequiredPermissions('/admin')).toEqual([
      'dashboard.view',
      'dashboard.sales.view',
      'dashboard.inventory.view',
      'dashboard.service.view',
    ]);
  });

  it('aligns report, master data, purchasing and role routes with canonical keys', () => {
    expect(getRequiredPermissions('/reports/sales')).toEqual(['report.sales.view']);
    expect(getRequiredPermissions('/reports/purchase')).toEqual(['report.purchase.view']);
    expect(getRequiredPermissions('/customer-types')).toEqual(['master_data.customer_type.view']);
    expect(getRequiredPermissions('/customer-tiers')).toEqual(['master_data.customer_tier.view']);
    expect(getRequiredPermissions('/purchasing/approval')).toEqual(['purchasing.approval.view']);
    expect(getRequiredPermissions('/purchasing/po')).toEqual(['purchasing.po.view']);
    expect(getRequiredPermissions('/purchasing/goods-receipt')).toEqual(['purchasing.goods_receipt.view']);
    expect(getRequiredPermissions('/roles/:id/permissions').length).toBeGreaterThan(0);
    expect(getRequiredPermissions('/roles/abc/permissions')).toEqual([
      'roles.role.view',
      'roles.role.edit',
    ]);
  });

  it('allows /profile and /settings for any authenticated user', () => {
    expect(getRequiredPermissions('/profile')).toEqual([]);
    expect(getRequiredPermissions('/settings')).toEqual([]);
  });
});

function renderProtected(path: string, user: Record<string, unknown> | null) {
  localStorage.setItem('access_token', 'token');
  if (user) localStorage.setItem('user', JSON.stringify(user));

  return render(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(
        Routes,
        null,
        createElement(Route, {
          path: path,
          element: createElement(
            ProtectedRoute,
            null,
            createElement('div', null, 'Allowed Content'),
          ),
        }),
        createElement(Route, {
          path: '/unauthorized',
          element: createElement('div', null, 'Unauthorized Page'),
        }),
      ),
    ),
  );
}

describe('ProtectedRoute access', () => {
  it('allows /admin when user has dashboard.view', async () => {
    renderProtected('/admin', { permissions: ['dashboard.view'] });
    expect(await screen.findByText('Allowed Content')).toBeInTheDocument();
  });

  it('blocks /admin when user lacks all dashboard permissions', async () => {
    renderProtected('/admin', { permissions: ['sales.history.view'] });
    await waitFor(() => {
      expect(screen.getByText('Unauthorized Page')).toBeInTheDocument();
    });
  });

  it('allows Smart Repair intake with create and queue with work', async () => {
    const intake = renderProtected('/services/smart-repair', {
      permissions: ['action.service.smart_repair.create'],
    });
    expect(await screen.findByText('Allowed Content')).toBeInTheDocument();
    intake.unmount();

    localStorage.clear();
    const queue = renderProtected('/services/smart-repair/queue', {
      permissions: ['action.service.smart_repair.work'],
    });
    expect(await screen.findByText('Allowed Content')).toBeInTheDocument();
    queue.unmount();

    localStorage.clear();
    const queueAll = renderProtected('/services/smart-repair/queue', {
      permissions: ['action.service.smart_repair.queue_all'],
    });
    expect(await screen.findByText('Allowed Content')).toBeInTheDocument();
    queueAll.unmount();
  });

  it('blocks Smart Repair queue for a create-only user', async () => {
    renderProtected('/services/smart-repair/queue', {
      permissions: ['action.service.smart_repair.create'],
    });
    await waitFor(() => {
      expect(screen.getByText('Unauthorized Page')).toBeInTheDocument();
    });
  });

  it('fails closed when the permissions array is empty', async () => {
    renderProtected('/customers', { permissions: [] });
    await waitFor(() => {
      expect(screen.getByText('Unauthorized Page')).toBeInTheDocument();
    });
  });

  it('allows HS/SPV/SPV-* roles to edit branch branding without master_data.branch.view', async () => {
    for (const role of ['HS', 'SPV', 'SPV-SALES']) {
      localStorage.clear();
      const view = renderProtected('/branches/b-1/edit', {
        roles: [role],
        permissions: [],
      });
      expect(await screen.findByText('Allowed Content')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('blocks non-branding roles without master_data.branch.view from branch edit', async () => {
    localStorage.clear();
    renderProtected('/branches/b-1/edit', {
      roles: ['CS'],
      permissions: ['action.pos.create'],
    });
    await waitFor(() => {
      expect(screen.getByText('Unauthorized Page')).toBeInTheDocument();
    });
  });
});
