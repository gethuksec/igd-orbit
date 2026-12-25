import { api } from './api';

export interface CompanySettings {
  posTransferOutletEnabled: boolean;
}

export const companySettingsService = {
  async getCompanySettings(): Promise<CompanySettings> {
    const response = await api.get('/company-settings');
    return response.data;
  },

  async updateCompanySettings(data: {
    posTransferOutletEnabled?: boolean;
  }): Promise<CompanySettings> {
    const response = await api.patch('/company-settings', data);
    return response.data;
  },
};
