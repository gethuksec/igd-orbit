import { registerAs } from '@nestjs/config';

/**
 * Redis configuration
 */
export default registerAs('redis', () => ({
  url: process.env.REDIS_URL || 'redis://localhost:6379',
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  // IGDERP-347: prod Redis runs with --requirepass. Empty/absent = no AUTH (dev unchanged).
  password: process.env.REDIS_PASSWORD || undefined,
}));
