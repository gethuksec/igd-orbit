import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { id } from 'date-fns/locale';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  useNotificationMutations,
  useNotificationSocket,
  useNotificationsList,
  useUnreadNotificationCount,
} from '@/hooks/useNotifications';
import type { NotificationItem } from '@/services/notifications.service';

type NotificationFilter = 'all' | 'unread';

export function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>('all');

  useNotificationSocket(true);
  const { data: unreadData } = useUnreadNotificationCount(true);
  const { data: listData, isLoading } = useNotificationsList(
    { limit: 20, unreadOnly: filter === 'unread' },
    open
  );
  const { markRead, markAllRead } = useNotificationMutations();

  const unreadCount = unreadData?.unreadCount ?? 0;
  const notifications = listData?.data ?? [];
  const visibleNotifications =
    filter === 'unread' ? notifications.filter((notification) => !notification.readAt) : notifications;

  const handleNotificationClick = (notification: NotificationItem) => {
    if (!notification.readAt) {
      markRead.mutate(notification.id);
    }
    setOpen(false);
    if (notification.actionUrl) {
      navigate(notification.actionUrl);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 sm:w-96 p-0">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b">
          <h3 className="text-sm font-semibold">Notifikasi</h3>
          {unreadCount > 0 && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={() => markAllRead.mutate()}
              disabled={markAllRead.isPending}
            >
              Tandai semua dibaca
            </Button>
          )}
        </div>

        <div className="flex items-center gap-1.5 px-4 py-2 border-b">
          <Button
            type="button"
            size="sm"
            variant={filter === 'all' ? 'secondary' : 'ghost'}
            className="h-7 rounded-full px-2.5 text-xs"
            onClick={() => setFilter('all')}
          >
            Semua
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === 'unread' ? 'secondary' : 'ghost'}
            className="h-7 rounded-full px-2.5 text-xs"
            onClick={() => setFilter('unread')}
          >
            Belum dibaca
          </Button>
        </div>

        <ScrollArea className="h-80">
          {isLoading ? (
            <div className="p-4 space-y-4">
              {[0, 1, 2].map((item) => (
                <div key={item} className="space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              ))}
            </div>
          ) : visibleNotifications.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-sm text-muted-foreground">
              Tidak ada notifikasi
            </div>
          ) : (
            <div>
              {visibleNotifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => handleNotificationClick(notification)}
                  className={cn(
                    'flex w-full items-start gap-2.5 border-b px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-muted/50',
                    !notification.readAt && 'bg-primary/[0.03]'
                  )}
                >
                  <span
                    className={cn(
                      'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                      notification.readAt ? 'bg-transparent' : 'bg-primary'
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={cn(
                          'truncate text-sm',
                          notification.readAt
                            ? 'font-medium text-muted-foreground'
                            : 'font-semibold text-foreground'
                        )}
                      >
                        {notification.title}
                      </p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {formatDistanceToNow(new Date(notification.createdAt), {
                          addSuffix: true,
                          locale: id,
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                      {notification.body}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>

        <div className="border-t px-2 py-1.5">
          <Button
            variant="ghost"
            size="sm"
            asChild
            className="w-full h-8 justify-center text-xs text-muted-foreground hover:text-foreground"
          >
            <Link to="/settings" onClick={() => setOpen(false)}>
              Pengaturan notifikasi
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default NotificationBell;
