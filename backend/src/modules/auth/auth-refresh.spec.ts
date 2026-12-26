import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

class FakeRedis {
  strings = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();

  async hset(key: string, field: string, value: string) {
    if (!this.hashes.has(key)) this.hashes.set(key, new Map());
    this.hashes.get(key)!.set(field, value);
    return 1;
  }
  async hexists(key: string, field: string) {
    return this.hashes.get(key)?.has(field) ? 1 : 0;
  }
  async hgetall(key: string) {
    return Object.fromEntries(this.hashes.get(key) ?? []);
  }
  async hdel(key: string, ...fields: string[]) {
    let n = 0;
    for (const f of fields) if (this.hashes.get(key)?.delete(f)) n++;
    return n;
  }
  async expire(_key: string, _s: number) {
    return 1;
  }
  async set(key: string, value: string) {
    this.strings.set(key, value);
    return 'OK';
  }
  async get(key: string) {
    return this.strings.get(key) ?? null;
  }
  async keys(pattern: string) {
    const prefix = pattern.replace('*', '');
    const out: string[] = [];
    for (const k of this.hashes.keys()) if (k.startsWith(prefix)) out.push(k);
    for (const k of this.strings.keys()) if (k.startsWith(prefix)) out.push(k);
    return out;
  }
  async del(...keys: string[]) {
    let n = 0;
    for (const k of keys) {
      if (this.hashes.delete(k)) n++;
      if (this.strings.delete(k)) n++;
    }
    return n;
  }
}

function harness(redis?: FakeRedis) {
  const r = redis ?? new FakeRedis();
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'user-1',
        isActive: true,
        deletedAt: null,
        userBranches: [],
      }),
    },
    employee: { findUnique: jest.fn().mockResolvedValue(null) },
    contract: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const jwtService: any = { sign: jest.fn().mockReturnValue('new-access') };
  const configService: any = { get: (k: string) => (k === 'jwt.expiresIn' ? '1h' : undefined) };
  const service = new AuthService(prisma, {} as any, jwtService, configService, r as any);
  return { service, prisma, redis: r, jwtService };
}

describe('AuthService refresh tokens — multi-device (IGDERP-241/D4)', () => {
  it('two devices stay logged in concurrently (no eviction)', async () => {
    const { service, redis } = harness();
    await redis.hset('refresh_tokens:user-1', 'token-A', '1000');
    await redis.hset('refresh_tokens:user-1', 'token-B', '2000');

    const a = await service.refreshToken('token-A');
    const b = await service.refreshToken('token-B');

    expect(a.accessToken).toBe('new-access');
    expect(b.accessToken).toBe('new-access');
  });

  it('migrates a legacy single-slot token into the hash', async () => {
    const { service, redis } = harness();
    await redis.set('refresh_token:user-1', 'legacy-token');

    const out = await service.refreshToken('legacy-token');

    expect(out.accessToken).toBe('new-access');
    expect(await redis.hexists('refresh_tokens:user-1', 'legacy-token')).toBe(1);
    expect(await redis.get('refresh_token:user-1')).toBeNull();
    // second refresh works from the hash
    await expect(service.refreshToken('legacy-token')).resolves.toMatchObject({ accessToken: 'new-access' });
  });

  it('unknown token is rejected', async () => {
    const { service } = harness();
    await expect(service.refreshToken('nope')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('logout drops hash and legacy key', async () => {
    const { service, redis } = harness();
    await redis.hset('refresh_tokens:user-1', 'token-A', '1000');
    await redis.set('refresh_token:user-1', 'legacy');

    await service.logout('user-1');

    expect(await redis.hgetall('refresh_tokens:user-1')).toEqual({});
    expect(await redis.get('refresh_token:user-1')).toBeNull();
  });

  it('preserves empty active-contract branchIds as [] in refreshed JWT', async () => {
    const { service, redis, jwtService, prisma } = harness();
    await redis.hset('refresh_tokens:user-1', 'token-A', '1000');
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'staff@igd.test',
      isActive: true,
      deletedAt: null,
      userBranches: [
        {
          role: { code: 'STAFF', isActive: true, defaultPermissions: [] },
          branchId: 'b-old',
          deniedPermissions: [],
          grantedPermissions: [],
        },
      ],
    });
    prisma.contract.findMany.mockResolvedValue([]);

    await service.refreshToken('token-A');

    expect(jwtService.sign.mock.calls[0][0].branchIds).toEqual([]);
  });

  it('resolves active contract branchIds and filters inactive roles on refresh', async () => {
    const { service, redis, jwtService, prisma } = harness();
    await redis.hset('refresh_tokens:user-1', 'token-A', '1000');
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'staff@igd.test',
      isActive: true,
      deletedAt: null,
      userBranches: [
        {
          role: { code: 'STAFF', isActive: true, defaultPermissions: ['dashboard.view'] },
          branchId: 'b-old',
          deniedPermissions: [],
          grantedPermissions: [],
        },
        {
          role: { code: 'MANAGER', isActive: false, defaultPermissions: ['finance.coa.view'] },
          branchId: 'b-1',
          deniedPermissions: [],
          grantedPermissions: [],
        },
      ],
    });
    prisma.contract.findMany.mockResolvedValue([
      { contractBranches: [{ branchId: 'b-1' }] },
    ]);

    await service.refreshToken('token-A');

    const payload = jwtService.sign.mock.calls[0][0];
    expect(payload.roles).toEqual(['STAFF']);
    expect(payload.permissions).toEqual(['dashboard.view']);
    expect(payload.branchIds).toEqual(['b-1']);
  });

  it('rejects refresh when the employee has no active contract', async () => {
    const { service, redis, prisma } = harness();
    await redis.hset('refresh_tokens:user-1', 'token-A', '1000');
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      isActive: true,
      deletedAt: null,
      userBranches: [
        {
          role: { code: 'STAFF', isActive: true, defaultPermissions: [] },
          branchId: 'b-1',
          deniedPermissions: [],
          grantedPermissions: [],
        },
      ],
      employee: { id: 'emp-1' },
    });
    prisma.contract.findFirst.mockResolvedValue(null);

    await expect(service.refreshToken('token-A')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

// IGDERP-347: Redis failures (down, NOAUTH, …) must surface as 401, never 500.
class NoAuthRedis extends FakeRedis {
  async keys(_pattern: string): Promise<string[]> {
    const err: any = new Error('NOAUTH Authentication required.');
    err.name = 'ReplyError';
    throw err;
  }
}

class MidScanFailingRedis extends FakeRedis {
  async hexists(_key: string, _field: string): Promise<1 | 0> {
    throw new Error('connect ECONNREFUSED');
  }
}

describe('AuthService refresh tokens — Redis failure maps to 401 (IGDERP-347)', () => {
  it('NOAUTH on lookup is an UnauthorizedException, not a 500', async () => {
    const { service } = harness(new NoAuthRedis());
    await expect(service.refreshToken('any-token')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('mid-scan Redis failure is an UnauthorizedException, not a 500', async () => {
    const redis = new MidScanFailingRedis();
    await redis.hset('refresh_tokens:user-1', 'token-A', '1000');
    const { service } = harness(redis);
    await expect(service.refreshToken('token-A')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
