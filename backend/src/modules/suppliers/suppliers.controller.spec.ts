import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { PrismaService } from '../../shared/services/prisma.service';

jest.mock('exceljs', () => ({}), { virtual: true });

/**
 * IGDERP-381 — SuppliersController is a thin layer over SuppliersService.
 * No CustomersService involvement: the controller never reads customers.
 */
describe('SuppliersController (IGDERP-381)', () => {
  let controller: SuppliersController;
  let service: {
    findAll: jest.Mock;
    findById: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    softDelete: jest.Mock;
  };
  let prisma: { product: { findMany: jest.Mock } };

  beforeEach(async () => {
    service = {
      findAll: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      softDelete: jest.fn(),
    };
    prisma = { product: { findMany: jest.fn() } };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SuppliersController],
      providers: [
        { provide: SuppliersService, useValue: service },
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<SuppliersController>(SuppliersController);
  });

  it('delegates listing to the service without forcing customer filters', async () => {
    const page = { data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } };
    service.findAll.mockResolvedValue(page);
    const query = { search: 'jaya' } as any;

    const result = await controller.findAll(query);

    expect(service.findAll).toHaveBeenCalledWith(query);
    expect(service.findAll).not.toHaveBeenCalledWith(
      expect.objectContaining({ 'filter[type]': expect.anything() }),
    );
    expect(result).toBe(page);
  });

  it('returns service detail for :id', async () => {
    service.findById.mockResolvedValue({ id: 'sup-1', name: 'PT Jaya' });

    await expect(controller.findById('sup-1')).resolves.toEqual({
      id: 'sup-1',
      name: 'PT Jaya',
    });
    expect(service.findById).toHaveBeenCalledWith('sup-1');
  });

  it('404s product history for unknown suppliers without touching products', async () => {
    service.findById.mockRejectedValue(new NotFoundException('Supplier not found'));

    await expect(controller.getProducts('nope')).rejects.toThrow(NotFoundException);
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  it('delegates create/update/delete to the service', async () => {
    const req = { user: { id: 'user-1' } } as any;
    service.create.mockResolvedValue({ id: 'sup-1' });
    service.update.mockResolvedValue({ id: 'sup-1' });

    await controller.create({ name: 'PT Baru', phone: '0812000111333' } as any, req);
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'PT Baru' }),
      'user-1',
    );

    await controller.update('sup-1', { name: 'PT Ganti' } as any, req);
    expect(service.update).toHaveBeenCalledWith('sup-1', { name: 'PT Ganti' }, 'user-1');

    await controller.delete('sup-1', req);
    expect(service.softDelete).toHaveBeenCalledWith('sup-1', 'user-1');
  });
});
