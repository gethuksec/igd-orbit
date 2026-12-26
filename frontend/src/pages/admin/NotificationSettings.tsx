import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronLeft, ChevronRight, Loader2, Mail, Send } from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbHeader, MobileRecordCard, MobileRecordCards, StatusDot } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FormSelect } from '@/components/ui/form-select';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDateTimeId } from '@/lib/utils';
import {
  notificationsService,
  type NotificationChannelStatus,
  type NotificationDeliveryLogItem,
  type NotificationDeliveryLogResponse,
  type NotificationRuleItem,
} from '@/services/notifications.service';

const RULES_KEY = ['admin-notification-rules'];
const CHANNEL_STATUS_KEY = ['admin-notification-channel-status'];
const LOGS_KEY = ['admin-notification-delivery-logs'];

const CATEGORIES = ['HR', 'Purchasing', 'Inventory', 'Service', 'System'] as const;

const GREEN_BADGE = 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-300';
const AMBER_BADGE = 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300';
const RED_BADGE = 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300';
const BLUE_BADGE = 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300';
const INDIGO_BADGE = 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300';

function getErrorMessage(err: unknown, fallback: string) {
  const e = err as { response?: { data?: { message?: string } }; message?: string } | null;
  return e?.response?.data?.message || e?.message || fallback;
}

function extractList<T>(raw: unknown, keys: string[]): T[] {
  if (Array.isArray(raw)) return raw as T[];
  const obj = raw as Record<string, unknown> | null;
  if (!obj) return [];
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as T[];
  }
  return [];
}

function canonicalCategory(value: unknown): (typeof CATEGORIES)[number] {
  const normalized = String(value ?? '').trim().toLowerCase();
  return CATEGORIES.find((c) => c.toLowerCase() === normalized) ?? 'System';
}

type RuleField = 'isEnabled' | 'inAppEnabled' | 'pushEnabled' | 'emailEnabled';
type RulePatch = Partial<Pick<NotificationRuleItem, RuleField>>;

interface RuleUpdateVariables {
  eventType: string;
  patch: RulePatch;
}

function ruleLabel(rule: NotificationRuleItem) {
  const r = rule as any;
  return r.label || r.name || r.title || rule.eventType;
}

function ruleDescription(rule: NotificationRuleItem) {
  const r = rule as any;
  return r.description || r.subtitle || '';
}

function logTimestamp(log: NotificationDeliveryLogItem) {
  const l = log as any;
  return l.createdAt || l.timestamp || l.sentAt || '';
}

function logUser(log: NotificationDeliveryLogItem) {
  const l = log as any;
  return (
    l.userName ||
    l.userEmail ||
    l.user?.fullName ||
    l.user?.name ||
    l.user?.email ||
    l.recipientName ||
    l.email ||
    l.userId ||
    '-'
  );
}

function logEvent(log: NotificationDeliveryLogItem) {
  const l = log as any;
  return l.eventType || l.event || l.type || '-';
}

function formatValue(value: unknown) {
  if (value == null || value === '') return '-';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return (
      (obj.email as string) ||
      (obj.endpoint as string) ||
      (obj.url as string) ||
      (obj.message as string) ||
      JSON.stringify(value)
    );
  }
  return String(value);
}

function logTarget(log: NotificationDeliveryLogItem) {
  const l = log as any;
  return formatValue(
    l.target ?? l.recipient ?? l.destination ?? l.email ?? l.user?.email ?? l.endpoint,
  );
}

function logError(log: NotificationDeliveryLogItem) {
  const l = log as any;
  const value = l.error ?? l.errorMessage ?? l.lastError;
  if (value == null || value === '') return '';
  return formatValue(value);
}

function statusBadge(status: string) {
  const s = status.toLowerCase();
  if (s === 'sent') return { label: 'sent', className: GREEN_BADGE };
  if (s === 'failed') return { label: 'failed', className: RED_BADGE };
  if (s === 'skipped') return { label: 'skipped', className: AMBER_BADGE };
  return { label: status || '-', className: '' };
}

