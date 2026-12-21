import {
  SENSITIVE_KEY_PATTERN,
  MAX_PAYLOAD_BYTES,
  MAX_ARRAY_ITEMS,
  sanitizeValue,
  sanitizeRequestPayload,
  sanitizeQueryParams,
  normalizePath,
  extractModule,
  deriveAction,
  extractEntityId,
  extractClientIp,
  isWriteMethod,
  shouldSkipRefreshSuccess,
} from './audit-sanitizer.util';

function makeFile(overrides: Record<string, unknown> = {}) {
  return {
    fieldname: 'file',
    originalname: 'receipt.pdf',
    encoding: '7bit',
    mimetype: 'application/pdf',
    size: 1234,
    buffer: Buffer.from('SECRET_BINARY_CONTENT'),
    ...overrides,
  };
}

describe('audit-sanitizer constants', () => {
  it('exports expected limits and a sensitive-key pattern', () => {
    expect(MAX_ARRAY_ITEMS).toBe(5);
    expect(MAX_PAYLOAD_BYTES).toBe(8192);
    expect(SENSITIVE_KEY_PATTERN).toBeInstanceOf(RegExp);
  });

  it('matches all sensitive key names case-insensitively', () => {
    const keys = [
      'password',
      'currentPassword',
      'newPassword',
      'refreshToken',
      'accessToken',
      'twoFactorSecret',
      'apiKey',
      'cookie',
      'authorization',
    ];

    for (const key of keys) {
      expect(SENSITIVE_KEY_PATTERN.test(key)).toBe(true);
      expect(SENSITIVE_KEY_PATTERN.test(key.toUpperCase())).toBe(true);
    }
  });
});

