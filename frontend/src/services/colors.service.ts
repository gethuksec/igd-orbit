import { api, handleApiError } from "./api";

export interface Color {
  id: string;
  code: string;
  name: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ColorListResponse {
  data: Color[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ── XLSX import (3-step: template → preview → confirm) / export ──
export type ColorDuplicateMode = 'overwrite' | 'skip';

export interface ColorImportPreviewRow {
  rowNumber: number;
  rowNumbers: number[];
  name: string;
  code?: string;
  notes?: string;
  isActive?: boolean;
  status?: 'Aktif' | 'Nonaktif';
  action?: 'create' | 'update' | 'skip';
  errors: string[];
}

export interface ColorImportPreview {
  rows: ColorImportPreviewRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
}

export interface ColorImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: Array<{ row: number | string; error: string; label?: string; sublabel?: string }>;
}

export interface ConfirmColorImportPayload {
  fileName: string;
  duplicateMode: ColorDuplicateMode;
  rows: Array<{
    rowNumbers: number[];
    name: string;
    code?: string;
    notes?: string;
    isActive?: boolean;
  }>;
}

export const colorsService = {
  async getAll(params?: {
    page?: number;
    limit?: number;
    search?: string;
    includeInactive?: boolean;
    status?: string;
  }): Promise<ColorListResponse> {
    try {
      const response = await api.get("/colors", { params });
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

  async getById(id: string): Promise<Color> {
    try {
      const response = await api.get(`/colors/${id}`);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async create(data: any): Promise<Color> {
    try {
      const response = await api.post("/colors", data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: any): Promise<Color> {
    try {
      const response = await api.put(`/colors/${id}`, data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/colors/${id}`);
    } catch (error: any) {
      throw error;
    }
  },

  // ── XLSX import: template → preview (read-only) → confirm (writes) ──
  async downloadImportTemplate(): Promise<Blob> {
    const response = await api.get('/colors/import/template', { responseType: 'blob' });
    return response.data;
  },

  async exportColorsXlsx(): Promise<Blob> {
    const response = await api.get('/colors/import/export', { responseType: 'blob' });
    return response.data;
  },

  async previewImport(
    file: File,
    duplicateMode: ColorDuplicateMode = 'overwrite',
  ): Promise<ColorImportPreview> {
    const form = new FormData();
    form.append('file', file);
    form.append('duplicateMode', duplicateMode);
    const response = await api.post('/colors/import/preview', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  async confirmImport(payload: ConfirmColorImportPayload): Promise<ColorImportResult> {
    const response = await api.post('/colors/import/confirm', payload);
    return response.data;
  },
};
