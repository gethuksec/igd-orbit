import type { AuditAction } from './audit-logs.types';

export const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|authorization|cookie|api[_-]?key|otp|pin|twofactor)/i;

export const MAX_PAYLOAD_BYTES = 8192;
export const MAX_ARRAY_ITEMS = 5;

const MAX_DEPTH = 6;
const PREVIEW_LENGTH = 1000;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) {
    return '[MaxDepth]';
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) {
    return { _type: 'Buffer', bytes: value.length };
  }

  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }

  if (Array.isArray(value)) {
    const sanitized = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeValue(item, depth + 1));

    if (value.length > MAX_ARRAY_ITEMS) {
      sanitized.push({ _truncatedCount: value.length - MAX_ARRAY_ITEMS });
    }

    return sanitized;
  }

  const result: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = sanitizeValue(nested, depth + 1);
    }
  }

  return result;
}

function collectFiles(
  file?: any,
  files?: any,
): Array<{ file: any; fallbackFieldname?: string }> {
  const collected: Array<{ file: any; fallbackFieldname?: string }> = [];

  if (file) {
    if (Array.isArray(file)) {
      for (const entry of file) {
        if (entry) collected.push({ file: entry });
      }
    } else {
      collected.push({ file });
    }
  }

  if (files) {
    if (Array.isArray(files)) {
      for (const entry of files) {
        if (entry) collected.push({ file: entry });
      }
    } else if (typeof files === 'object') {
      for (const [key, value] of Object.entries(files as Record<string, any>)) {
        if (Array.isArray(value)) {
          for (const entry of value) {
            if (entry) collected.push({ file: entry, fallbackFieldname: key });
          }
        } else if (value) {
          collected.push({ file: value, fallbackFieldname: key });
        }
      }
    }
  }

  return collected;
}

function sanitizeFiles(file?: any, files?: any) {
  return collectFiles(file, files).map(({ file: entry, fallbackFieldname }) => {
    const sanitized: {
      fieldname?: string;
      originalname?: string;
      mimetype?: string;
      size?: number;
    } = {};

    const fieldname = entry?.fieldname ?? fallbackFieldname;
    if (fieldname !== undefined && fieldname !== null) {
      sanitized.fieldname = String(fieldname);
    }
    if (typeof entry?.originalname === 'string') {
      sanitized.originalname = entry.originalname;
    }
    if (typeof entry?.mimetype === 'string') {
      sanitized.mimetype = entry.mimetype;
    }
    if (typeof entry?.size === 'number') {
      sanitized.size = entry.size;
    }

    return sanitized;
  });
}

export function sanitizeRequestPayload(
  body: unknown,
  file?: any,
  files?: any,
): Record<string, unknown> | unknown[] | null {
  const sanitizedBody = sanitizeValue(body, 0);
  const fileList = sanitizeFiles(file, files);

  const isEmptyBody =
    sanitizedBody === null ||
    sanitizedBody === undefined ||
    (isPlainRecord(sanitizedBody) && Object.keys(sanitizedBody).length === 0);

  if (isEmptyBody && fileList.length === 0) {
    return null;
  }

  let result: Record<string, unknown> | unknown[];
  if (fileList.length > 0) {
    if (isPlainRecord(sanitizedBody)) {
      result = { ...sanitizedBody, _files: fileList };
    } else if (sanitizedBody === null || sanitizedBody === undefined) {
      result = { _files: fileList };
    } else if (Array.isArray(sanitizedBody)) {
      result = { data: sanitizedBody, _files: fileList };
    } else {
      result = { value: sanitizedBody, _files: fileList };
    }
  } else {
    result = sanitizedBody as Record<string, unknown> | unknown[];
  }

  const json = JSON.stringify(result);
  if (json === undefined) {
    return null;
  }

  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_PAYLOAD_BYTES) {
    return {
      _truncated: true,
      _bytes: bytes,
      preview: json.slice(0, PREVIEW_LENGTH),
    };
  }

  return result;
}

