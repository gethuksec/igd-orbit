import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { Observable, lastValueFrom, of, throwError } from 'rxjs';
import { AuditLogInterceptor } from './audit-log.interceptor';
import type { AuditLogsService } from './audit-logs.service';
import { AUDIT_LOGGED_FLAG } from './audit-logs.types';

function makeContext(req: any, res: any = {}): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

function makeNext(observable: Observable<any>): CallHandler {
  return { handle: () => observable };
}

function makeRequest(overrides: Record<string, any> = {}): any {
  return {
    method: 'POST',
    originalUrl: '/api/v1/products',
    url: '/api/v1/products',
    headers: { 'user-agent': 'jest-agent' },
    query: {},
    params: {},
    body: {},
    ip: '127.0.0.1',
    ...overrides,
  };
}

describe('AuditLogInterceptor', () => {
  let record: jest.Mock;
  let interceptor: AuditLogInterceptor;

  beforeEach(() => {
    record = jest.fn().mockResolvedValue(undefined);
    interceptor = new AuditLogInterceptor({
      record,
    } as unknown as AuditLogsService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('passes GET requests through without recording', async () => {
    const req = makeRequest({ method: 'GET', originalUrl: '/api/v1/products' });
    const res = { statusCode: 200 };
    const response = { data: [] };

    const result = await lastValueFrom(
      interceptor.intercept(makeContext(req, res), makeNext(of(response))),
    );

    expect(result).toEqual(response);
    expect(record).not.toHaveBeenCalled();
    expect(req[AUDIT_LOGGED_FLAG]).toBeUndefined();
  });

  it('records a successful POST with actor, sanitized payload, entity id and duration', async () => {
    const nowSpy = jest
      .spyOn(Date, 'now')
      .mockReturnValueOnce(1000)
      .mockReturnValueOnce(1042);

    const req = makeRequest({
      method: 'POST',
      originalUrl: '/api/v1/products',
      baseUrl: '/api/v1',
      route: { path: '/products' },
      user: {
        id: 'user-1',
        fullName: 'Jane Doe',
        email: 'jane@example.com',
        roles: ['ADMIN'],
      },
      body: { name: 'Widget', password: 'plain-password' },
      query: { page: '2' },
    });
    const res = { statusCode: 201 };
    const response = { id: 'product-1', name: 'Widget' };

    const result = await lastValueFrom(
      interceptor.intercept(makeContext(req, res), makeNext(of(response))),
    );

    expect(result).toEqual(response);
    expect(req[AUDIT_LOGGED_FLAG]).toBe(true);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'user-1',
        actorName: 'Jane Doe',
        actorEmail: 'jane@example.com',
        actorRoles: ['ADMIN'],
        action: 'CREATE',
        module: 'products',
        method: 'POST',
        path: '/api/v1/products',
        routePattern: '/api/v1/products',
        entityId: 'product-1',
        statusCode: 201,
        success: true,
        requestPayload: {
          name: 'Widget',
          password: '[REDACTED]',
        },
        queryParams: { page: '2' },
        ipAddress: '127.0.0.1',
        userAgent: 'jest-agent',
        durationMs: 42,
      }),
    );
    expect(nowSpy).toHaveBeenCalled();
  });

  it('extracts the actor from the response user on successful login', async () => {
    const req = makeRequest({
      method: 'POST',
      originalUrl: '/api/v1/auth/login',
      body: { email: 'jane@example.com', password: 'secret' },
    });
    const res = { statusCode: HttpStatus.OK };
    const response = {
      accessToken: 'token',
      user: {
        id: 'user-2',
        fullName: 'Login User',
        email: 'jane@example.com',
        role: { code: 'SUPERADMIN' },
      },
    };

    await lastValueFrom(
      interceptor.intercept(makeContext(req, res), makeNext(of(response))),
    );

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'user-2',
        actorName: 'Login User',
        actorEmail: 'jane@example.com',
        actorRoles: ['SUPERADMIN'],
        action: 'LOGIN',
        module: 'auth',
        path: '/api/v1/auth/login',
        statusCode: 200,
        success: true,
      }),
    );
    expect(JSON.stringify(record.mock.calls[0][0])).not.toContain('secret');
  });

  it('records a failed login with the submitted email and without the password', async () => {
    const error = new UnauthorizedException('Invalid email or password');
    const req = makeRequest({
      method: 'POST',
      originalUrl: '/api/v1/auth/login',
      body: { email: 'jane@example.com', password: 'wrong-password' },
    });
    const res = { statusCode: 200 };

    await expect(
      lastValueFrom(
        interceptor.intercept(
          makeContext(req, res),
          makeNext(throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);

    expect(req[AUDIT_LOGGED_FLAG]).toBe(true);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorEmail: 'jane@example.com',
        action: 'LOGIN_FAILED',
        module: 'auth',
        path: '/api/v1/auth/login',
        statusCode: 401,
        success: false,
        errorMessage: 'Invalid email or password',
      }),
    );
    expect(record.mock.calls[0][0].actorName).toBeNull();
    expect(record.mock.calls[0][0].actorId).toBeNull();
    expect(JSON.stringify(record.mock.calls[0][0])).not.toContain(
      'wrong-password',
    );
  });

  it('skips recording a successful refresh request', async () => {
    const req = makeRequest({
      method: 'POST',
      originalUrl: '/api/v1/auth/refresh',
      body: { refreshToken: 'refresh-token-value' },
    });
    const res = { statusCode: HttpStatus.OK };
    const response = { accessToken: 'new-token' };

    const result = await lastValueFrom(
      interceptor.intercept(makeContext(req, res), makeNext(of(response))),
    );

    expect(result).toEqual(response);
    expect(record).not.toHaveBeenCalled();
    expect(req[AUDIT_LOGGED_FLAG]).toBe(true);
  });

  it('records a failed refresh request', async () => {
    const error = new UnauthorizedException('Invalid refresh token');
    const req = makeRequest({
      method: 'POST',
      originalUrl: '/api/v1/auth/refresh',
      body: { refreshToken: 'bad-refresh-token' },
    });
    const res = { statusCode: HttpStatus.OK };

    await expect(
      lastValueFrom(
        interceptor.intercept(
          makeContext(req, res),
          makeNext(throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);

    expect(req[AUDIT_LOGGED_FLAG]).toBe(true);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCESS_DENIED',
        module: 'auth',
        path: '/api/v1/auth/refresh',
        statusCode: 401,
        success: false,
        errorMessage: 'Invalid refresh token',
      }),
    );
    expect(JSON.stringify(record.mock.calls[0][0])).not.toContain(
      'bad-refresh-token',
    );
  });

  it('records handler 400 errors with joined messages and rethrows', async () => {
    const error = new BadRequestException({
      message: ['name is required', 'price is invalid'],
    });
    const req = makeRequest({
      method: 'POST',
      originalUrl: '/api/v1/products',
      body: { name: '' },
    });
    const res = { statusCode: 200 };

    await expect(
      lastValueFrom(
        interceptor.intercept(
          makeContext(req, res),
          makeNext(throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);

    expect(req[AUDIT_LOGGED_FLAG]).toBe(true);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        method: 'POST',
        path: '/api/v1/products',
        statusCode: 400,
        success: false,
        errorMessage: 'name is required, price is invalid',
      }),
    );
  });

  it('records handler 500 errors with the error message and rethrows', async () => {
    const error: any = new Error('boom');
    const req = makeRequest({
      method: 'DELETE',
      originalUrl: '/api/v1/products/product-9',
      params: { id: 'product-9' },
      user: {
        id: 'user-3',
        username: 'operator',
        email: 'operator@example.com',
      },
    });
    const res = { statusCode: 200 };

    await expect(
      lastValueFrom(
        interceptor.intercept(
          makeContext(req, res),
          makeNext(throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);

    expect(req[AUDIT_LOGGED_FLAG]).toBe(true);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'user-3',
        actorName: 'operator',
        actorEmail: 'operator@example.com',
        action: 'FAILED',
        method: 'DELETE',
        path: '/api/v1/products/product-9',
        entityId: 'product-9',
        statusCode: 500,
        success: false,
        errorMessage: 'boom',
      }),
    );
  });

  it('uses the HttpException message and status for non-Error exceptions', async () => {
    const error = new HttpException('Teapot', 418);
    const req = makeRequest({ method: 'PATCH' });
    const res = { statusCode: 200 };

    await expect(
      lastValueFrom(
        interceptor.intercept(
          makeContext(req, res),
          makeNext(throwError(() => error)),
        ),
      ),
    ).rejects.toBe(error);

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        statusCode: 418,
        success: false,
        errorMessage: 'Teapot',
      }),
    );
  });
});
