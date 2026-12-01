import { api } from "./api";

export interface ProductGrade {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

// IGDERP-333 — global product grade master (one list for every category).
export const productGradesService = {
  async list(params?: { activeOnly?: boolean; search?: string }): Promise<ProductGrade[]> {
    try {
      const response = await api.get("/product-grades", {
        params: {
          ...(params?.activeOnly ? { activeOnly: "true" } : {}),
          ...(params?.search ? { search: params.search } : {}),
        },
      });
      return response.data.data || response.data || [];
    } catch (error: any) {
      throw error;
    }
  },

  async generateCode(): Promise<{ code: string }> {
    try {
      const response = await api.get("/product-grades/generate-code");
      return response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async create(data: any): Promise<ProductGrade> {
    try {
      const response = await api.post("/product-grades", data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async update(id: string, data: any): Promise<ProductGrade> {
    try {
      const response = await api.put(`/product-grades/${id}`, data);
      return response.data.data || response.data;
    } catch (error: any) {
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await api.delete(`/product-grades/${id}`);
    } catch (error: any) {
      throw error;
    }
  },
};
