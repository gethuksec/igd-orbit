import { api } from './api';

export interface WilayahOption {
  code: string;
  name: string;
}

export interface DistrictSearchHit extends WilayahOption {
  regencyCode: string;
  regencyName: string;
  provinceName: string;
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

  /**
   * Nasional kecamatan search — each hit carries its regency/province so
   * callers can render `Kecamatan (Kabupaten)`. Min 2 chars (server-enforced).
   */
  async searchDistricts(q: string, limit = 20): Promise<DistrictSearchHit[]> {
    const query = (q || '').trim();
    if (query.length < 2) return [];
    const response = await api.get('/wilayah/districts/search', { params: { q: query, limit } });
    return response.data;
  },
};
