import { BadRequestException } from '@nestjs/common';
import { ServiceOrdersService } from './service-orders.service';

describe('ServiceOrdersService technician eligibility', () => {
  let service: ServiceOrdersService;
  let prisma: any;
  let tx: any;

  const eligiblePositionTech = {
    id: 'tech-1',
    isActive: true,
    deletedAt: null,
    employee: { position: { showOnTechnicianPicker: true } },
    userBranches: [{ branchId: 'br-1', role: { code: 'TC' } }],
  };

  beforeEach(() => {
    tx = {
      serviceOrder: { update: jest.fn().mockResolvedValue({ id: 'so-1' }) },
      serviceStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'h-1' }) },
    };
    prisma = {
      serviceOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'so-1', status: 'pending', branchId: 'br-1', assignedTechnicianId: null,
        }),
        update: jest.fn().mockResolvedValue({ id: 'so-1' }),
      },
      user: { findUnique: jest.fn() },
      userBranch: { findFirst: jest.fn() },
      deviceType: { findFirst: jest.fn() },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new ServiceOrdersService(prisma, undefined, undefined, undefined);
    jest.clearAllMocks();
  });

  it('accepts users whose position showOnTechnicianPicker is true', async () => {
    prisma.user.findUnique.mockResolvedValue(eligiblePositionTech);

    await service.assignTechnician('so-1', { technicianId: 'tech-1' } as any, 'u-1');

    expect(tx.serviceOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ assignedTechnicianId: 'tech-1' }),
      }),
    );
  });

  it('accepts the TC role fallback even when the user has an employee row', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-2',
      isActive: true,
      deletedAt: null,
      employee: { position: null },
      userBranches: [{ branchId: 'br-1', role: { code: 'TC' } }],
    });

    await service.assignTechnician('so-1', { technicianId: 'tech-2' } as any, 'u-1');

    expect(tx.serviceOrder.update).toHaveBeenCalled();
  });

  it('accepts the no-employee TC role fallback', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-3',
      isActive: true,
      deletedAt: null,
      employee: null,
      userBranches: [{ branchId: 'br-1', role: { code: 'TC' } }],
    });

    await service.assignTechnician('so-1', { technicianId: 'tech-3' } as any, 'u-1');

    expect(tx.serviceOrder.update).toHaveBeenCalled();
  });

  it('rejects a non-technician employee without the TC role', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-4',
      isActive: true,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: false } },
      userBranches: [{ branchId: 'br-1', role: { code: 'CS' } }],
    });

    await expect(
      service.assignTechnician('so-1', { technicianId: 'tech-4' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a technician from another branch', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-5',
      isActive: true,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: true } },
      userBranches: [{ branchId: 'br-2', role: { code: 'TC' } }],
    });

    await expect(
      service.assignTechnician('so-1', { technicianId: 'tech-5' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects inactive users even with the position flag', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-6',
      isActive: false,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: true } },
      userBranches: [{ branchId: 'br-1', role: { code: 'TC' } }],
    });

    await expect(
      service.assignTechnician('so-1', { technicianId: 'tech-6' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an ineligible assignedTechnicianId on create', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-7',
      isActive: true,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: false } },
      userBranches: [{ branchId: 'br-1', role: { code: 'CS' } }],
    });

    await expect(
      service.create(
        {
          serviceSubType: 'quick',
          assignedTechnicianId: 'tech-7',
          deviceUnit: 'Samsung A54',
          finalPrice: 100000,
        } as any,
        'u-1',
        'br-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('passes create technician validation for an eligible technician', async () => {
    prisma.user.findUnique.mockResolvedValue(eligiblePositionTech);
    prisma.deviceType.findFirst.mockResolvedValue(null);

    await expect(
      service.create(
        {
          serviceSubType: 'quick',
          assignedTechnicianId: 'tech-1',
          deviceUnit: 'Samsung A54',
          finalPrice: 100000,
        } as any,
        'u-1',
        'br-1',
      ),
    ).rejects.toThrow('Jenis perangkat tidak valid');
    expect(prisma.user.findUnique).toHaveBeenCalled();
  });

  it('rejects an ineligible newly assigned technician on update', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'tech-8',
      isActive: true,
      deletedAt: null,
      employee: { position: { showOnTechnicianPicker: false } },
      userBranches: [{ branchId: 'br-1', role: { code: 'CS' } }],
    });

    await expect(
      service.update('so-1', { assignedTechnicianId: 'tech-8' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.serviceOrder.update).not.toHaveBeenCalled();
  });

  it('validates and connects a changed eligible technician on update', async () => {
    prisma.user.findUnique.mockResolvedValue(eligiblePositionTech);

    await service.update('so-1', { assignedTechnicianId: 'tech-1' } as any, 'u-1');

    expect(prisma.serviceOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assignedTechnician: { connect: { id: 'tech-1' } },
        }),
      }),
    );
  });

  it('does not revalidate an unchanged assigned technician on update', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1',
      status: 'pending',
      branchId: 'br-1',
      assignedTechnicianId: 'tech-1',
    });

    await service.update('so-1', { assignedTechnicianId: 'tech-1' } as any, 'u-1');

    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.serviceOrder.update).toHaveBeenCalled();
  });
});
