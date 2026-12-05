import { Module, Global } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export interface RedisClientConfig {
  host?: string;
  port?: number;
  password?: string;
}

/**
 * IGDERP-347: pure option builder (unit-testable, no connection side effects).
 * `password: undefined` means no AUTH attempt — dev (passwordless Redis) is unchanged.
 */
export function resolveRedisOptions(redisConfig: RedisClientConfig | undefined) {
  return {
    host: redisConfig?.host || 'localhost',
    port: redisConfig?.port || 6379,
    password: redisConfig?.password || undefined,
    retryStrategy: (times: number) => {
      const delay = Math.min(times * 50, 2000);
      return delay;
    },
  };
}

/**
 * Redis Module
 * Provides Redis client as a global service
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: 'REDIS_CLIENT',
      useFactory: (configService: ConfigService) => {
        const redisConfig = configService.get<RedisClientConfig>('redis');
        return new Redis(resolveRedisOptions(redisConfig));
      },
      inject: [ConfigService],
    },
  ],
  exports: ['REDIS_CLIENT'],
})
export class RedisModule {}
