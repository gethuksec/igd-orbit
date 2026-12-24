import { Logger } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { SchedulerRegistry } from './scheduler.registry';
import { SchedulerService } from './scheduler.service';
import { SchedulerProcessor } from './scheduler.processor';

describe('Scheduler', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('SchedulerRegistry', () => {
    it('registers and retrieves handlers', () => {
      const registry = new SchedulerRegistry();
      const handler = jest.fn();

      registry.register('cleanup', handler);

      expect(registry.has('cleanup')).toBe(true);
      expect(registry.get('cleanup')).toBe(handler);
      expect(registry.get('missing')).toBeUndefined();
      expect(registry.has('missing')).toBe(false);
    });

    it('warns when registering a duplicate name', () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const registry = new SchedulerRegistry();

      registry.register('cleanup', jest.fn());
      registry.register('cleanup', jest.fn());

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('cleanup'),
      );
    });
  });

  describe('SchedulerService', () => {
    it('adds a repeatable job with pattern and tz', async () => {
      const registry = new SchedulerRegistry();
      const add = jest.fn().mockResolvedValue({});
      const queue = { add } as unknown as Queue;
      const service = new SchedulerService(registry, queue);

      await service.schedule('cleanup', {
        pattern: '0 2 * * *',
        tz: 'Asia/Jakarta',
      });

      expect(add).toHaveBeenCalledWith(
        'cleanup',
        {},
        { repeat: { pattern: '0 2 * * *', tz: 'Asia/Jakarta' } },
      );
    });

    it('omits tz when not provided', async () => {
      const registry = new SchedulerRegistry();
      const add = jest.fn().mockResolvedValue({});
      const queue = { add } as unknown as Queue;
      const service = new SchedulerService(registry, queue);

      await service.schedule('cleanup', { pattern: '*/5 * * * *' });

      expect(add).toHaveBeenCalledWith(
        'cleanup',
        {},
        { repeat: { pattern: '*/5 * * * *' } },
      );
    });

    it('does not throw and warns when queue is absent', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const registry = new SchedulerRegistry();
      const service = new SchedulerService(registry);

      await expect(
        service.schedule('cleanup', { pattern: '0 2 * * *' }),
      ).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('catches and warns on queue errors', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const registry = new SchedulerRegistry();
      const add = jest.fn().mockRejectedValue(new Error('redis down'));
      const queue = { add } as unknown as Queue;
      const service = new SchedulerService(registry, queue);

      await expect(
        service.schedule('cleanup', { pattern: '0 2 * * *' }),
      ).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('redis down'));
    });

    it('delegates register to the registry', () => {
      const registry = new SchedulerRegistry();
      const register = jest.spyOn(registry, 'register');
      const service = new SchedulerService(registry);
      const handler = jest.fn();

      service.register('cleanup', handler);

      expect(register).toHaveBeenCalledWith('cleanup', handler);
    });
  });

  describe('SchedulerProcessor', () => {
    const makeJob = (name: string): Job =>
      ({ name, data: {} }) as unknown as Job;

    it('dispatches to registered handler and returns its result', async () => {
      const registry = new SchedulerRegistry();
      const handler = jest.fn().mockResolvedValue({ ok: true });
      registry.register('cleanup', handler);
      const processor = new SchedulerProcessor(registry);

      await expect(processor.process(makeJob('cleanup'))).resolves.toEqual({
        ok: true,
      });
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('returns null and warns for unknown job', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const registry = new SchedulerRegistry();
      const processor = new SchedulerProcessor(registry);

      await expect(processor.process(makeJob('missing'))).resolves.toBeNull();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Unknown scheduler job: missing'),
      );
    });

    it('logs and rethrows handler errors', async () => {
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      const registry = new SchedulerRegistry();
      const boom = new Error('boom');
      registry.register('cleanup', jest.fn().mockRejectedValue(boom));
      const processor = new SchedulerProcessor(registry);

      await expect(processor.process(makeJob('cleanup'))).rejects.toBe(boom);
      expect(error).toHaveBeenCalled();
    });
  });
});
