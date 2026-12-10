import { api, handleApiError } from "./api";

export interface PaymentMethod {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  isSystem?: boolean;
  showInPos: boolean;
  showInSr: boolean;
  showInService: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentMethodListResponse {
  data: PaymentMethod[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const paymentMethodsService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    includeInactive?: boolean;
    status?: string;
  }): Promise<PaymentMethodListResponse> {
    try {
      const response = await api.get("/payment-methods", { params });
      return response.data;
    } catch (error: any) {
      return handleApiError(error, {
        data: [],
        meta: {
          page: params?.page || 1,
          limit: params?.limit || 20,
          total: 0,
          totalPages: 0,
        },
      });
    }
  },

  async getById(id: string): Promise<PaymentMethod> {
    try {
      const response = await api.get(`/payment-methods/${id}`);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  /**
   * IGDERP-388: live methods for a transaction-entry surface
   * (pos -> POS Metode Bayar dropdown, sr -> Retur refund-method picker,
   * service -> Smart Repair Terima Pembayaran dialog).
   */
  async getActive(
    surface?: "pos" | "sr" | "service" | "all",
  ): Promise<Array<{ id: string; code: string; name: string }>> {
    try {
      const response = await api.get("/payment-methods/active", {
        params: surface ? { surface } : {},
      });
      return response.data.data || response.data || [];
    } catch (error: any) {
      return [];
    }
  },

  async create(data: any): Promise<PaymentMethod> {
    try {
      const response = await api.post("/payment-methods", data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: any): Promise<PaymentMethod> {
    try {
      const response = await api.put(`/payment-methods/${id}`, data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/payment-methods/${id}`);
    } catch (error: any) {
      throw error;
    }
  },
};