describe('sanitizeValue', () => {
  it('recursively redacts sensitive keys', () => {
    const input = {
      password: 'p1',
      currentPassword: 'p2',
      newPassword: 'p3',
      refreshToken: 'p4',
      accessToken: 'p5',
      twoFactorSecret: 'p6',
      apiKey: 'p7',
      cookie: 'p8',
      authorization: 'p9',
      nested: {
        password: 'nested-password',
        safe: 'visible',
        deeper: {
          refreshToken: 'nested-refresh',
        },
      },
      list: [{ password: 'array-password', ok: true }],
    };

    const result = sanitizeValue(input) as any;

    expect(result).toEqual({
      password: '[REDACTED]',
      currentPassword: '[REDACTED]',
      newPassword: '[REDACTED]',
      refreshToken: '[REDACTED]',
      accessToken: '[REDACTED]',
      twoFactorSecret: '[REDACTED]',
      apiKey: '[REDACTED]',
      cookie: '[REDACTED]',
      authorization: '[REDACTED]',
      nested: {
        password: '[REDACTED]',
        safe: 'visible',
        deeper: {
          refreshToken: '[REDACTED]',
        },
      },
      list: [{ password: '[REDACTED]', ok: true }],
    });
  });

  it('preserves primitive values and null', () => {
    expect(sanitizeValue('text')).toBe('text');
    expect(sanitizeValue(42)).toBe(42);
    expect(sanitizeValue(true)).toBe(true);
    expect(sanitizeValue(null)).toBeNull();
  });

  it('sanitizes Buffers to metadata instead of raw contents', () => {
    expect(sanitizeValue(Buffer.from('hello'))).toEqual({
      _type: 'Buffer',
      bytes: 5,
    });
  });

  it('truncates arrays longer than MAX_ARRAY_ITEMS and appends truncation metadata', () => {
    const result = sanitizeValue([1, 2, 3, 4, 5, 6, 7]);

    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual([
      1,
      2,
      3,
      4,
      5,
      { _truncatedCount: 2 },
    ]);
    expect((result as unknown[]).length).toBe(MAX_ARRAY_ITEMS + 1);
  });

  it('does not truncate arrays at or below MAX_ARRAY_ITEMS', () => {
    expect(sanitizeValue([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4, 5]);
    expect(sanitizeValue([1, 2, 3])).toEqual([1, 2, 3]);
  });
});

describe('sanitizeRequestPayload', () => {
  it('returns null for empty or missing body', () => {
    expect(sanitizeRequestPayload(undefined)).toBeNull();
    expect(sanitizeRequestPayload(null)).toBeNull();
    expect(sanitizeRequestPayload({})).toBeNull();
  });

  it('sanitizes nested body fields and Buffers', () => {
    const result = sanitizeRequestPayload({
      title: 'Product',
      password: 'secret',
      nested: { refreshToken: 'token', ok: true },
      raw: Buffer.from('abc'),
    });

    expect(result).toEqual({
      title: 'Product',
      password: '[REDACTED]',
      nested: { refreshToken: '[REDACTED]', ok: true },
      raw: { _type: 'Buffer', bytes: 3 },
    });
  });

  it('returns a truncation envelope when serialized payload exceeds MAX_PAYLOAD_BYTES', () => {
    const result = sanitizeRequestPayload({
      description: 'a'.repeat(MAX_PAYLOAD_BYTES + 500),
    }) as any;

    expect(result).toEqual(
      expect.objectContaining({
        _truncated: true,
        _bytes: expect.any(Number),
        preview: expect.any(String),
      }),
    );
    expect(result._bytes).toBeGreaterThan(MAX_PAYLOAD_BYTES);
    expect(result.preview).toContain('aaaaaaaaaa');
  });

  it('does not truncate small payloads', () => {
    expect(sanitizeRequestPayload({ name: 'ok' })).toEqual({ name: 'ok' });
  });

  it('extracts metadata for a single uploaded file without the binary buffer', () => {
    const result = sanitizeRequestPayload(
      {},
      makeFile({
        fieldname: 'receipt',
        originalname: 'receipt.pdf',
        mimetype: 'application/pdf',
        size: 1234,
      }),
    ) as any;

    expect(result).not.toBeNull();
    expect(Array.isArray(result._files)).toBe(true);
    expect(result._files).toHaveLength(1);
    expect(result._files[0]).toEqual(
      expect.objectContaining({
        fieldname: 'receipt',
        originalname: 'receipt.pdf',
        mimetype: 'application/pdf',
        size: 1234,
      }),
    );
    expect(result._files[0]).not.toHaveProperty('buffer');
    expect(JSON.stringify(result)).not.toContain('SECRET_BINARY_CONTENT');
  });

  it('extracts metadata for an array of uploaded files without binary buffers', () => {
    const files = [
      makeFile({
        fieldname: 'receipt',
        originalname: 'receipt.pdf',
        mimetype: 'application/pdf',
        size: 100,
      }),
      makeFile({
        fieldname: 'photo',
        originalname: 'photo.png',
        mimetype: 'image/png',
        size: 200,
        buffer: Buffer.from('ANOTHER_SECRET_BINARY'),
      }),
    ];

    const result = sanitizeRequestPayload({}, undefined, files) as any;

    expect(Array.isArray(result._files)).toBe(true);
    expect(result._files).toHaveLength(2);
    expect(result._files[0]).toEqual(
      expect.objectContaining({
        fieldname: 'receipt',
        originalname: 'receipt.pdf',
        mimetype: 'application/pdf',
        size: 100,
      }),
    );
    expect(result._files[1]).toEqual(
      expect.objectContaining({
        fieldname: 'photo',
        originalname: 'photo.png',
        mimetype: 'image/png',
        size: 200,
      }),
    );
    for (const file of result._files) {
      expect(file).not.toHaveProperty('buffer');
    }
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('SECRET_BINARY_CONTENT');
    expect(serialized).not.toContain('ANOTHER_SECRET_BINARY');
  });

  it('extracts metadata for a map of uploaded files without binary buffers', () => {
    const files = {
      receipt: [
        makeFile({
          fieldname: 'receipt',
          originalname: 'receipt.pdf',
          mimetype: 'application/pdf',
          size: 300,
        }),
      ],
      attachments: [
        makeFile({
          fieldname: 'attachments',
          originalname: 'attachments.zip',
          mimetype: 'application/zip',
          size: 400,
          buffer: Buffer.from('ZIP_SECRET_BINARY'),
        }),
      ],
    };

    const result = sanitizeRequestPayload({}, undefined, files) as any;

    expect(Array.isArray(result._files)).toBe(true);
    expect(result._files).toHaveLength(2);
    expect(result._files[0]).toEqual(
      expect.objectContaining({
        fieldname: 'receipt',
        originalname: 'receipt.pdf',
        mimetype: 'application/pdf',
        size: 300,
      }),
    );
    expect(result._files[1]).toEqual(
      expect.objectContaining({
        fieldname: 'attachments',
        originalname: 'attachments.zip',
        mimetype: 'application/zip',
        size: 400,
      }),
    );
    for (const file of result._files) {
      expect(file).not.toHaveProperty('buffer');
    }
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('SECRET_BINARY_CONTENT');
    expect(serialized).not.toContain('ZIP_SECRET_BINARY');
  });
});

describe('sanitizeQueryParams', () => {
  it('returns null for empty or missing query', () => {
    expect(sanitizeQueryParams(undefined)).toBeNull();
    expect(sanitizeQueryParams(null)).toBeNull();
    expect(sanitizeQueryParams({})).toBeNull();
  });

  it('redacts sensitive query params and preserves normal params', () => {
    expect(
      sanitizeQueryParams({
        page: '2',
        search: 'visible-search',
        accessToken: 'secret-access',
        filters: { password: 'secret-password', active: true },
      }),
    ).toEqual({
      page: '2',
      search: 'visible-search',
      accessToken: '[REDACTED]',
      filters: { password: '[REDACTED]', active: true },
    });
  });
});

describe('normalizePath', () => {
  it('strips query strings and trailing slashes', () => {
    expect(normalizePath('/api/v1/products/?page=2&search=abc')).toBe(
      '/api/v1/products',
    );
    expect(normalizePath('/api/v1/products?page=2')).toBe('/api/v1/products');
    expect(normalizePath('/api/v1/products/')).toBe('/api/v1/products');
    expect(normalizePath('/api/v1/products/123/')).toBe('/api/v1/products/123');
  });
});

describe('extractModule', () => {
  it('strips the /api/v1/ prefix and returns the lowercase module name', () => {
    expect(extractModule('/api/v1/products')).toBe('products');
    expect(extractModule('/api/v1/sales/orders/1')).toBe('sales');
    expect(extractModule('/api/v1/Users/42')).toBe('users');
  });

  it('falls back to system when no module segment exists', () => {
    expect(extractModule('/')).toBe('system');
    expect(extractModule('')).toBe('system');
  });
});

describe('deriveAction', () => {
  it('detects auth login and failed login actions', () => {
    expect(deriveAction('POST', '/api/v1/auth/login', 200)).toBe('LOGIN');
    expect(deriveAction('POST', '/api/v1/auth/login', 401)).toBe('LOGIN_FAILED');
  });

  it('detects logout, password change, and password reset', () => {
    expect(deriveAction('POST', '/api/v1/auth/logout', 200)).toBe('LOGOUT');
    expect(deriveAction('POST', '/api/v1/auth/change-password', 200)).toBe(
      'PASSWORD_CHANGE',
    );
    expect(deriveAction('POST', '/api/v1/auth/reset-password', 200)).toBe(
      'PASSWORD_RESET',
    );
  });

  it('returns ACCESS_DENIED for 401 and 403 and FAILED for 5xx', () => {
    expect(deriveAction('GET', '/api/v1/products', 401)).toBe('ACCESS_DENIED');
    expect(deriveAction('POST', '/api/v1/products', 403)).toBe('ACCESS_DENIED');
    expect(deriveAction('POST', '/api/v1/products', 500)).toBe('FAILED');
    expect(deriveAction('GET', '/api/v1/products', 503)).toBe('FAILED');
  });

  it('maps HTTP methods to CREATE, UPDATE, DELETE, and ACTION', () => {
    expect(deriveAction('POST', '/api/v1/products', 201)).toBe('CREATE');
    expect(deriveAction('PUT', '/api/v1/products/1', 200)).toBe('UPDATE');
    expect(deriveAction('PATCH', '/api/v1/products/1', 200)).toBe('UPDATE');
    expect(deriveAction('DELETE', '/api/v1/products/1', 200)).toBe('DELETE');
    expect(deriveAction('GET', '/api/v1/products', 200)).toBe('ACTION');
  });
});

describe('extractEntityId', () => {
  it('prioritizes params.id', () => {
    expect(
      extractEntityId(
        { id: 'param-id', userId: 'user-id' },
        { id: 'response-id', data: { id: 'data-id' } },
      ),
    ).toBe('param-id');
  });

  it('falls back to params.*Id', () => {
    expect(
      extractEntityId(
        { productId: 'product-id' },
        { id: 'response-id' },
      ),
    ).toBe('product-id');
    expect(extractEntityId({ userId: 'user-id' }, { data: { id: 'data-id' } })).toBe(
      'user-id',
    );
  });

  it('falls back to response.id and then response.data.id', () => {
    expect(extractEntityId({}, { id: 'response-id' })).toBe('response-id');
    expect(extractEntityId({}, { data: { id: 'data-id' } })).toBe('data-id');
    expect(
      extractEntityId({}, { id: 'response-id', data: { id: 'data-id' } }),
    ).toBe('response-id');
  });

  it('returns a falsy value when no id is available', () => {
    expect(extractEntityId()).toBeFalsy();
    expect(extractEntityId({}, {})).toBeFalsy();
  });
});

describe('extractClientIp', () => {
  it('reads the first hop from x-forwarded-for', () => {
    expect(
      extractClientIp({
        headers: { 'x-forwarded-for': '203.0.113.5, 198.51.100.7' },
        ip: '10.0.0.1',
      }),
    ).toBe('203.0.113.5');
    expect(
      extractClientIp({
        headers: { 'x-forwarded-for': ' 203.51.100.7 , 10.0.0.1' },
      }),
    ).toBe('203.51.100.7');
  });

  it('falls back to req.ip', () => {
    expect(
      extractClientIp({
        headers: {},
        ip: '192.168.1.10',
        socket: { remoteAddress: '10.0.0.2' },
      }),
    ).toBe('192.168.1.10');
  });

  it('falls back to socket.remoteAddress', () => {
    expect(
      extractClientIp({
        headers: {},
        socket: { remoteAddress: '::1' },
      }),
    ).toBe('::1');
  });

  it('returns a falsy value when no IP is available', () => {
    expect(extractClientIp({ headers: {} })).toBeFalsy();
  });
});

describe('isWriteMethod', () => {
  it('returns true for write HTTP methods', () => {
    expect(isWriteMethod('POST')).toBe(true);
    expect(isWriteMethod('PUT')).toBe(true);
    expect(isWriteMethod('PATCH')).toBe(true);
    expect(isWriteMethod('DELETE')).toBe(true);
  });

  it('returns false for read methods and missing method', () => {
    expect(isWriteMethod('GET')).toBe(false);
    expect(isWriteMethod('HEAD')).toBe(false);
    expect(isWriteMethod('OPTIONS')).toBe(false);
    expect(isWriteMethod()).toBe(false);
    expect(isWriteMethod(undefined)).toBe(false);
  });
});

describe('shouldSkipRefreshSuccess', () => {
  it('skips successful POST /api/v1/auth/refresh', () => {
    expect(
      shouldSkipRefreshSuccess('POST', '/api/v1/auth/refresh', 200),
    ).toBe(true);
  });

  it('does not skip failed refresh attempts', () => {
    expect(
      shouldSkipRefreshSuccess('POST', '/api/v1/auth/refresh', 401),
    ).toBe(false);
  });

  it('does not skip non-refresh routes or non-POST methods', () => {
    expect(
      shouldSkipRefreshSuccess('POST', '/api/v1/auth/login', 200),
    ).toBe(false);
    expect(
      shouldSkipRefreshSuccess('GET', '/api/v1/auth/refresh', 200),
    ).toBe(false);
  });
});
