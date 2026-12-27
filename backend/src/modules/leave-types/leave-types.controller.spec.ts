import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { LeaveTypesController } from './leave-types.controller';
import { LeaveTypesService } from './leave-types.service';
import { ROLES_KEY, PERMISSIONS_KEY } from '../../shared/decorators';

describe('LeaveTypesController (IGDERP-308 self-service lookup)', () => {
  let controller: LeaveTypesController;
  let service: { findAll: jest.Mock; findById: jest.Mock; findActiveOptions: jest.Mock };

  beforeEach(async () => {
    service = {
      findAll: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      findById: jest.fn().mockResolvedValue({ id: 'lt-1' }),
      findActiveOptions: jest.fn().mockResolvedValue([
        { id: 'lt-1', code: 'CUTI-TAHUNAN', name: 'Cuti Tahunan' },
      ]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [LeaveTypesController],
      providers: [
        { provide: LeaveTypesService, useValue: service },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<LeaveTypesController>(LeaveTypesController);
  });

  it('delegates GET /leave-types/active to findActiveOptions', async () => {
    const res = await controller.findActiveOptions();
    expect(service.findActiveOptions).toHaveBeenCalledWith();
    expect(res).toHaveLength(1);
  });

  it('leaves GET /leave-types/active outside PermissionsGuard (no roles/permissions metadata)', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, controller.findActiveOptions)).toBeUndefined();
    expect(Reflect.getMetadata(ROLES_KEY, controller.findActiveOptions)).toBeUndefined();
  });

  it('keeps master list/detail/create/update/delete behind HR permissions', () => {
    const expectedPermissions = ['hr.leave_type.view', 'hr.leave.view', 'hr.*.view'];
    for (const method of ['findAll', 'findById', 'create', 'update', 'delete'] as const) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, controller[method])).toEqual(expectedPermissions);
      expect(Reflect.getMetadata(ROLES_KEY, controller[method])).toBeUndefined();
    }
  });
});
