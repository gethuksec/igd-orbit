import { Logger } from '@nestjs/common';
import { NotificationsScheduler } from './notifications.scheduler';

jest.mock('../../shared/modules/scheduler', () => ({
  SchedulerService: class SchedulerService {},
}));
jest.mock('./channels/notifications.processor', () => ({
  NotificationsProcessor: class NotificationsProcessor {},
}));

describe('NotificationsScheduler', () => {
  let scheduler: {
    register: jest.Mock;
    schedule: jest.Mock;
  };
  let processor: {
    sweepServiceSla: jest.Mock;
    sweepLowStock: jest.Mock;
    cleanupOldNotifications: jest.Mock;
  };
  let queue: {
    getRepeatableJobs: jest.Mock;
    removeRepeatableByKey: jest.Mock;
  };

  const createScheduler = (withQueue = true) =>
    new NotificationsScheduler(
      scheduler as any,
      processor as any,
      withQueue ? (queue as any) : undefined,
    );

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    scheduler = {
      register: jest.fn(),
      schedule: jest.fn().mockResolvedValue(undefined),
    };
    processor = {
      sweepServiceSla: jest.fn().mockResolvedValue(undefined),
      sweepLowStock: jest.fn().mockResolvedValue(undefined),
      cleanupOldNotifications: jest.fn().mockResolvedValue(undefined),
    };
    queue = {
      getRepeatableJobs: jest.fn().mockResolvedValue([]),
      removeRepeatableByKey: jest.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('registers handlers for each notification job', async () => {
    await createScheduler().onModuleInit();

    expect(scheduler.register).toHaveBeenCalledTimes(3);
    expect(scheduler.register).toHaveBeenCalledWith(
      'sweep-service-sla',
      expect.any(Function),
    );
    expect(scheduler.register).toHaveBeenCalledWith(
      'sweep-low-stock',
      expect.any(Function),
    );
    expect(scheduler.register).toHaveBeenCalledWith(
      'cleanup-old-notifications',
      expect.any(Function),
    );

    const handlers = new Map<string, () => any>(scheduler.register.mock.calls);
    await handlers.get('sweep-service-sla')!();
    await handlers.get('sweep-low-stock')!();
    await handlers.get('cleanup-old-notifications')!();

    expect(processor.sweepServiceSla).toHaveBeenCalledTimes(1);
    expect(processor.sweepLowStock).toHaveBeenCalledTimes(1);
    expect(processor.cleanupOldNotifications).toHaveBeenCalledTimes(1);
  });

  it('schedules all notification jobs with Jakarta cron patterns', async () => {
    await createScheduler().onModuleInit();

    expect(scheduler.schedule).toHaveBeenCalledTimes(3);
    expect(scheduler.schedule).toHaveBeenNthCalledWith(
      1,
      'sweep-service-sla',
      { pattern: '*/15 * * * *', tz: 'Asia/Jakarta' },
    );
    expect(scheduler.schedule).toHaveBeenNthCalledWith(
      2,
      'sweep-low-stock',
      { pattern: '0 8 * * *', tz: 'Asia/Jakarta' },
    );
    expect(scheduler.schedule).toHaveBeenNthCalledWith(
      3,
      'cleanup-old-notifications',
      { pattern: '0 2 * * *', tz: 'Asia/Jakarta' },
    );
  });

  it('removes only legacy notification repeatable jobs', async () => {
    queue.getRepeatableJobs.mockResolvedValue([
      { name: 'sweep-service-sla', key: 'k1' },
      { name: 'sweep-low-stock', key: 'k2' },
      { name: 'cleanup-old-notifications', id: 'k3' },
      { name: 'deliver-push', key: 'k4' },
      { name: 'sweep-low-stock' },
    ]);

    await createScheduler().onModuleInit();

    expect(queue.removeRepeatableByKey).toHaveBeenCalledTimes(3);
    expect(queue.removeRepeatableByKey).toHaveBeenCalledWith('k1');
    expect(queue.removeRepeatableByKey).toHaveBeenCalledWith('k2');
    expect(queue.removeRepeatableByKey).toHaveBeenCalledWith('k3');
  });

  it('does not throw when the queue is absent', async () => {
    await expect(
      createScheduler(false).onModuleInit(),
    ).resolves.toBeUndefined();

    expect(scheduler.schedule).toHaveBeenCalledTimes(3);
  });

  it('warns but does not throw when legacy repeatable cleanup fails', async () => {
    queue.getRepeatableJobs.mockResolvedValue([
      { name: 'sweep-service-sla', key: 'k1' },
      { name: 'sweep-low-stock', key: 'k2' },
    ]);
    queue.removeRepeatableByKey
      .mockRejectedValueOnce(new Error('redis down'))
      .mockResolvedValueOnce(undefined);

    await expect(createScheduler().onModuleInit()).resolves.toBeUndefined();
    expect(queue.removeRepeatableByKey).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Failed to remove legacy repeatable job sweep-service-sla',
      ),
    );

    queue.getRepeatableJobs.mockRejectedValueOnce(new Error('redis down'));
    await expect(createScheduler().onModuleInit()).resolves.toBeUndefined();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Failed to list legacy notification repeatable jobs',
      ),
    );
  });

  it('warns but does not throw when scheduling fails', async () => {
    scheduler.schedule.mockRejectedValue(new Error('redis down'));

    await expect(
      createScheduler(false).onModuleInit(),
    ).resolves.toBeUndefined();

    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to schedule notification job'),
    );
  });
});
