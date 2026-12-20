import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuditLogsService } from '../../modules/audit-logs/audit-logs.service';
import { AUDIT_LOGGED_FLAG } from '../../modules/audit-logs/audit-logs.types';
import {
  deriveAction,
  extractClientIp,
  extractEntityId,
  extractModule,
  isWriteMethod,
  normalizePath,
  sanitizeQueryParams,
  sanitizeRequestPayload,
} from '../../modules/audit-logs/audit-sanitizer.util';

/**
 * Global HTTP Exception Filter
 * Catches all HTTP exceptions and logs them properly
 */
@Catch()
@Injectable()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(
    @Optional() private readonly auditLogsService?: AuditLogsService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let error: string | object = 'Internal Server Error';

    let requiredRoles: string[] | undefined;

    // Body-parser errors (e.g. PayloadTooLargeError from the JSON limit) are
    // plain Errors, not HttpExceptions — without this branch they surfaced as
    // 500 "request entity too large", which reads like a server crash. They
    // carry their own status (413/400), so honour it and give a useful
    // message instead of the raw parser text.
    const bodyParserError = exception as any;
    const isBodyParserError =
      !(exception instanceof HttpException) &&
      !!bodyParserError &&
      (bodyParserError.type === 'entity.too.large' ||
        bodyParserError.type === 'entity.parse.failed') &&
      typeof bodyParserError.status === 'number';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      
      // Extract requiredRoles from exception if available
      requiredRoles = (exception as any).requiredRoles;
      
      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        error = exceptionResponse;
      } else if (typeof exceptionResponse === 'object') {
        message = (exceptionResponse as any).message || exception.message;
        error = exceptionResponse;
      }
    } else if (isBodyParserError) {
      status = bodyParserError.status;
      message =
        bodyParserError.type === 'entity.too.large'
          ? 'Payload terlalu besar — kurangi jumlah baris per kiriman'
          : 'Body request tidak valid (JSON rusak)';
      error = bodyParserError.type;
      this.logger.error(
        `Body parser rejected payload: ${bodyParserError.type} (limit ${bodyParserError.limit ?? 'n/a'} bytes)`,
        undefined,
        `${request.method} ${request.url}`,
      );
    } else if (exception instanceof Error) {
      message = exception.message;
      error = exception.name;
      
      // Log full error for debugging
      this.logger.error(
        `Unhandled exception: ${exception.message}`,
        exception.stack,
        `${request.method} ${request.url}`,
      );
    }

    // Log the error
    this.logger.error(
      `${request.method} ${request.url} - ${status} - ${message}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    // Pre-interceptor failure logging (e.g. guard 401/403, body-parser 413/400,
    // 5xx) — skip if the interceptor already recorded this request.
    if (
      this.auditLogsService &&
      !(request as any)[AUDIT_LOGGED_FLAG]
    ) {
      const rawPath = request.originalUrl || request.url || '/';
      const method = (request.method || 'GET').toUpperCase();
      const shouldLog =
        (isWriteMethod(method) ||
          status === 401 ||
          status === 403 ||
          status >= 500) &&
        (rawPath.startsWith('/api/') || !rawPath.startsWith('/assets'));

      if (shouldLog) {
        (request as any)[AUDIT_LOGGED_FLAG] = true;
        const path = normalizePath(rawPath);
        const req = request as any;
        const user = req.user;
        const body = req.body;
        const loginFallbackEmail = rawPath.includes('/auth/login')
          ? body?.email || body?.username || null
          : null;
        const actorId = user?.id ?? user?.sub ?? null;
        const actorName =
          user?.name ?? user?.fullName ?? user?.username ?? null;
        const actorEmail = user?.email ?? loginFallbackEmail;
        const actorRoles: string[] = Array.isArray(user?.roles)
          ? user.roles
              .map((role: any) =>
                typeof role === 'string'
                  ? role
                  : role?.name ?? role?.code ?? '',
              )
              .filter(Boolean)
          : user?.role
            ? [
                typeof user.role === 'string'
                  ? user.role
                  : user.role.name ?? user.role.code ?? '',
              ].filter(Boolean)
            : [];
        const routePattern =
          req.baseUrl && req.route?.path
            ? req.baseUrl + req.route.path
            : req.route?.path || null;

        void this.auditLogsService.record({
          actorId,
          actorName,
          actorEmail,
          actorRoles,
          action: deriveAction(method, path, status),
          module: extractModule(path),
          method,
          path,
          routePattern,
          entityId: extractEntityId(req.params),
          statusCode: status,
          success: false,
          errorMessage:
            typeof message === 'string' ? message : JSON.stringify(message),
          requestPayload: sanitizeRequestPayload(req.body, req.file, req.files),
          queryParams: sanitizeQueryParams(req.query),
          ipAddress: extractClientIp(request),
          userAgent: request.headers?.['user-agent'] || null,
          durationMs: null,
        });
      }
    }

    const responseBody: any = {
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      message,
      ...(typeof error === 'object' ? error : { error }),
    };

    // Include required roles in 403 Forbidden responses
    if (status === 403 && requiredRoles) {
      responseBody.requiredRoles = requiredRoles;
    }

    response.status(status).json(responseBody);
  }
}

