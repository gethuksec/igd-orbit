import { api, handleApiError } from './api';

export type BranchType = 'SALES' | 'NON_SALES';

export interface Branch {
  id: string;
  code: string;
  name: string;
  type?: BranchType;
  outletLevel?: number;
  latitude?: number | null;
  longitude?: number | null;
  attendanceRadiusM?: number | null;
  group?: string;
  phone?: string;
  email?: string;
  address?: string;
  subdistrict?: string;
  city?: string;
  province?: string;
  director?: string;
  contactPerson?: string;
  mobilePhone?: string;
  printHeaderTitle?: string | null;
  printHeaderSubtitle?: string | null;
  printLogoContentUrl?: string | null;
  linkedCustomer?: { id: string; customerCode: string; name: string } | null;
  linkedSupplier?: { id: string; supplierCode: string; name: string } | null;
  headOfServiceId?: string;
  headOfService?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
  } | null;
  isActive: boolean;
  operatingHours?: Record<string, any>;
  intakeToken?: string | null;
  intakeSlug?: string | null;
  intakePath?: string | null;
  userCount?: number;
  productStockCount?: number;
  salesTransactionCount?: number;
  serviceOrderCount?: number;
  stockMovementCount?: number;
  stockTransferFromCount?: number;
  stockTransferToCount?: number;
  stockOpnameCount?: number;
  employeeCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBranchDto {
  name: string;
  code?: string;
  type?: BranchType;
  outletLevel?: number;
  latitude?: number | null;
  longitude?: number | null;
  attendanceRadiusM?: number | null;
  group?: string;
  phone?: string;
  email?: string;
  address?: string;
  subdistrict?: string;
  city?: string;
  province?: string;
  director?: string;
  contactPerson?: string;
  mobilePhone?: string;
  printHeaderTitle?: string | null;
  printHeaderSubtitle?: string | null;
  headOfServiceId?: string | null;
  isActive?: boolean;
  operatingHours?: Record<string, any>;
}

export type UpdateBranchDto = Partial<CreateBranchDto>;

export interface UpdateInternalEntitiesDto {
  customerId?: string | null;
  supplierId?: string | null;
  autoCreateCustomer?: boolean;
  autoCreateSupplier?: boolean;
}

export interface UpdateInternalEntitiesResult {
  branchId: string;
  linkedCustomer: Branch['linkedCustomer'];
  linkedSupplier: Branch['linkedSupplier'];
}

export interface EnsureIntakeTokenResult {
  branchId: string;
  branchCode: string;
  branchName: string;
  intakeToken: string;
  intakeSlug: string;
  intakePath: string;
  created: boolean;
}

export interface BackfillIntakeTokensResult {
  processed: number;
  backfilled: number;
}

export interface BranchListResponse {
  data: Branch[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface BranchListParams {
  page?: number;
  limit?: number;
  search?: string;
  includeInactive?: boolean;
  status?: string;
  type?: BranchType | 'all';
}

export const branchesService = {
  async getAll(params?: BranchListParams): Promise<BranchListResponse> {
    try {
      const queryParams: any = { ...(params || {}) };
      const response = await api.get('/branches/list', { params: queryParams });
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

  async getList(params?: BranchListParams): Promise<BranchListResponse> {
    return branchesService.getAll(params);
  },

  /** Active branches for dropdowns — public endpoint, array response (role-safe) */
  async getActive(params?: { salesOnly?: boolean; type?: BranchType }): Promise<Branch[]> {
    try {
      const queryParams: any = { ...(params || {}) };
      const response = await api.get('/branches', { params: queryParams });
      const data = Array.isArray(response.data) ? response.data : response.data?.data || [];
      return data.filter((b: any) => b.isActive !== false);
    } catch (error: any) {
      return [];
    }
  },

  async getById(id: string): Promise<Branch> {
    try {
      const response = await api.get(`/branches/${id}`);
      return response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async create(data: CreateBranchDto): Promise<Branch> {
    try {
      const response = await api.post('/branches', data);
      return response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: UpdateBranchDto): Promise<Branch> {
    try {
      const response = await api.put(`/branches/${id}`, data);
      return response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async updateInternalEntities(
    branchId: string,
    payload: UpdateInternalEntitiesDto,
  ): Promise<UpdateInternalEntitiesResult> {
    try {
      const response = await api.patch(`/branches/${branchId}/internal-entities`, payload);
      return response.data?.data ?? response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/branches/${id}`);
    } catch (error: any) {
      throw error;
    }
  },

  async uploadPrintLogo(branchId: string, file: File): Promise<Branch> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await api.post(`/branches/${branchId}/print-logo`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data?.data ?? response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async deletePrintLogo(branchId: string): Promise<Branch> {
    try {
      const response = await api.delete(`/branches/${branchId}/print-logo`);
      return response.data?.data ?? response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async ensureIntakeToken(id: string): Promise<EnsureIntakeTokenResult> {
    const response = await api.post(`/branches/${id}/intake-token`);
    return response.data?.data ?? response.data;
  },

  async backfillIntakeTokens(): Promise<BackfillIntakeTokensResult> {
    const response = await api.post('/branches/backfill-intake');
    return response.data?.data ?? response.data;
  },

  async getDetailedStats(id: string): Promise<any> {
    try {
      const response = await api.get(`/branches/${id}/stats`);
      return response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async getHSUsers(): Promise<Array<{ id: string; name: string; email: string; phone?: string }>> {
    try {
      const response = await api.get('/branches/hs-users/list');
      return response.data;
    } catch (error: any) {
      throw error;
    }
  },
};

