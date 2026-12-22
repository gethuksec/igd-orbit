import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';
import { BellOff, ChevronRight, Loader2 } from 'lucide-react';
import {
  useNotificationMutations,
  useNotificationsList,
  useUnreadNotificationCount,
} from '@/hooks/useNotifications';
import type { NotificationItem } from '@/services/notifications.service';

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return formatDistanceToNow(date, { addSuffix: true, locale: id });
}

/** IGDERP-276d: persisted notification center for the Employee PWA. */
export default function MInbox() {
  const navigate = useNavigate();
  const { data: listData, isLoading } = useNotificationsList({ limit: 30 });
  const { data: unreadData } = useUnreadNotificationCount();
  const { markRead, markAllRead } = useNotificationMutations();

  const notifications: NotificationItem[] = listData?.data ?? [];
  const unreadCount = unreadData?.unreadCount ?? 0;

  const handleTap = (notification: NotificationItem) => {
    if (!notification.readAt) {
      markRead.mutate(notification.id);
    }
    navigate(notification.mobileUrl || notification.actionUrl || '/m');
  };

  return (
    <div className="-mx-4 -mt-3">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Notifikasi</h1>
            <p className="text-sm text-gray-500 mt-0.5">{unreadCount} belum dibaca</p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => markAllRead.mutate()}
              disabled={markAllRead.isPending}
              className="text-xs font-semibold text-ess-primary px-2.5 py-1 rounded-full bg-red-50 disabled:opacity-50 shrink-0"
            >
              Tandai semua
            </button>
          )}
        </div>
      </div>
      <div className="px-4 mt-3 space-y-2">
        {isLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : !notifications.length ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-ess-line">
            <BellOff className="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p className="text-sm text-gray-500">Belum ada notifikasi</p>
          </div>
        ) : (
          notifications.map((notification) => {
            const unread = !notification.readAt;
            return (
              <button
                key={notification.id}
                type="button"
                onClick={() => handleTap(notification)}
                className={`w-full rounded-2xl p-4 shadow-sm border flex items-start gap-3 text-left ${
                  unread ? 'bg-white border-red-200' : 'bg-white/90 border-ess-line'
                }`}
              >
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    unread ? 'bg-ess-primary' : 'bg-transparent'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-sm ${
                        unread ? 'font-bold text-ess-ink' : 'font-medium text-gray-600'
                      }`}
                    >
                      {notification.title}
                    </p>
                    <span className="text-[10px] text-gray-400 shrink-0 whitespace-nowrap">
                      {relativeTime(notification.createdAt)}
                    </span>
                  </div>
                  {notification.body && (
                    <p
                      className={`text-xs mt-0.5 line-clamp-2 ${
                        unread ? 'text-gray-600' : 'text-gray-500'
                      }`}
                    >
                      {notification.body}
                    </p>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
