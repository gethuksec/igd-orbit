import { api } from './api';

export type ServiceReportStatusBucket =
  | 'ON PROSES'
  | 'CANCEL'
  | 'READY'
  | 'KOMPLAIN'
  | 'SELESAI DIAMBIL'
  | 'KOMPLAIN DIAMBIL'
  | 'CANCEL DIAMBIL';

export interface TechnicianMonitoringRow {
  technicianId: string; // UUID or "unassigned"
  technicianName: string;
  counts: Record<ServiceReportStatusBucket, number>;
  omset: number;
  spp: number;
  laba: number;
}

export interface TechnicianMonitoringResponse {
  period: { from: string; to: string };
  branchId: string | null;
  summary: {
    totalOmset: number;
    totalSpp: number;
    totalLaba: number;
    statusCounts: Record<ServiceReportStatusBucket, number>;
  };
  rows: TechnicianMonitoringRow[];
}

export interface TechnicianMonitoringParams {
  branchId?: string;
  from?: string;
  to?: string;
}

export const serviceReportsService = {
  async getTechnicianMonitoring(
    params?: TechnicianMonitoringParams,
  ): Promise<TechnicianMonitoringResponse> {
    const response = await api.get<TechnicianMonitoringResponse>('/service-reports/technicians', {
      params,
    });
    return response.data;
  },

  async exportTechnicianMonitoring(params?: TechnicianMonitoringParams): Promise<Blob> {
    const response = await api.get<Blob>('/service-reports/technicians/export', {
      params,
      responseType: 'blob',
    });
    return response.data;
  },
};
