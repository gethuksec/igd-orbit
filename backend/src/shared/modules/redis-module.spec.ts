import { resolveRedisOptions } from './redis.module';

describe('redis.module resolveRedisOptions (IGDERP-347)', () => {
  it('passes the password through when configured (prod --requirepass)', () => {
    const opts = resolveRedisOptions({ host: 'redis', port: 6379, password: 's3cret' });
    expect(opts.host).toBe('redis');
    expect(opts.port).toBe(6379);
    expect(opts.password).toBe('s3cret');
  });

  it('sends no password when unset (dev passwordless Redis unchanged)', () => {
    const opts = resolveRedisOptions({ host: 'redis', port: 6379 });
    expect(opts.password).toBeUndefined();
  });

  it('treats empty-string password as no AUTH', () => {
    const opts = resolveRedisOptions({ host: 'localhost', port: 6379, password: '' });
    expect(opts.password).toBeUndefined();
  });

  it('falls back to localhost defaults when config is missing', () => {
    const opts = resolveRedisOptions(undefined);
    expect(opts.host).toBe('localhost');
    expect(opts.port).toBe(6379);
    expect(opts.password).toBeUndefined();
  });

  it('keeps a bounded retry strategy', () => {
    const opts = resolveRedisOptions(undefined);
    expect(opts.retryStrategy(1)).toBe(50);
    expect(opts.retryStrategy(1000)).toBe(2000);
  });
});
