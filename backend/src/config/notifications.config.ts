import { registerAs } from '@nestjs/config';

function firstOrigin(value: string): string {
  const first = value
    .split(',')
    .map((origin) => origin.trim())
    .find(Boolean);
  const fallback = (first || 'http://localhost:5173').replace(/\/+$/, '');
  try {
    return new URL(fallback).origin;
  } catch {
    return fallback;
  }
}

/**
 * Notification channels configuration (Web Push VAPID + SMTP email).
 * Empty values disable the corresponding channel safely.
 */
export default registerAs('notifications', () => ({
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@igdponsel.com',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'ORBIT <no-reply@igdponsel.com>',
  },
  appBaseUrl: firstOrigin(process.env.FRONTEND_URL || 'http://localhost:5173'),
}));
