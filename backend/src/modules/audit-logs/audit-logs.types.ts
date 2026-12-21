export const AUDIT_LOGGED_FLAG = '__auditLogged';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'PASSWORD_CHANGE'
  | 'PASSWORD_RESET'
  | 'ACCESS_DENIED'
  | 'FAILED'
  | 'ACTION';

export interface AuditLogRecordInput {
  actorId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  actorRoles?: string[];
  action: AuditAction | string;
  module: string;
  method: string;
  path: string;
  routePattern?: string | null;
  entityId?: string | null;
  statusCode: number;
  success: boolean;
  errorMessage?: string | null;
  requestPayload?: Record<string, unknown> | unknown[] | null;
  queryParams?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  durationMs?: number | null;
}

export interface AuditMetaResponse {
  modules: string[];
  actions: string[];
  actors: { id: string; name: string; email: string | null }[];
}
