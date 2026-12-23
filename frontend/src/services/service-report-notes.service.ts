import { api } from '@/services/api';

export type ServiceReportStatusBucket =
  | 'ON PROSES'
  | 'CANCEL'
  | 'READY'
  | 'KOMPLAIN'
  | 'SELESAI DIAMBIL'
  | 'KOMPLAIN DIAMBIL'
  | 'CANCEL DIAMBIL';

export interface ServiceReportNoteRow {
  id: string;
  serviceNumber: string;
  status: string;
  statusBucket: ServiceReportStatusBucket;
  customerName: string;
  customerPhone: string;
  receivedDate: string;
  outDate: string | null;
  csName: string;
  lastUserUpdate: string;
  deviceUnit: string;
  imeiSerial: string;
  complaint: string;
  technicianId: string | null;
  technicianName: string;
}

export interface ServiceReportNotesResponse {
  period: { from: string; to: string };
  filterMeta: {
    technicianName: string | null;
    branchName: string | null;
    statusBucket: string | null;
  };
  data: ServiceReportNoteRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ServiceReportNotesParams {
  branchId?: string;
  from?: string;
  to?: string;
  technicianId?: string;
  statusBucket?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export const serviceReportNotesService = {
  async getNotes(params?: ServiceReportNotesParams): Promise<ServiceReportNotesResponse> {
    const response = await api.get<ServiceReportNotesResponse>('/service-reports/notes', { params });
    return response.data;
  },
};
