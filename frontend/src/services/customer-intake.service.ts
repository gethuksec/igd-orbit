import { api } from './api';

export interface CustomerIntakeContext {
  outlet: { id: string; code: string; name: string };
}

export interface CustomerIntakeWilayahOption {
  code: string;
  name: string;
}

export interface CustomerIntakePayload {
  queueNumber?: string;
  hasVisitedBefore: boolean;
  name: string;
  nickname: string;
  phone: string;
  alternatePhone?: string;
  gender: 'L' | 'P';
  dateOfBirth?: string;
  religion?: string;
  deviceBrand: string;
  deviceModel: string;
  deviceComplaint?: string;
  province: string;
  city: string;
  subdistrict: string;
  address?: string;
  postalCode?: string;
  email?: string;
  occupation?: string;
  instagram?: string;
  tiktok?: string;
  facebook?: string;
  youtube?: string;
  threads?: string;
  infoSource: string;
}

export interface CustomerIntakeSubmitResult {
  status: 'created' | 'existing';
  visitId: string;
}

const unwrap = <T>(res: { data?: { data?: T } | T }): T => {
  const body = res.data;
  if (body !== null && typeof body === 'object' && 'data' in body) {
    const nested = (body as { data?: T }).data;
    if (nested !== undefined && nested !== null) return nested;
  }
  return body as T;
};
const enc = (token: string) => encodeURIComponent(token);

export const customerIntakeService = {
  getContext(token: string): Promise<CustomerIntakeContext> {
    return api.get(`/customer-intake/${enc(token)}`).then(unwrap);
  },
  getProvinces(token: string): Promise<CustomerIntakeWilayahOption[]> {
    return api.get(`/customer-intake/${enc(token)}/wilayah/provinces`).then(unwrap);
  },
  getRegencies(token: string, provinceCode: string): Promise<CustomerIntakeWilayahOption[]> {
    return api
      .get(`/customer-intake/${enc(token)}/wilayah/regencies`, { params: { provinceCode } })
      .then(unwrap);
  },
  getDistricts(token: string, regencyCode: string): Promise<CustomerIntakeWilayahOption[]> {
    return api
      .get(`/customer-intake/${enc(token)}/wilayah/districts`, { params: { regencyCode } })
      .then(unwrap);
  },
  submit(token: string, payload: CustomerIntakePayload): Promise<CustomerIntakeSubmitResult> {
    return api.post(`/customer-intake/${enc(token)}`, payload).then(unwrap);
  },
};
