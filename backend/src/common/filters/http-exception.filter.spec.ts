import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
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
