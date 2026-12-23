import { api } from './api';

export interface ServiceReportNoteDetailOrder {
  id: string;
  serviceNumber: string;
  status: string;
  statusBucket: string;
  branchId: string;
  customerName: string;
  customerPhone: string;
  deviceUnit: string;
  imeiSerial: string;
  kerusakan: string;
  keterangan: string;
  kelengkapan: string;
  kondisiUnit: string;
  note: string;
  technicianName: string;
  estimasiBiaya: number;
  garansi: string;
  tanggalMasuk: string;
  tanggalKeluar: string | null;
  namaPengambil: string | null;
}

export interface ServiceReportPartItem {
  id: string;
  purchaseType: 'internal' | 'external';
  productId: string;
  itemName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
}

export interface ServiceReportConfirmationRow {
  id: string;
  status: string;
  media: string;
  message: string;
  timestamp: string;
  csName: string;
}

export interface ServiceReportNoteDetailResponse {
  order: ServiceReportNoteDetailOrder;
  parts: ServiceReportPartItem[];
  sparepartSummary: {
    internal: number;
    external: number;
    total: number;
    serviceFee: number;
    laba: number;
  };
  confirmations: ServiceReportConfirmationRow[];
}

export const serviceReportDetailService = {
  async getById(id: string): Promise<ServiceReportNoteDetailResponse> {
    const response = await api.get(`/service-reports/notes/${id}`);
    return response.data?.data ?? response.data;
  },
};

export default serviceReportDetailService;
