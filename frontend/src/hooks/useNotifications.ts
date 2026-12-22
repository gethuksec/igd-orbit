import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { toast } from 'sonner';
import {
  notificationsService,
  type NotificationItem,
} from '@/services/notifications.service';

export const NOTIFICATION_KEYS = {
  all: ['notifications'],
  unreadCount: ['notifications', 'unread-count'],
  list: (params?: any) => ['notifications', 'list', params],
  preferences: ['notifications', 'preferences'],
  rules: ['notifications', 'rules'],
  channelStatus: ['notifications', 'channel-status'],
  deliveryLogs: (params?: any) => ['notifications', 'delivery-logs', params],
};

export function useUnreadNotificationCount(enabled = true) {
  return useQuery({
    queryKey: NOTIFICATION_KEYS.unreadCount,
    queryFn: () => notificationsService.getUnreadCount(),
    enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

export function useNotificationsList(
  params?: { page?: number; limit?: number; unreadOnly?: boolean; category?: string },
  enabled = true
) {
  return useQuery({
    queryKey: NOTIFICATION_KEYS.list(params),
    queryFn: () => notificationsService.list(params),
    enabled,
  });
}

export function useNotificationMutations() {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: NOTIFICATION_KEYS.all });

  const markRead = useMutation({
    mutationFn: (id: string) => notificationsService.markAsRead(id),
    onSuccess: invalidate,
  });

  const markAllRead = useMutation({
    mutationFn: () => notificationsService.markAllAsRead(),
    onSuccess: invalidate,
  });

  const sendTest = useMutation({
    mutationFn: () => notificationsService.sendTest(),
    onSuccess: invalidate,
  });

  return { markRead, markAllRead, sendTest };
}

interface NotificationNewPayload {
  notification: NotificationItem;
  unreadCount: number;
}

export function useNotificationSocket(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    const token = localStorage.getItem('access_token');
    if (!token) return;

    const socket = io(import.meta.env.VITE_WS_URL || window.location.origin, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
    });

    const handleNotificationNew = (payload: NotificationNewPayload) => {
      queryClient.setQueryData(NOTIFICATION_KEYS.unreadCount, {
        unreadCount: payload.unreadCount,
      });
      queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] });
      if (document.visibilityState === 'visible') {
        toast(payload.notification.title, { description: payload.notification.body });
      }
    };

    socket.on('notification:new', handleNotificationNew);

    return () => {
      socket.off('notification:new', handleNotificationNew);
      socket.disconnect();
    };
  }, [enabled, queryClient]);
}
