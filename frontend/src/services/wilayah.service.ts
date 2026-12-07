import { api } from './api';

export interface WilayahOption {
  code: string;
  name: string;
}

/**
 * Nasional wilayah cascade (IGDERP-376). Static reference data —
 * callers should cache aggressively (staleTime Infinity).
 */
export const wilayahService = {
  async getProvinces(): Promise<WilayahOption[]> {
    const response = await api.get('/wilayah/provinces');
    return response.data;
  },

  async getRegencies(provinceCode: string): Promise<WilayahOption[]> {
    const response = await api.get('/wilayah/regencies', { params: { provinceCode } });
    return response.data;
  },

  async getDistricts(regencyCode: string): Promise<WilayahOption[]> {
    const response = await api.get('/wilayah/districts', { params: { regencyCode } });
    return response.data;
  },
};
