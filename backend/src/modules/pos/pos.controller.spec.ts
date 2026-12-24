import { ForbiddenException } from '@nestjs/common';
import { PosController } from './pos.controller';

describe('PosController.createTransaction', () => {
  let controller: PosController;
  let posService: { createTransaction: jest.Mock };

  beforeEach(() => {
    posService = {
      createTransaction: jest.fn().mockResolvedValue({ id: 'tx-1' }),
    };
    controller = new PosController(posService as any);
  });

  const dto = { items: [] } as any;

  it('allows a user with action.pos.create and forwards dto, userId and roles', async () => {
    const req = {
      user: {
        id: 'user-1',
        roles: ['CASHIER'],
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
      user: { id: 'user-2', roles: ['CASHIER'], permissions: [] },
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
});
