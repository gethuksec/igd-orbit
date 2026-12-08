import { api, handleApiError } from "./api";

export interface CustomerType {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export const CUSTOMER_TYPE_FALLBACK = [
  { value: 'retail', label: 'Retail' },
  { value: 'wholesale', label: 'Wholesale' },
  { value: 'corporate', label: 'Corporate' },
];

/** Map master rows to select options (codes are canonical uppercase). */
export function toCustomerTypeOptions(
  rows: CustomerType[] | undefined,
): { value: string; label: string }[] {
  if (!rows || rows.length === 0) return CUSTOMER_TYPE_FALLBACK;
  return rows.map((t) => ({
    value: t.code.trim().toLowerCase(),
    label: t.name,
  }));
}

export interface CustomerTypeListResponse {
  data: CustomerType[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const customerTypesService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    includeInactive?: boolean;
    status?: string;
    kind?: 'customer' | 'sales';
  }): Promise<CustomerTypeListResponse> {
    try {
      const response = await api.get("/customer-types", { params });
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

  async getById(id: string): Promise<CustomerType> {
    try {
      const response = await api.get(`/customer-types/${id}`);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async create(data: any): Promise<CustomerType> {
    try {
      const response = await api.post("/customer-types", data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: any): Promise<CustomerType> {
    try {
      const response = await api.put(`/customer-types/${id}`, data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/customer-types/${id}`);
    } catch (error: any) {
      throw error;
    }
  },
};
