export type NotificationCategory =
  | 'hr'
  | 'purchasing'
  | 'inventory'
  | 'service'
  | 'system';

export type NotificationPriority = 'normal' | 'high';

export interface NotificationCatalogEntry {
  eventType: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  label: string;
  description: string;
  defaultInApp: boolean;
  defaultPush: boolean;
  defaultEmail: boolean;
}

export interface DispatchNotificationInput {
  eventType: string;
  recipientUserIds?: string[];
  userIds?: string[];
  recipientIds?: string[];
  recipients?: string[];
  userId?: string;
  actorId?: string | null;
  title: string;
  body: string;
  actionUrl?: string | null;
  mobileUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  branchId?: string | null;
  metadata?: Record<string, any> | null;
  dedupeKey?: string | null;
  priority?: NotificationPriority;
}

export interface NotificationJobData {
  notificationId?: string | null;
  userId: string;
  eventType: string;
  category?: string | null;
  priority?: string | null;
  title: string;
  body: string;
  actionUrl?: string | null;
  mobileUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  branchId?: string | null;
  dedupeKey?: string | null;
  metadata?: Record<string, any> | null;
  attempts?: number;
}

export interface EffectiveNotificationRule {
  eventType: string;
  category: string;
  priority: NotificationPriority;
  isEnabled: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
}

export interface NotificationPreferenceView {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  mutedCategories: string[];
}

export interface NotificationRuleItem {
  eventType: string;
  category: NotificationCategory;
  label: string;
  description: string;
  priority: NotificationPriority;
  defaultInApp: boolean;
  defaultPush: boolean;
  defaultEmail: boolean;
  isEnabled: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  configured: boolean;
  updatedBy: string | null;
  updatedAt: Date | null;
}
