import { BadRequestException } from '@nestjs/common';
import { ServiceOrdersService } from './service-orders.service';

describe('ServiceOrdersService.assignTechnician eligibility', () => {
  let service: ServiceOrdersService;
  let prisma: any;
  let tx: any;

  beforeEach(() => {
    tx = {
      serviceOrder: { update: jest.fn().mockResolvedValue({ id: 'so-1' }) },
      serviceStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'h-1' }) },
    };
    prisma = {
      serviceOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'so-1', status: 'pending', branchId: 'br-1',
        }),
      },
      user: { findUnique: jest.fn() },
      userBranch: { findFirst: jest.fn() },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new ServiceOrdersService(prisma, undefined, undefined, undefined);
    jest.clearAllMocks();
  });

  it('accepts users whose position showOnTechnicianPicker is true', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-1',
      isActive: true,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: true } },
      userBranches: [],
    });

    await service.assignTechnician('so-1', { technicianId: 'tech-1' } as any, 'u-1');

    expect(tx.serviceOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ assignedTechnicianId: 'tech-1' }),
      }),
    );
  });

  it('accepts the no-employee TC role fallback', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-2',
      isActive: true,
      deletedAt: null,
      employee: null,
      userBranches: [{ role: { code: 'TC' } }],
    });

    await service.assignTechnician('so-1', { technicianId: 'tech-2' } as any, 'u-1');

    expect(tx.serviceOrder.update).toHaveBeenCalled();
  });

  it('rejects employee with position flag off even when role is TC', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-3',
      isActive: true,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: false } },
      userBranches: [{ role: { code: 'TC' } }],
    });

    await expect(
      service.assignTechnician('so-1', { technicianId: 'tech-3' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects inactive users even with the position flag', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-4',
      isActive: false,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: true } },
      userBranches: [],
    });

    await expect(
      service.assignTechnician('so-1', { technicianId: 'tech-4' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
