import { ForbiddenException } from '@nestjs/common';
import { PosController } from './pos.controller';

describe('PosController.createTransaction', () => {
  let controller: PosController;
  let posService: any;

  beforeEach(() => {
    posService = {
      createTransaction: jest.fn().mockResolvedValue({ id: 'tx-1' }),
      listDrafts: jest.fn().mockResolvedValue({ data: [] }),
      getDraft: jest.fn().mockResolvedValue({ id: 'draft-1' }),
      getDraftAccessScope: jest
        .fn()
        .mockResolvedValue({ id: 'draft-1', branchId: 'br-1' }),
      updateDraft: jest.fn().mockResolvedValue({ id: 'draft-1' }),
      deleteDraft: jest.fn().mockResolvedValue({ message: 'ok' }),
      finalizeDraft: jest.fn().mockResolvedValue({ id: 'tx-1' }),
      listBranches: jest.fn().mockResolvedValue([]),
      listWarehouses: jest.fn().mockResolvedValue([]),
      listSalesPersons: jest.fn().mockResolvedValue([]),
      searchProducts: jest.fn().mockResolvedValue([]),
      getCatalog: jest.fn().mockResolvedValue({ products: [], customers: [] }),
      getWarehouseBranchId: jest.fn().mockResolvedValue('br-1'),
    };
    controller = new PosController(posService as any);
  });

  const dto = { items: [], branchId: 'br-1' } as any;

  it('allows a user with action.pos.create and forwards dto, userId and roles', async () => {
    const req = {
      user: {
        id: 'user-1',
        roles: ['CASHIER'],
        branchIds: ['br-1'],
        permissions: ['action.pos.create'],
      },
    } as any;

    await controller.createTransaction(dto, req);

    expect(posService.createTransaction).toHaveBeenCalledWith(
      dto,
      'user-1',
      ['CASHIER'],
    );
  });

  it('throws ForbiddenException and does not call the service when permission is missing', async () => {
    const req = {
      user: {
        id: 'user-2',
        roles: ['CASHIER'],
        branchIds: ['br-1'],
        permissions: [],
      },
    } as any;

    await expect(controller.createTransaction(dto, req)).rejects.toThrow(
      ForbiddenException,
    );
    expect(posService.createTransaction).not.toHaveBeenCalled();
  });

  it('allows SUPERADMIN without explicit action.pos.create', async () => {
    const req = {
      user: { id: 'user-3', roles: ['SUPERADMIN'], permissions: [] },
    } as any;

    await controller.createTransaction(dto, req);

    expect(posService.createTransaction).toHaveBeenCalledWith(
      dto,
      'user-3',
      ['SUPERADMIN'],
    );
  });

  it('rejects cross-branch transaction creation with 403', async () => {
    const req = {
      user: {
        id: 'user-4',
        roles: ['CASHIER'],
        branchIds: ['br-1'],
        permissions: ['action.pos.create'],
      },
    } as any;

    await expect(
      controller.createTransaction({ ...dto, branchId: 'br-2' }, req),
    ).rejects.toThrow(ForbiddenException);
    expect(posService.createTransaction).not.toHaveBeenCalled();
  });

  it('rejects zero-contract users with 403', async () => {
    const req = {
      user: {
        id: 'user-5',
        roles: ['CASHIER'],
        branchIds: [],
        permissions: ['action.pos.create'],
      },
    } as any;

    await expect(controller.createTransaction(dto, req)).rejects.toThrow(
      ForbiddenException,
    );
    expect(posService.createTransaction).not.toHaveBeenCalled();
  });
});

describe('PosController branch scoping', () => {
  let controller: PosController;
  let posService: any;

  const makeReq = (user: any) => ({ user }) as any;
  const staffUser = {
    id: 'user-1',
    roles: ['CASHIER'],
    branchIds: ['br-1'],
    permissions: ['action.pos.create', 'action.pos.edit'],
  };

  beforeEach(() => {
    posService = {
      listDrafts: jest.fn().mockResolvedValue({ data: [] }),
      getDraft: jest.fn().mockResolvedValue({ id: 'draft-1' }),
      getDraftAccessScope: jest
        .fn()
        .mockResolvedValue({ id: 'draft-1', branchId: 'br-1' }),
      updateDraft: jest.fn().mockResolvedValue({ id: 'draft-1' }),
      deleteDraft: jest.fn().mockResolvedValue({ message: 'ok' }),
      finalizeDraft: jest.fn().mockResolvedValue({ id: 'tx-1' }),
      listBranches: jest.fn().mockResolvedValue([]),
      listWarehouses: jest.fn().mockResolvedValue([]),
      listSalesPersons: jest.fn().mockResolvedValue([]),
      searchProducts: jest.fn().mockResolvedValue([]),
      getCatalog: jest.fn().mockResolvedValue({ products: [], customers: [] }),
      getWarehouseBranchId: jest.fn().mockResolvedValue('br-1'),
    };
    controller = new PosController(posService as any);
  });

  it('scopes draft list and branches to active contract branches', async () => {
    await controller.listDrafts(undefined, makeReq(staffUser));
    expect(posService.listDrafts).toHaveBeenCalledWith({
      branchIds: ['br-1'],
      all: false,
    });

    await controller.listBranches(makeReq(staffUser));
    expect(posService.listBranches).toHaveBeenCalledWith({
      branchIds: ['br-1'],
      all: false,
    });
  });

  it('rejects cross-branch draft access on read and write endpoints', async () => {
    posService.getDraftAccessScope.mockResolvedValue({
      id: 'draft-1',
      branchId: 'br-2',
    });

    await expect(controller.getDraft('draft-1', makeReq(staffUser))).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      controller.updateDraft(
        'draft-1',
        { items: [], branchId: 'br-1' } as any,
        makeReq(staffUser),
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.deleteDraft('draft-1', makeReq(staffUser)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.finalizeDraft('draft-1', {}, makeReq(staffUser)),
    ).rejects.toThrow(ForbiddenException);

    expect(posService.getDraft).not.toHaveBeenCalled();
    expect(posService.updateDraft).not.toHaveBeenCalled();
    expect(posService.deleteDraft).not.toHaveBeenCalled();
    expect(posService.finalizeDraft).not.toHaveBeenCalled();
  });

  it('validates outletId branch access on warehouse and sales-person lists', async () => {
    await expect(
      controller.listWarehouses(makeReq(staffUser), 'br-2'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.listSalesPersons(makeReq(staffUser), 'br-2'),
    ).rejects.toThrow(ForbiddenException);
    expect(posService.listWarehouses).not.toHaveBeenCalled();
    expect(posService.listSalesPersons).not.toHaveBeenCalled();

    await controller.listWarehouses(makeReq(staffUser), 'br-1', 'pos');
    expect(posService.listWarehouses).toHaveBeenCalledWith(
      'br-1',
      'pos',
      { branchId: 'br-1', all: false },
    );
  });

  it('validates warehouse branch ownership for products and catalog', async () => {
    posService.getWarehouseBranchId.mockResolvedValue('br-2');

    await expect(
      controller.searchProducts(makeReq(staffUser), 'lcd', '20', 'wh-2'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.getCatalog(makeReq(staffUser), 'wh-2'),
    ).rejects.toThrow(ForbiddenException);
    expect(posService.searchProducts).not.toHaveBeenCalled();
    expect(posService.getCatalog).not.toHaveBeenCalled();
  });
});
