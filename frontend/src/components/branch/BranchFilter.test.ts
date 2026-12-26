import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement } from 'react';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useBranchStore } from '@/stores/branchStore';
import { publicService } from '@/services/public.service';
import type { Branch } from '@/services/public.service';

vi.mock('@/services/public.service', () => ({
  publicService: {
    getBranches: vi.fn(),
  },
}));

import {
  useHydrateBranchStore,
  useBranchFilter,
  BranchFilterSelect,
} from './BranchFilter';

const ALL_BRANCHES: Branch[] = [
  { id: 'b1', code: 'B1', name: 'Branch 1', type: 'SALES' },
  { id: 'b2', code: 'B2', name: 'Branch 2', type: 'SALES' },
];

describe('useHydrateBranchStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useBranchStore.setState({ availableBranches: [] });
    vi.mocked(publicService.getBranches).mockResolvedValue(ALL_BRANCHES);
  });

  it('fails closed when a non-global user has no branchIds', async () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['CS'], branchIds: [] }));
    // Stale leaked list must be cleared.
    useBranchStore.setState({ availableBranches: ALL_BRANCHES });

    renderHook(() => useHydrateBranchStore());

    await waitFor(() => {
      expect(useBranchStore.getState().availableBranches).toEqual([]);
    });
  });

  it('filters branches strictly to user.branchIds for non-global users', async () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['CS'], branchIds: ['b2'] }));

    renderHook(() => useHydrateBranchStore());

    await waitFor(() => {
      expect(useBranchStore.getState().availableBranches).toEqual([ALL_BRANCHES[1]]);
    });
  });

  it('loads all branches for global users (SUPERADMIN / OWNER)', async () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['OWNER'] }));

    renderHook(() => useHydrateBranchStore());

    await waitFor(() => {
      expect(useBranchStore.getState().availableBranches).toEqual(ALL_BRANCHES);
    });
  });

  it('re-hydrates when auth:user-updated fires', async () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['CS'], branchIds: ['b1'] }));
    renderHook(() => useHydrateBranchStore());
    await waitFor(() => {
      expect(useBranchStore.getState().availableBranches).toEqual([ALL_BRANCHES[0]]);
    });

    act(() => {
      localStorage.setItem('user', JSON.stringify({ roles: ['CS'], branchIds: ['b2'] }));
      window.dispatchEvent(new Event('auth:user-updated'));
    });

    await waitFor(() => {
      expect(useBranchStore.getState().availableBranches).toEqual([ALL_BRANCHES[1]]);
    });
  });
});

describe('useBranchFilter lock', () => {
  beforeEach(() => {
    localStorage.clear();
    useBranchStore.setState({ availableBranches: [ALL_BRANCHES[0]] });
  });

  it('locks a non-global single-branch user to that branch', async () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['CS'], branchIds: ['b1'] }));

    const { result } = renderHook(() => useBranchFilter());

    await waitFor(() => {
      expect(result.current.branchId).toBe('b1');
    });
    expect(result.current.isLocked).toBe(true);

    act(() => {
      result.current.setBranchId('');
    });
    expect(result.current.branchId).toBe('b1');
  });

  it('does not lock a global user with a single available branch', () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['OWNER'] }));

    const { result } = renderHook(() => useBranchFilter());
    expect(result.current.isLocked).toBe(false);
  });

  it('locks the BranchFilterSelect control and hides Semua Cabang', () => {
    localStorage.setItem('user', JSON.stringify({ roles: ['CS'], branchIds: ['b1'] }));

    render(
      createElement(BranchFilterSelect, {
        value: '',
        onChange: vi.fn(),
        allowAll: true,
      }),
    );

    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(select.value).toBe('b1');
    expect(screen.queryByRole('option', { name: 'Semua Cabang' })).not.toBeInTheDocument();
  });
});
