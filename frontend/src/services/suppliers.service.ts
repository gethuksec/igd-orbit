import { api, handleApiError } from './api';

// IGDERP-381: suppliers live in their own table. Supplier-only terminology —
// no customerCode/customerType/tier/credit/branch fields.
export interface Supplier {
  id: string;
  supplierCode: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  // Live aggregates from GET /suppliers (IGDERP-312) — 0 when no open POs/returns
  totalHutang?: number; // Σ open PO totals (ordered / partially_received / received)
  totalPiutang?: number; // Σ completed purchase-return credit
  stokTerhutang?: number; // Σ outstanding PO item qty (ordered - received)
  isActive: boolean;
  contactPerson?: string;
  alternatePhone?: string;
  subdistrict?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
  idType?: string;
  idNumber?: string;
  taxId?: string;
  taxName?: string;
  taxIdType?: string;
  taxAddress?: string;
  idTKU?: string;
  taxTransactionDetail?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierListResponse {
  data: Supplier[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const suppliersService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    sort?: string;
    order?: 'asc' | 'desc';
    status?: 'active' | 'inactive';
  }): Promise<SupplierListResponse> {
    try {
      const apiParams: any = {
        page: params?.page,
        limit: params?.limit,
        search: params?.search,
        sort: params?.sort || 'createdAt',
        order: params?.order || 'desc',
      };

      if (params?.status) {
        apiParams['filter[isActive]'] = params.status === 'active';
        apiParams['filter[status]'] = params.status;
      }

      const response = await api.get('/suppliers', { params: apiParams });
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

  async getById(id: string): Promise<Supplier> {
    try {
      const response = await api.get(`/suppliers/${id}`);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async create(data: any): Promise<Supplier> {
    try {
      const response = await api.post('/suppliers', data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: any): Promise<Supplier> {
    try {
      const response = await api.put(`/suppliers/${id}`, data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/suppliers/${id}`);
    } catch (error: any) {
      throw error;
    }
  },
};
