export enum ServiceReportStatusBucket {
  ON_PROSES = 'ON PROSES',
  CANCEL = 'CANCEL',
  READY = 'READY',
  KOMPLAIN = 'KOMPLAIN',
  SELESAI_DIAMBIL = 'SELESAI DIAMBIL',
  KOMPLAIN_DIAMBIL = 'KOMPLAIN DIAMBIL',
  CANCEL_DIAMBIL = 'CANCEL DIAMBIL',
}

export const SERVICE_REPORT_STATUS_BUCKETS: ServiceReportStatusBucket[] = [
  ServiceReportStatusBucket.ON_PROSES,
  ServiceReportStatusBucket.CANCEL,
  ServiceReportStatusBucket.READY,
  ServiceReportStatusBucket.KOMPLAIN,
  ServiceReportStatusBucket.SELESAI_DIAMBIL,
  ServiceReportStatusBucket.KOMPLAIN_DIAMBIL,
  ServiceReportStatusBucket.CANCEL_DIAMBIL,
];

export interface ServiceReportPeriod {
  from: string;
  to: string;
}

export interface ServiceReportTechnicianRow {
  technicianId: string;
  technicianName: string;
  counts: Record<ServiceReportStatusBucket, number>;
  omset: number;
  spp: number;
  laba: number;
}

export interface ServiceReportTechniciansResponse {
  period: ServiceReportPeriod;
  branchId: string | null;
  summary: {
    totalOmset: number;
    totalSpp: number;
    totalLaba: number;
    statusCounts: Record<ServiceReportStatusBucket, number>;
  };
  rows: ServiceReportTechnicianRow[];
}

export interface ServiceReportNotesQuery {
  branchId?: string;
  from?: string;
  to?: string;
  technicianId?: string;
  statusBucket?: string;
  search?: string;
  page?: number | string;
  limit?: number | string;
}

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
  period: ServiceReportPeriod;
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
