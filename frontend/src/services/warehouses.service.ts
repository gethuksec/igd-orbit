import { api, handleApiError } from "./api";

export type WarehouseType = "GOOD" | "BAD";
export type WarehouseScope = "OUTLET" | "SYSTEM";

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  subdistrict?: string | null;
  city?: string | null;
  province?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  contactPerson?: string | null;
  mobilePhone?: string | null;
  isActive: boolean;
  type: WarehouseType;
  scope: WarehouseScope;
  isMarketplace?: boolean | null;
  outletId?: string | null;
  // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
  showOnPos?: boolean | null;
  showOnSr?: boolean | null;
  sector?: string | null;
  outlet?: {
    id: string;
    code: string;
    name: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseInput {
  name: string;
  code?: string;
  type?: WarehouseType;
  scope?: WarehouseScope;
  isMarketplace?: boolean;
  // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
  showOnPos?: boolean;
  showOnSr?: boolean;
  sector?: string;
  outletId?: string | null;
  subdistrict?: string;
  city?: string;
  province?: string;
  address?: string;
  phone?: string;
  email?: string;
  contactPerson?: string;
  mobilePhone?: string;
  isActive?: boolean;
}

export interface WarehouseListResponse {
  data: Warehouse[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface RackRow {
  id: string;
  code: string;
  category: string | null;
  grade: string | null;
  filled: number;
  capacity: number;
  // IGDERP-342 payload additions (optional for old-payload tolerance).
  physicalRackId?: string | null;
  physicalRackCode?: string | null;
  isMarkedFull?: boolean;
  isFull?: boolean;
}

export interface RackItemRow {
  productId: string;
  productName: string;
  quantity: number;
  lastFilled: string;
}

export interface RackDetail extends RackRow {
  items: RackItemRow[];
}

export interface RackCapacity {
  defaultCapacity: number;
  correctionThreshold: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PhysicalAvalonSummary {
  id: string;
  code: string;
  filled: number;
  capacity: number;
  isMarkedFull: boolean;
  isFull: boolean;
  items?: RackItemRow[];
}

export interface PhysicalRackRow {
  id: string;
  code: string;
  letter: string;
  seq: number;
  slotCapacity: number;
  slotUsed: number;
  openSlots: number;
  avalonCount: number;
  filled: number;
  isFull: boolean;
  avalons: PhysicalAvalonSummary[];
}

export interface PhysicalAvalonDetail extends PhysicalAvalonSummary {
  category: string | null;
  grade: string | null;
  items: RackItemRow[];
}

export interface PhysicalRackDetail {
  id: string;
  code: string;
  letter: string;
  seq: number;
  slotCapacity: number;
  slotUsed: number;
  openSlots: number;
  avalons: PhysicalAvalonDetail[];
}

export const warehousesService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    includeInactive?: boolean;
    status?: string;
    outletId?: string;
    type?: WarehouseType;
    scope?: WarehouseScope;
  }): Promise<WarehouseListResponse> {
    try {
      const response = await api.get("/warehouses", { params });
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

  async getById(id: string): Promise<Warehouse> {
    try {
      const response = await api.get(`/warehouses/${id}`);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async create(data: WarehouseInput): Promise<Warehouse> {
    try {
      const response = await api.post("/warehouses", data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: Partial<WarehouseInput>): Promise<Warehouse> {
    try {
      const response = await api.put(`/warehouses/${id}`, data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async getActive(params?: {
    outletId?: string;
    includeSystem?: boolean;
  }): Promise<Pick<Warehouse, "id" | "code" | "name" | "outletId" | "type" | "scope">[]> {
    const response = await api.get("/warehouses/active", { params });
    return response.data.data || response.data;
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/warehouses/${id}`);
    } catch (error: any) {
      throw error;
    }
  },

  // ── Racks (IGDERP-324 R3, central warehouses only) ──
  async listRacks(warehouseId: string, search?: string): Promise<RackRow[]> {
    const response = await api.get(`/warehouses/${warehouseId}/racks`, {
      params: search ? { search } : undefined,
    });
    return response.data.data || response.data;
  },

  async getRack(warehouseId: string, rackId: string): Promise<RackDetail> {
    const response = await api.get(`/warehouses/${warehouseId}/racks/${rackId}`);
    return response.data.data || response.data;
  },

  async getRackDefaultCapacity(): Promise<RackCapacity> {
    const response = await api.get('/warehouses/rack-settings/default-capacity');
    return response.data.data || response.data;
  },

  async setRackDefaultCapacity(defaultCapacity: number, correctionThreshold?: number): Promise<RackCapacity> {
    const response = await api.put('/warehouses/rack-settings/default-capacity', {
      defaultCapacity,
      ...(correctionThreshold !== undefined ? { correctionThreshold } : {}),
    });
    return response.data.data || response.data;
  },

  // ── Avalon actions (IGDERP-342/344) ──
  async markRackFull(warehouseId: string, rackId: string, isMarkedFull: boolean): Promise<RackRow> {
    const response = await api.patch(`/warehouses/${warehouseId}/racks/${rackId}/mark-full`, {
      isMarkedFull,
    });
    return response.data.data || response.data;
  },

  async transferAvalon(
    warehouseId: string,
    rackId: string,
    payload: { productId: string; quantity: number; destRackId?: string; createNew?: boolean },
  ): Promise<{ productId: string; quantity: number; source: RackRow; dest: RackRow }> {
    const response = await api.post(`/warehouses/${warehouseId}/racks/${rackId}/transfer`, payload);
    return response.data.data || response.data;
  },

  async setAvalonCapacity(warehouseId: string, rackId: string, capacity: number): Promise<RackRow> {
    const response = await api.patch(`/warehouses/${warehouseId}/racks/${rackId}/capacity`, {
      capacity,
    });
    return response.data.data || response.data;
  },

  // ── Physical racks (IGDERP-342/345) ──
  async listPhysicalRacks(warehouseId: string, search?: string): Promise<PhysicalRackRow[]> {
    const response = await api.get(`/warehouses/${warehouseId}/physical-racks`, {
      params: search ? { search } : undefined,
    });
    return response.data.data || response.data;
  },

  async getPhysicalRack(warehouseId: string, physicalRackId: string): Promise<PhysicalRackDetail> {
    const response = await api.get(`/warehouses/${warehouseId}/physical-racks/${physicalRackId}`);
    return response.data.data || response.data;
  },

  async createPhysicalRack(warehouseId: string): Promise<PhysicalRackRow> {
    const response = await api.post(`/warehouses/${warehouseId}/physical-racks`);
    return response.data.data || response.data;
  },

  async deleteAvalon(warehouseId: string, rackId: string): Promise<{ id: string; code: string }> {
    const response = await api.delete(`/warehouses/${warehouseId}/racks/${rackId}`);
    return response.data.data || response.data;
  },

  // ── Stock corrections (IGDERP-339) ──
  async requestCorrection(
    warehouseId: string,
    rackId: string,
    payload: { productId: string; newQuantity: number; kind: string; reason: string; notes?: string },
  ): Promise<StockCorrection> {
    const response = await api.post(`/warehouses/${warehouseId}/racks/${rackId}/corrections`, payload);
    return response.data.data || response.data;
  },

  async listRackCorrections(
    warehouseId: string,
    rackId: string,
    productId?: string,
  ): Promise<StockCorrection[]> {
    const response = await api.get(`/warehouses/${warehouseId}/racks/${rackId}/corrections`, {
      params: productId ? { productId } : undefined,
    });
    return response.data.data || response.data;
  },

  async listCorrections(params: Record<string, string | number | undefined>): Promise<CorrectionLogResponse> {
    const response = await api.get('/warehouses/corrections', { params });
    return response.data.data || response.data;
  },

  async approveCorrection(id: string): Promise<StockCorrection> {
    const response = await api.post(`/warehouses/corrections/${id}/approve`);
    return response.data.data || response.data;
  },

  async rejectCorrection(id: string, notes?: string): Promise<StockCorrection> {
    const response = await api.post(`/warehouses/corrections/${id}/reject`, { notes });
    return response.data.data || response.data;
  },

  async exportCorrections(params: Record<string, string | number | undefined>): Promise<Blob> {
    const response = await api.get('/warehouses/corrections/export', { params, responseType: 'blob' });
    return response.data;
  },
};

export const CORRECTION_REASONS = [
  'Salah hitung awal',
  'Selisih opname',
  'Barang rusak ditemukan',
  'Label/kode tertukar',
  'Retur belum tercatat',
  'Lainnya',
] as const;

export type CorrectionKind = 'MISCOUNT' | 'DAMAGE_FOUND';
export type CorrectionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface StockCorrection {
  id: string;
  warehouseId: string;
  rackId: string;
  productId: string;
  oldQuantity: number;
  newQuantity: number;
  kind: CorrectionKind;
  reason: string;
  notes: string | null;
  status: CorrectionStatus;
  approvalThreshold: number;
  requestedBy: string;
  reviewedBy: string | null;
  createdAt: string;
  productName: string | null;
  rackCode: string | null;
  warehouseName: string | null;
  requestedByName: string | null;
  reviewedByName: string | null;
}

export interface CorrectionLogResponse {
  data: StockCorrection[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}
