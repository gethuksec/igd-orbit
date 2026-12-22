import { api } from './api';

export interface NotificationItem {
  id: string;
  userId: string;
  type: string;
  category: string;
  priority: string;
  title: string;
  body: string;
  actionUrl: string | null;
  mobileUrl: string | null;
  entityType: string | null;
  entityId: string | null;
  branchId: string | null;
  metadata: Record<string, any> | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  data: NotificationItem[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  unreadCount: number;
}

export interface NotificationPreference {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  mutedCategories: string[];
}

export interface NotificationRuleItem {
  eventType: string;
  category: string;
  label: string;
  description: string;
  isEnabled: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  configured: boolean;
}

export interface NotificationChannelStatus {
  push: { configured: boolean; subject: string | null };
  email: { configured: boolean; host: string | null; from: string | null };
}

export interface NotificationDeliveryLogItem {
  id: string;
  notificationId: string | null;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  eventType: string;
  channel: 'push' | 'email';
  status: 'sent' | 'failed' | 'skipped';
  target: string | null;
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
}

export interface NotificationDeliveryLogResponse {
  data: NotificationDeliveryLogItem[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

// Responses may be returned directly or wrapped in a `{ data: ... }` envelope.
// List responses legitimately have a `data` array plus `meta`, so keep those intact.
const unwrap = <T>(response: { data: any }): T => {
  const body = response.data;
  if (
    body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    body.data !== undefined &&
    body.meta === undefined &&
    body.unreadCount === undefined
  ) {
    return body.data as T;
  }
  return body as T;
};

export const notificationsService = {
  async list(params?: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
    category?: string;
  }): Promise<NotificationListResponse> {
    const response = await api.get('/notifications', { params });
    return unwrap<NotificationListResponse>(response);
  },

  async getUnreadCount(): Promise<{ unreadCount: number }> {
    const response = await api.get('/notifications/unread-count');
    return unwrap<{ unreadCount: number }>(response);
  },

  async markAsRead(id: string): Promise<{ id: string; readAt: string; unreadCount: number }> {
    const response = await api.patch(`/notifications/${id}/read`);
    return unwrap<{ id: string; readAt: string; unreadCount: number }>(response);
  },

  async markAllAsRead(): Promise<{ updated: number; unreadCount: number }> {
    const response = await api.patch('/notifications/read-all');
    return unwrap<{ updated: number; unreadCount: number }>(response);
  },

  async getPreferences(): Promise<NotificationPreference> {
    const response = await api.get('/notifications/preferences');
    return unwrap<NotificationPreference>(response);
  },

  async updatePreferences(dto: Partial<NotificationPreference>): Promise<NotificationPreference> {
    const response = await api.put('/notifications/preferences', dto);
    return unwrap<NotificationPreference>(response);
  },

  async getVapidPublicKey(): Promise<{ publicKey: string | null; enabled: boolean }> {
    const response = await api.get('/notifications/push/vapid-public-key');
    return unwrap<{ publicKey: string | null; enabled: boolean }>(response);
  },

  async subscribePush(payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
  }): Promise<{ id: string; endpoint: string }> {
    const response = await api.post('/notifications/push/subscribe', payload);
    return unwrap<{ id: string; endpoint: string }>(response);
  },

  async unsubscribePush(endpoint: string): Promise<{ deleted: boolean }> {
    const response = await api.delete('/notifications/push/subscribe', { data: { endpoint } });
    return unwrap<{ deleted: boolean }>(response);
  },

  async sendTest(): Promise<{
    ok: boolean;
    channels: { inApp: boolean; push: boolean; email: boolean };
  }> {
    const response = await api.post('/notifications/test');
    return unwrap<{
      ok: boolean;
      channels: { inApp: boolean; push: boolean; email: boolean };
    }>(response);
  },

  async listRules(): Promise<NotificationRuleItem[]> {
    const response = await api.get('/notifications/rules');
    return unwrap<NotificationRuleItem[]>(response);
  },

  async updateRule(
    eventType: string,
    dto: Partial<
      Pick<NotificationRuleItem, 'isEnabled' | 'inAppEnabled' | 'pushEnabled' | 'emailEnabled'>
    >
  ): Promise<NotificationRuleItem> {
    const response = await api.patch(`/notifications/rules/${encodeURIComponent(eventType)}`, dto);
    return unwrap<NotificationRuleItem>(response);
  },

  async getChannelStatus(): Promise<NotificationChannelStatus> {
    const response = await api.get('/notifications/channel-status');
    return unwrap<NotificationChannelStatus>(response);
  },

  async listDeliveryLogs(params?: {
    page?: number;
    limit?: number;
    channel?: string;
    status?: string;
  }): Promise<NotificationDeliveryLogResponse> {
    const response = await api.get('/notifications/delivery-logs', { params });
    return unwrap<NotificationDeliveryLogResponse>(response);
  },
};

// ---------------------------------------------------------------------------
// Browser Web Push helpers
// ---------------------------------------------------------------------------

export function isBrowserPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function subscribeBrowserPush(): Promise<{ ok: boolean; reason?: string }> {
  if (!isBrowserPushSupported()) {
    return { ok: false, reason: 'Push notifications are not supported in this browser' };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, reason: 'Notification permission was not granted' };
    }

    const vapid = await notificationsService.getVapidPublicKey();
    if (!vapid.enabled || !vapid.publicKey) {
      return { ok: false, reason: 'Push notifications are not configured on the server' };
    }

    const registration = await navigator.serviceWorker.ready;
    const applicationServerKey = urlBase64ToUint8Array(vapid.publicKey);
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });

    const p256dh = arrayBufferToBase64Url(subscription.getKey('p256dh'));
    const auth = arrayBufferToBase64Url(subscription.getKey('auth'));

    await notificationsService.subscribePush({
      endpoint: subscription.endpoint,
      keys: { p256dh, auth },
      userAgent: navigator.userAgent,
    });

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : 'Failed to subscribe to push notifications',
    };
  }
}

export async function unsubscribeBrowserPush(): Promise<void> {
  if (!isBrowserPushSupported()) return;

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  await notificationsService.unsubscribePush(subscription.endpoint);
  await subscription.unsubscribe();
}
