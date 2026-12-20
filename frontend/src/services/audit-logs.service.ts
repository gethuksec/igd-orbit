import { api, handleApiError } from './api';

export interface AuditLogEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRoles: string[];
  action: string;
  module: string;
  method: string;
  path: string;
  routePattern: string | null;
  entityId: string | null;
  statusCode: number;
  success: boolean;
  errorMessage: string | null;
  requestPayload: Record<string, unknown> | unknown[] | null;
  queryParams: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  durationMs: number | null;
}

export interface AuditLogListParams {
  search?: string;
  actorId?: string;
  module?: string;
  action?: string;
  method?: string;
  status?: 'success' | 'failed' | 'denied' | '';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface AuditLogListResponse {
  data: AuditLogEntry[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface AuditLogMeta {
  modules: string[];
  actions: string[];
  actors: { id: string; name: string; email: string | null }[];
}

const cleanParams = (params: AuditLogListParams = {}) => {
  const cleaned: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    cleaned[key] = value as string | number;
  }
  return cleaned;
};

export const auditLogsService = {
  async getAll(params: AuditLogListParams = {}): Promise<AuditLogListResponse> {
    try {
      const response = await api.get('/audit-logs', { params: cleanParams(params) });
      if (response.data && response.data.data) {
        return response.data;
      }
      return {
        data: Array.isArray(response.data) ? response.data : [],
        meta: response.data?.meta || { page: 1, limit: 20, total: 0, totalPages: 0 },
      };
    } catch (error) {
      return handleApiError(error, {
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
    }
  },

  async getById(id: string): Promise<AuditLogEntry> {
    try {
      const response = await api.get(`/audit-logs/${id}`);
      return response.data;
    } catch (error) {
      handleApiError(error, {} as AuditLogEntry);
      throw error;
    }
  },

  async getMeta(): Promise<AuditLogMeta> {
    try {
      const response = await api.get('/audit-logs/meta');
      return response.data;
    } catch (error) {
      handleApiError(error, { modules: [], actions: [], actors: [] });
      throw error;
    }
  },

  async exportLogs(params: AuditLogListParams = {}, format: 'xlsx' | 'csv'): Promise<Blob> {
    try {
      const response = await api.get('/audit-logs/export', {
        params: { ...cleanParams(params), format },
        responseType: 'blob',
      });
      return response.data;
    } catch (error) {
      handleApiError(error, new Blob());
      throw error;
    }
  },
};