function channelBadge(channel: string) {
  const c = channel.toLowerCase();
  if (c === 'push') return { label: 'Push', className: INDIGO_BADGE };
  if (c === 'email') return { label: 'Email', className: BLUE_BADGE };
  return { label: channel || '-', className: '' };
}

export default function NotificationSettings() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');

  const { data: rules = [], isLoading: rulesLoading } = useQuery<NotificationRuleItem[]>({
    queryKey: RULES_KEY,
    queryFn: async () => {
      const res = await notificationsService.listRules();
      return extractList<NotificationRuleItem>(res, ['data', 'rules', 'items']);
    },
  });

  const { data: channelStatus, isLoading: statusLoading } = useQuery<NotificationChannelStatus>({
    queryKey: CHANNEL_STATUS_KEY,
    queryFn: async () => {
      const res = await notificationsService.getChannelStatus();
      return ((res as any)?.data ?? res) as NotificationChannelStatus;
    },
    staleTime: 60_000,
  });

  const rawStatus = (channelStatus ?? {}) as any;
  const statusRoot = rawStatus.channels ?? rawStatus;
  const pushRaw = statusRoot.webPush ?? statusRoot.push ?? statusRoot.vapid ?? {};
  const emailRaw = statusRoot.email ?? statusRoot.smtp ?? {};
  const pushConfigured = Boolean(
    typeof pushRaw === 'boolean'
      ? pushRaw
      : pushRaw.configured ??
          pushRaw.enabled ??
          pushRaw.active ??
          statusRoot.pushConfigured ??
          statusRoot.vapidConfigured,
  );
  const emailConfigured = Boolean(
    typeof emailRaw === 'boolean'
      ? emailRaw
      : emailRaw.configured ??
          emailRaw.enabled ??
          emailRaw.active ??
          statusRoot.emailConfigured ??
          statusRoot.smtpConfigured,
  );
  const emailDetail = [
    emailRaw.host ?? emailRaw.smtpHost ?? statusRoot.smtpHost,
    emailRaw.from ?? emailRaw.fromAddress ?? statusRoot.emailFrom,
  ]
    .filter(Boolean)
    .join(' · ');

  const rulesByCategory = useMemo(() => {
    const grouped = new Map<string, NotificationRuleItem[]>(
      CATEGORIES.map((category) => [category, []]),
    );
    for (const rule of rules) {
      const category = canonicalCategory((rule as any).category ?? (rule as any).group);
      grouped.get(category)!.push(rule);
    }
    return grouped;
  }, [rules]);

  const updateRule = useMutation({
    mutationFn: ({ eventType, patch }: RuleUpdateVariables) =>
      notificationsService.updateRule(eventType, patch as any),
    onMutate: async ({ eventType, patch }) => {
      await queryClient.cancelQueries({ queryKey: RULES_KEY });
      const previous = queryClient.getQueryData<NotificationRuleItem[]>(RULES_KEY);
      queryClient.setQueryData<NotificationRuleItem[]>(RULES_KEY, (old = []) =>
        old.map((rule) =>
          rule.eventType === eventType ? ({ ...rule, ...patch } as NotificationRuleItem) : rule,
        ),
      );
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(RULES_KEY, context.previous);
      }
      queryClient.invalidateQueries({ queryKey: RULES_KEY });
      toast.error(getErrorMessage(err, 'Gagal memperbarui aturan notifikasi'));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: RULES_KEY });
    },
  });

  const sendTest = useMutation({
    mutationFn: () => notificationsService.sendTest(),
    onSuccess: (res: any) => {
      toast.success(res?.message || 'Notifikasi tes berhasil dikirim');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal mengirim notifikasi tes'));
    },
  });

  const logsQueryKey = [...LOGS_KEY, page, channel, status];
  const { data: logsResponse, isLoading: logsLoading } = useQuery<NotificationDeliveryLogResponse>({
    queryKey: logsQueryKey,
    queryFn: () =>
      notificationsService.listDeliveryLogs({
        page,
        limit: 25,
        channel: channel || undefined,
        status: status || undefined,
      } as any),
    enabled: true,
  });

  const rawLogs = logsResponse as any;
  const logsPayload =
    rawLogs?.data && !Array.isArray(rawLogs.data) && (rawLogs.data.data || rawLogs.data.items)
      ? rawLogs.data
      : rawLogs;
  const logs: NotificationDeliveryLogItem[] = Array.isArray(logsPayload)
    ? logsPayload
    : extractList<NotificationDeliveryLogItem>(logsPayload, ['data', 'items', 'logs', 'results']);
  const logsMeta = logsPayload?.meta ?? rawLogs?.meta ?? (rawLogs && !Array.isArray(rawLogs) ? rawLogs : {});
  const totalPages = Math.max(
    1,
    Number(
      logsMeta?.totalPages ??
        logsMeta?.lastPage ??
        Math.ceil(Number(logsMeta?.total ?? logs.length) / 25) ??
        1,
    ) || 1,
  );

  const handleRuleToggle = (rule: NotificationRuleItem, field: RuleField, checked: boolean) => {
    updateRule.mutate({
      eventType: rule.eventType,
      patch: { [field]: checked } as RulePatch,
    });
  };

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Notification Settings"
        subtitle="Atur aturan pengiriman notifikasi dan pantau log pengiriman"
      />

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={pushConfigured ? GREEN_BADGE : AMBER_BADGE}
            >
              <Bell className="mr-1 h-3 w-3" />
              Web Push (VAPID): {statusLoading ? 'Memeriksa...' : pushConfigured ? 'Aktif' : 'Belum dikonfigurasi'}
            </Badge>
            <Badge
              variant="outline"
              className={emailConfigured ? GREEN_BADGE : AMBER_BADGE}
            >
              <Mail className="mr-1 h-3 w-3" />
              Email (SMTP): {statusLoading ? 'Memeriksa...' : emailConfigured ? 'Aktif' : 'Belum dikonfigurasi'}
              {!statusLoading && emailConfigured && emailDetail ? (
                <span className="ml-1 font-normal opacity-80">({emailDetail})</span>
              ) : null}
            </Badge>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-8"
            onClick={() => sendTest.mutate()}
            disabled={sendTest.isPending}
          >
            {sendTest.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Kirim Notifikasi Tes
          </Button>
        </CardContent>
      </Card>

      <Tabs defaultValue="rules" className="space-y-2">
        <TabsList className="h-9">
          <TabsTrigger value="rules" className="text-xs">
            Aturan Kanal
          </TabsTrigger>
          <TabsTrigger value="logs" className="text-xs">
            Log Pengiriman
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="mt-0">
          <Card>
            <CardContent className="p-0">
              <div className="hidden lg:block">
                {rulesLoading ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : rules.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    Belum ada aturan notifikasi
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="h-9 px-3 text-xs">Event</TableHead>
                        <TableHead className="h-9 w-20 px-3 text-center text-xs">Aktif</TableHead>
                        <TableHead className="h-9 w-20 px-3 text-center text-xs">In-App</TableHead>
                        <TableHead className="h-9 w-20 px-3 text-center text-xs">Web Push</TableHead>
                        <TableHead className="h-9 w-20 px-3 text-center text-xs">Email</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {CATEGORIES.map((category) => {
                        const categoryRules = rulesByCategory.get(category) ?? [];
                        if (categoryRules.length === 0) return null;
                        return (
                          <FragmentRows
                            key={category}
                            category={category}
                            rules={categoryRules}
                            onToggle={handleRuleToggle}
                          />
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>

              <div className="p-3 lg:hidden">
                <MobileRecordCards
                  data={rules}
                  keyExtractor={(rule) => rule.eventType}
                  isLoading={rulesLoading}
                  emptyMessage="Belum ada aturan notifikasi"
                  renderCard={(rule) => {
                    const r = rule as any;
                    const enabled = Boolean(rule.isEnabled);
                    const label = ruleLabel(rule);
                    const description = ruleDescription(rule);
                    return (
                      <MobileRecordCard
                        icon={<Bell className="h-5 w-5" />}
                        title={label}
                        subtitle={description || rule.eventType}
                        status={
                          <StatusDot tone={enabled ? 'ok' : 'off'}>
                            {enabled ? 'Aktif' : 'Non-Aktif'}
                          </StatusDot>
                        }
                        meta={[
                          {
                            label: 'Kategori',
                            value: canonicalCategory(r.category ?? r.group),
                          },
                          {
                            label: 'Event',
                            value: <span className="font-mono text-xs">{rule.eventType}</span>,
                          },
                          {
                            label: 'Aktif',
                            value: (
                              <Switch
                                aria-label={`Aktifkan ${label}`}
                                checked={enabled}
                                onCheckedChange={(checked) =>
                                  handleRuleToggle(rule, 'isEnabled', checked)
                                }
                              />
                            ),
                          },
                          {
                            label: 'In-App',
                            value: (
                              <Switch
                                aria-label={`In-App ${label}`}
                                checked={Boolean(r.inAppEnabled)}
                                disabled={!enabled}
                                onCheckedChange={(checked) =>
                                  handleRuleToggle(rule, 'inAppEnabled', checked)
                                }
                              />
                            ),
                          },
                          {
                            label: 'Web Push',
                            value: (
                              <Switch
                                aria-label={`Web Push ${label}`}
                                checked={Boolean(r.pushEnabled)}
                                disabled={!enabled}
                                onCheckedChange={(checked) =>
                                  handleRuleToggle(rule, 'pushEnabled', checked)
                                }
                              />
                            ),
                          },
                          {
                            label: 'Email',
                            value: (
                              <Switch
                                aria-label={`Email ${label}`}
                                checked={Boolean(r.emailEnabled)}
                                disabled={!enabled}
                                onCheckedChange={(checked) =>
                                  handleRuleToggle(rule, 'emailEnabled', checked)
                                }
                              />
                            ),
                          },
                        ]}
                      />
                    );
                  }}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="logs" className="mt-0">
          <Card>
            <CardContent className="p-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <FormSelect
                  selectSize="sm"
                  aria-label="Filter channel"
                  wrapperClassName="w-32"
                  value={channel}
                  onChange={(e) => {
                    setChannel(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Semua</option>
                  <option value="push">Push</option>
                  <option value="email">Email</option>
                </FormSelect>
                <FormSelect
                  selectSize="sm"
                  aria-label="Filter status"
                  wrapperClassName="w-32"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Semua</option>
                  <option value="sent">sent</option>
                  <option value="failed">failed</option>
                  <option value="skipped">skipped</option>
                </FormSelect>
              </div>

              <div className="hidden lg:block">
                {logsLoading ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : logs.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    Belum ada log pengiriman
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="h-9 px-3 text-xs">Timestamp</TableHead>
                        <TableHead className="h-9 px-3 text-xs">User</TableHead>
                        <TableHead className="h-9 px-3 text-xs">Event</TableHead>
                        <TableHead className="h-9 px-3 text-xs">Channel</TableHead>
                        <TableHead className="h-9 px-3 text-xs">Status</TableHead>
                        <TableHead className="h-9 px-3 text-xs">Target</TableHead>
                        <TableHead className="h-9 px-3 text-xs">Error</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {logs.map((log, index) => {
                        const channelInfo = channelBadge(String((log as any).channel ?? ''));
                        const statusInfo = statusBadge(String((log as any).status ?? ''));
                        const error = logError(log);
                        return (
                          <TableRow key={(log as any).id ?? `${logTimestamp(log)}-${index}`}>
                            <TableCell className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-muted-foreground">
                              {formatDateTimeId(logTimestamp(log))}
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs">
                              <span className="block max-w-[160px] truncate" title={String(logUser(log))}>
                                {logUser(log)}
                              </span>
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs">{logEvent(log)}</TableCell>
                            <TableCell className="px-3 py-2">
                              <Badge variant="outline" className={`text-[10px] ${channelInfo.className}`}>
                                {channelInfo.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="px-3 py-2">
                              <Badge variant="outline" className={`text-[10px] ${statusInfo.className}`}>
                                {statusInfo.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs">
                              <span
                                className="block max-w-[180px] truncate"
                                title={logTarget(log)}
                              >
                                {logTarget(log)}
                              </span>
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs text-muted-foreground">
                              <span className="block max-w-[180px] truncate" title={error}>
                                {error || '-'}
                              </span>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>

              <MobileRecordCards
                data={logs}
                keyExtractor={(log) =>
                  String((log as any).id ?? `${logTimestamp(log)}-${logTarget(log)}`)
                }
                isLoading={logsLoading}
                emptyMessage="Belum ada log pengiriman"
                renderCard={(log) => {
                  const channelInfo = channelBadge(String((log as any).channel ?? ''));
                  const statusInfo = statusBadge(String((log as any).status ?? ''));
                  const error = logError(log);
                  return (
                    <MobileRecordCard
                      icon={<Mail className="h-5 w-5" />}
                      title={logUser(log)}
                      subtitle={logEvent(log)}
                      status={
                        <div className="flex flex-col items-end gap-1">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${statusInfo.className}`}
                          >
                            {statusInfo.label}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${channelInfo.className}`}
                          >
                            {channelInfo.label}
                          </Badge>
                        </div>
                      }
                      meta={[
                        { label: 'Target', value: logTarget(log) },
                        { label: 'Error', value: error || '-' },
                      ]}
                      footer={formatDateTimeId(logTimestamp(log))}
                    />
                  );
                }}
              />

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-gray-200 px-4 sm:px-6 py-4 dark:border-gray-700">
                <span className="text-center text-xs text-muted-foreground sm:text-left">
                  Halaman {page} dari {totalPages}
                </span>
                <div className="flex items-center justify-between gap-1 sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function FragmentRows({
  category,
  rules,
  onToggle,
}: {
  category: string;
  rules: NotificationRuleItem[];
  onToggle: (rule: NotificationRuleItem, field: RuleField, checked: boolean) => void;
}) {
  return (
    <>
      <TableRow className="bg-muted/40 hover:bg-muted/40">
        <TableCell
          colSpan={5}
          className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {category}
        </TableCell>
      </TableRow>
      {rules.map((rule) => {
        const r = rule as any;
        const enabled = Boolean(rule.isEnabled);
        const description = ruleDescription(rule);
        return (
          <TableRow key={rule.eventType}>
            <TableCell className="px-3 py-2">
              <div className="text-sm font-medium text-foreground">{ruleLabel(rule)}</div>
              {description ? (
                <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>
              ) : null}
            </TableCell>
            <TableCell className="px-3 py-2 text-center">
              <Switch
                aria-label={`Aktifkan ${ruleLabel(rule)}`}
                checked={enabled}
                onCheckedChange={(checked) => onToggle(rule, 'isEnabled', checked)}
              />
            </TableCell>
            <TableCell className="px-3 py-2 text-center">
              <Switch
                aria-label={`In-App ${ruleLabel(rule)}`}
                checked={Boolean(r.inAppEnabled)}
                disabled={!enabled}
                onCheckedChange={(checked) => onToggle(rule, 'inAppEnabled', checked)}
              />
            </TableCell>
            <TableCell className="px-3 py-2 text-center">
              <Switch
                aria-label={`Web Push ${ruleLabel(rule)}`}
                checked={Boolean(r.pushEnabled)}
                disabled={!enabled}
                onCheckedChange={(checked) => onToggle(rule, 'pushEnabled', checked)}
              />
            </TableCell>
            <TableCell className="px-3 py-2 text-center">
              <Switch
                aria-label={`Email ${ruleLabel(rule)}`}
                checked={Boolean(r.emailEnabled)}
                disabled={!enabled}
                onCheckedChange={(checked) => onToggle(rule, 'emailEnabled', checked)}
              />
            </TableCell>
          </TableRow>
        );
      })}
    </>
  );
}
