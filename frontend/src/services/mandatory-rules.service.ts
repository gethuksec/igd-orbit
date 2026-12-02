import { api, handleApiError } from './api';

export interface MandatoryRuleItem {
  fieldKey: string;
  label: string;
  sortOrder: number;
  isRequired: boolean;
}

export interface MandatoryRulesResponse {
  roleId: string;
  menuKey: string;
  total: number;
  requiredCount: number;
  items: MandatoryRuleItem[];
}

export interface MandatoryMenu {
  key: string;
  label: string;
  totalFields: number;
}

export const mandatoryRulesService = {
  async getMenus(): Promise<MandatoryMenu[]> {
    try {
      const response = await api.get('/mandatory-rules/menus');
      return response.data;
    } catch (error: any) {
      return handleApiError(error, []);
    }
  },

  async getRules(roleId: string, menuKey: string): Promise<MandatoryRulesResponse> {
    try {
      const response = await api.get('/mandatory-rules', { params: { roleId, menu: menuKey } });
      return response.data;
    } catch (error: any) {
      handleApiError(error, { roleId, menuKey, total: 0, requiredCount: 0, items: [] });
      throw error;
    }
  },

  async toggle(data: {
    roleId: string;
    menuKey: string;
    fieldKey: string;
    isRequired: boolean;
  }): Promise<void> {
    try {
      await api.patch('/mandatory-rules', data);
    } catch (error: any) {
      handleApiError(error, undefined);
      throw error;
    }
  },

  async resolve(menuKey: string): Promise<{
    menuKey: string;
    configured: boolean;
    legacy: boolean;
    caps: Record<string, boolean>;
  }> {
    try {
      const response = await api.get('/mandatory-rules/resolve', { params: { menu: menuKey } });
      return response.data;
    } catch (error: any) {
      return handleApiError(error, { menuKey, configured: false, legacy: true, caps: {} });
    }
  },
};
