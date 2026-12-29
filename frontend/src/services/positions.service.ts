import { api, handleApiError } from "./api";

export interface PositionGradePivot {
  isActive: boolean;
  grade: { id: string; code: string; name: string; rank: number };
}

export interface Position {
  id: string;
  code: string;
  name: string;
  rank: number;
  divisionId: string | null;
  departmentId: string | null;
  positionGrades?: PositionGradePivot[];
  minSalary: number | null;
  defaultRoleId: string | null;
  defaultShiftId?: string | null;
  defaultShift?: { id: string; code: string; name: string } | null;
  parentPositionId?: string | null;
  parentPosition?: { id: string; code: string; name: string; rank: number } | null;
  division?: { id: string; code: string; name: string } | null;
  department?: { id: string; code: string; name: string } | null;
  defaultRole?: { id: string; code: string; name: string } | null;
  isActive: boolean;
  // IGDERP-393: jabatan-level staff-picker eligibility (client Q2)
  showOnPosPicker?: boolean;
  showOnSrPicker?: boolean;
  showOnTechnicianPicker?: boolean;
  showOnStockRequestPicker?: boolean;
  _count?: { employees: number };
  createdAt: string;
  updatedAt: string;
}

export interface PositionListResponse {
  data: Position[];
  meta?: { page: number; limit: number; total: number; totalPages: number };
  total?: number;
}

export const positionsService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    rank?: number;
    includeInactive?: boolean;
  }): Promise<PositionListResponse> {
    try {
      const response = await api.get("/positions", { params });
      const body = response.data;
      if (Array.isArray(body?.data)) return body;
      return {
        data: body?.data ?? [],
        meta: body?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 0 },
      };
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

  async getById(id: string): Promise<Position> {
    const response = await api.get(`/positions/${id}`);
    return response.data.data || response.data;
  },

  async create(data: any): Promise<Position> {
    const response = await api.post("/positions", data);
    return response.data.data || response.data;
  },

  async update(id: string, data: any): Promise<Position> {
    const response = await api.put(`/positions/${id}`, data);
    return response.data.data || response.data;
  },

  /** Replace the allowed grade rungs of a title (IGDERP-380 pivot). */
  async updateGrades(id: string, gradeIds: string[]): Promise<Position> {
    const response = await api.put(`/positions/${id}/grades`, { gradeIds });
    return response.data.data || response.data;
  },

  async getGrades(id: string): Promise<{
    positionId: string;
    titleCode: string;
    rank: number;
    grades: { id: string; code: string; name: string; rank: number }[];
    rungs: { id: string; code: string; name: string; rank: number; allowed: boolean; active: boolean }[];
    positions: never[];
  }> {
    const response = await api.get(`/positions/${id}/grades`);
    return response.data.data || response.data;
  },

  async delete(id: string): Promise<void> {
    await api.delete(`/positions/${id}`);
  },
};
