import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { AuditLogsService } from './audit-logs.service';
import { AUDIT_LOGGED_FLAG } from './audit-logs.types';
import {
  deriveAction,
  extractClientIp,
  extractEntityId,
  extractModule,
  isWriteMethod,
  normalizePath,
  sanitizeQueryParams,
  sanitizeRequestPayload,
  shouldSkipRefreshSuccess,
} from './audit-sanitizer.util';

interface ActorInfo {
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRoles: string[];
}

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<any>();
    const res = http.getResponse<any>();
    const method = (req.method || 'GET').toUpperCase();

    if (!isWriteMethod(method)) {
      return next.handle();
    }

    const startedAt = Date.now();

    return next.handle().pipe(
      tap((responseBody) => {
        const path = normalizePath(req.originalUrl || req.url || '/');
        const statusCode = res?.statusCode || 200;
        (req as any)[AUDIT_LOGGED_FLAG] = true;

        if (shouldSkipRefreshSuccess(method, path, statusCode)) {
          return;
        }

        const actor = this.resolveSuccessActor(req, path, responseBody);

        void this.auditLogsService.record({
          actorId: actor.actorId,
          actorName: actor.actorName,
          actorEmail: actor.actorEmail,
          actorRoles: actor.actorRoles,
          action: deriveAction(method, path, statusCode),
          module: extractModule(path),
          method,
          path,
          routePattern: this.resolveRoutePattern(req),
          entityId: extractEntityId(req.params, responseBody),
          statusCode,
          success: true,
          errorMessage: null,
          requestPayload: sanitizeRequestPayload(req.body, req.file, req.files),
          queryParams: sanitizeQueryParams(req.query),
          ipAddress: extractClientIp(req),
          userAgent: this.resolveUserAgent(req),
          durationMs: Date.now() - startedAt,
        });
      }),
      catchError((err) => {
        const path = normalizePath(req.originalUrl || req.url || '/');
        (req as any)[AUDIT_LOGGED_FLAG] = true;

        const statusCode =
          err instanceof HttpException
            ? err.getStatus()
            : typeof err?.status === 'number'
              ? err.status
              : 500;
        const errorMessage = this.extractErrorMessage(err);
        const actor = this.resolveErrorActor(req, path);

        void this.auditLogsService.record({
          actorId: actor.actorId,
          actorName: actor.actorName,
          actorEmail: actor.actorEmail,
          actorRoles: actor.actorRoles,
          action: deriveAction(method, path, statusCode),
          module: extractModule(path),
          method,
          path,
          routePattern: this.resolveRoutePattern(req),
          entityId: extractEntityId(req.params),
          statusCode,
          success: false,
          errorMessage,
          requestPayload: sanitizeRequestPayload(req.body, req.file, req.files),
          queryParams: sanitizeQueryParams(req.query),
          ipAddress: extractClientIp(req),
          userAgent: this.resolveUserAgent(req),
          durationMs: Date.now() - startedAt,
        });

        return throwError(() => err);
      }),
    );
  }

  private resolveSuccessActor(
    req: any,
    path: string,
    responseBody: any,
  ): ActorInfo {
    if (req.user) {
      const user = req.user;
      return {
        actorId: user.id ?? null,
        actorName: user.fullName || user.username || user.email || null,
        actorEmail: user.email ?? null,
        actorRoles: user.roles || [],
      };
    }

    if (
      path.toLowerCase().endsWith('/auth/login') &&
      responseBody?.user
    ) {
      const user = responseBody.user;
      return {
        actorId: user.id ?? null,
        actorName: user.fullName || user.username || user.email || null,
        actorEmail: user.email ?? null,
        actorRoles:
          user.roles || (user.role?.code ? [user.role.code] : []),
      };
    }

    return {
      actorId: null,
      actorName: null,
      actorEmail: null,
      actorRoles: [],
    };
  }

  private resolveErrorActor(req: any, path: string): ActorInfo {
    if (req.user) {
      const user = req.user;
      return {
        actorId: user.id ?? null,
        actorName: user.fullName || user.username || user.email || null,
        actorEmail: user.email ?? null,
        actorRoles: user.roles || [],
      };
    }

    if (path.toLowerCase().endsWith('/auth/login')) {
      return {
        actorId: null,
        actorName: null,
        actorEmail: req.body?.email || req.body?.username || null,
        actorRoles: [],
      };
    }

    return {
      actorId: null,
      actorName: null,
      actorEmail: null,
      actorRoles: [],
    };
  }

  private resolveRoutePattern(req: any): string | null {
    return req.baseUrl && req.route?.path
      ? req.baseUrl + req.route.path
      : req.route?.path || null;
  }

  private resolveUserAgent(req: any): string | null {
    const header = req.headers?.['user-agent'];
    if (typeof header === 'string') {
      return header;
    }
    if (Array.isArray(header)) {
      return header.join(', ');
    }
    return null;
  }

  private extractErrorMessage(err: any): string {
    if (err instanceof HttpException) {
      const response = err.getResponse();
      if (typeof response === 'string') {
        return response;
      }
      if (response && typeof response === 'object') {
        const message = (response as any).message;
        if (Array.isArray(message)) {
          return message.join(', ');
        }
        if (typeof message === 'string' && message) {
          return message;
        }
      }
    }

    if (typeof err?.message === 'string' && err.message) {
      return err.message;
    }

    return 'Internal server error';
  }
}