export function sanitizeQueryParams(query: unknown): Record<string, unknown> | null {
  if (query === null || query === undefined || typeof query !== 'object' || Array.isArray(query)) {
    return null;
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[REDACTED]'
      : sanitizeValue(value, 0);
  }

  return Object.keys(result).length === 0 ? null : result;
}

export function normalizePath(rawUrl: string): string {
  let path = (rawUrl ?? '').split('?')[0].replace(/\/+/g, '/');

  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }

  return path || '/';
}

export function extractModule(path: string): string {
  const normalized = normalizePath(path).toLowerCase();
  const withoutApiPrefix = normalized.replace(/^\/api(?:\/v1)?(?:\/|$)/, '');
  const segment = withoutApiPrefix
    .split('/')
    .find((part) => part.length > 0);

  return segment ? segment.toLowerCase() : 'system';
}

export function deriveAction(method: string, path: string, statusCode: number): AuditAction {
  const normalizedPath = normalizePath(path).toLowerCase();
  const normalizedMethod = (method ?? '').toUpperCase();

  if (normalizedPath.endsWith('/auth/login')) {
    return statusCode < 400 ? 'LOGIN' : 'LOGIN_FAILED';
  }
  if (normalizedPath.endsWith('/auth/logout')) {
    return 'LOGOUT';
  }
  if (
    normalizedPath.endsWith('/auth/change-password') ||
    normalizedPath.endsWith('/auth/set-first-password')
  ) {
    return 'PASSWORD_CHANGE';
  }
  if (
    normalizedPath.endsWith('/auth/reset-password') ||
    normalizedPath.endsWith('/auth/forgot-password')
  ) {
    return 'PASSWORD_RESET';
  }

  if (statusCode === 401 || statusCode === 403) {
    return 'ACCESS_DENIED';
  }
  if (statusCode >= 500) {
    return 'FAILED';
  }

  switch (normalizedMethod) {
    case 'POST':
      return 'CREATE';
    case 'PUT':
    case 'PATCH':
      return 'UPDATE';
    case 'DELETE':
      return 'DELETE';
    default:
      return 'ACTION';
  }
}

function toIdString(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.length > 0 ? value : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

export function extractEntityId(
  params?: Record<string, any>,
  responseBody?: any,
): string | null {
  const fromParamsId = toIdString(params?.id);
  if (fromParamsId !== null) {
    return fromParamsId;
  }

  if (params && typeof params === 'object') {
    for (const key of Object.keys(params)) {
      if (key.endsWith('Id')) {
        const value = toIdString(params[key]);
        if (value !== null) {
          return value;
        }
      }
    }
  }

  return (
    toIdString(responseBody?.id) ??
    toIdString(responseBody?.data?.id)
  );
}

export function extractClientIp(req: any): string | null {
  const headers = req?.headers;
  let forwarded: unknown = headers?.['x-forwarded-for'] ?? headers?.['X-Forwarded-For'];

  if (forwarded === undefined && typeof req?.get === 'function') {
    forwarded = req.get('x-forwarded-for');
  }

  if (forwarded !== undefined && forwarded !== null) {
    const raw = Array.isArray(forwarded) ? forwarded.join(',') : String(forwarded);
    const first = raw.split(',')[0]?.trim();
    if (first) {
      return first;
    }
  }

  const fallback = req?.ip ?? req?.socket?.remoteAddress ?? null;
  return fallback === null || fallback === undefined || fallback === '' ? null : String(fallback);
}

export function isWriteMethod(method?: string): boolean {
  if (typeof method !== 'string') {
    return false;
  }
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
}

export function shouldSkipRefreshSuccess(
  method: string,
  path: string,
  statusCode: number,
): boolean {
  return (
    method.toUpperCase() === 'POST' &&
    normalizePath(path).toLowerCase().endsWith('/auth/refresh') &&
    statusCode < 400
  );
}
