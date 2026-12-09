import { registerAs } from '@nestjs/config';

/**
 * JWT configuration
 */
export default registerAs('jwt', () => ({
  secret: process.env.JWT_SECRET || 'your-secret-key',
  // Session policy (client decision 2026-12-09): access 1 week, refresh 1 month.
  expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  refreshExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '30d',
}));
