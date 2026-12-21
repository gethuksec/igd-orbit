import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ArgumentsHost } from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';

/**
 * Minimal ArgumentsHost stub: the filter only touches
 * switchToHttp().getResponse()/getRequest().
 */
function makeHost() {
  const res: any = {
    statusCode: 0,
    body: undefined as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  const req: any = { method: 'POST', url: '/api/v1/products/import/confirm' };
  const host: ArgumentsHost = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => req,
      getNext: () => undefined,
    }),
    switchToRpc: () => ({}) as any,
    switchToWs: () => ({}) as any,
    getArgs: () => [] as any,
    getArgByIndex: () => undefined as any,
    getType: () => 'http' as any,
  } as any;
  return { host, res };
}

/** Mirrors body-parser's PayloadTooLargeError shape (a plain Error). */
function payloadTooLargeError(limit = 102400): Error {
  const err: any = new Error('request entity too large');
  err.type = 'entity.too.large';
  err.status = 413;
  err.statusCode = 413;
  err.expose = true;
  err.limit = limit;
  return err;
}

describe('HttpExceptionFilter — body-parser errors', () => {
  let filter: HttpExceptionFilter;

  beforeEach(() => {
    filter = new HttpExceptionFilter();
  });

  it('maps PayloadTooLargeError to 413 (not 500) with an actionable message', () => {
    const { host, res } = makeHost();
    filter.catch(payloadTooLargeError(), host);
    expect(res.statusCode).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(res.body.statusCode).toBe(413);
    expect(res.body.message).toBe(
      'Payload terlalu besar — kurangi jumlah baris per kiriman',
    );
    expect(res.body.error).toBe('entity.too.large');
    expect(res.body.path).toBe('/api/v1/products/import/confirm');
  });

  it('maps malformed-JSON errors to 400', () => {
    const { host, res } = makeHost();
    const err: any = new Error('Unexpected token');
    err.type = 'entity.parse.failed';
    err.status = 400;
    filter.catch(err, host);
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe('Body request tidak valid (JSON rusak)');
  });

  it('still passes normal HttpExceptions through unchanged', () => {
    const { host, res } = makeHost();
    filter.catch(new NotFoundException('Produk tidak ditemukan'), host);
    expect(res.statusCode).toBe(404);
    expect(res.body.message).toBe('Produk tidak ditemukan');
  });

  it('keeps unknown errors at 500', () => {
    const { host, res } = makeHost();
    filter.catch(new Error('boom'), host);
    expect(res.statusCode).toBe(500);
    expect(res.body.message).toBe('boom');
  });

  it('does not treat an HttpException 413 as a body-parser error', () => {
    const { host, res } = makeHost();
    filter.catch(
      new HttpException('Payload Too Large', HttpStatus.PAYLOAD_TOO_LARGE),
      host,
    );
    expect(res.statusCode).toBe(413);
    expect(res.body.message).toBe('Payload Too Large');
  });
});

describe('HttpExceptionFilter — audit logging', () => {
  let record: jest.Mock;
  let filter: HttpExceptionFilter;

  function makeAuditHost(reqOverrides: Record<string, any> = {}) {
    const res: any = {
      statusCode: 0,
      body: undefined as any,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.body = payload;
        return this;
      },
    };
    const req: any = {
      method: 'POST',
      url: '/api/v1/products/import/confirm',
      headers: {},
      query: {},
      params: {},
      ...reqOverrides,
    };
    const host: ArgumentsHost = {
      switchToHttp: () => ({
        getResponse: () => res,
        getRequest: () => req,
        getNext: () => undefined,
      }),
      switchToRpc: () => ({}) as any,
      switchToWs: () => ({}) as any,
      getArgs: () => [] as any,
      getArgByIndex: () => undefined as any,
      getType: () => 'http' as any,
    } as any;
    return { host, res, req };
  }

  beforeEach(() => {
    record = jest.fn().mockResolvedValue(undefined);
    filter = new HttpExceptionFilter({ record } as any);
  });

  it('logs 403 ForbiddenException as ACCESS_DENIED with success false', () => {
    const { host } = makeAuditHost({
      method: 'GET',
      url: '/api/v1/products',
    });
    filter.catch(new ForbiddenException('Akses ditolak'), host);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCESS_DENIED',
        statusCode: 403,
        success: false,
      }),
    );
  });

  it('does not duplicate-log when request is already audit-flagged', () => {
    const { host } = makeAuditHost({
      method: 'POST',
      url: '/api/v1/products',
      __auditLogged: true,
    });
    filter.catch(new ForbiddenException('Akses ditolak'), host);
    expect(record).not.toHaveBeenCalled();
  });

  it('does not log a 404 on GET, but logs a 404 on POST', () => {
    const getHost = makeAuditHost({
      method: 'GET',
      url: '/api/v1/products/123',
    });
    filter.catch(new NotFoundException('Produk tidak ditemukan'), getHost.host);
    expect(record).not.toHaveBeenCalled();

    const postHost = makeAuditHost({
      method: 'POST',
      url: '/api/v1/products/123',
    });
    filter.catch(
      new NotFoundException('Produk tidak ditemukan'),
      postHost.host,
    );
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 404, success: false }),
    );
  });
});
