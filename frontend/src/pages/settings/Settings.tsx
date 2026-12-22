import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Shield, Globe, Moon, Sun, Monitor, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbHeader } from '@/components/shared';
import { useThemeStore, type ThemeMode } from '@/stores/themeStore';
import { cn } from '@/lib/utils';
import { FormSelect } from '@/components/ui/form-select';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  notificationsService,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
  type NotificationPreference,
} from '@/services/notifications.service';

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; Icon: typeof Sun }> = [
  { value: 'light', label: 'Terang', Icon: Sun },
  { value: 'dark', label: 'Gelap', Icon: Moon },
  { value: 'auto', label: 'Otomatis', Icon: Monitor },
];

const NOTIFICATION_PREFS_KEY = ['user-notification-preferences'];
const NOTIFICATION_CATEGORIES = ['HR', 'Purchasing', 'Inventory', 'Service'];

function prefsErrorMessage(err: unknown, fallback: string) {
  const e = err as { response?: { data?: { message?: string } }; message?: string } | null;
  return e?.response?.data?.message || e?.message || fallback;
}

export default function Settings() {
  const { mode, setMode } = useThemeStore();
  const queryClient = useQueryClient();
  const [pushBusy, setPushBusy] = useState(false);

  const { data: preferences, isLoading: prefsLoading } = useQuery<NotificationPreference>({
    queryKey: NOTIFICATION_PREFS_KEY,
    queryFn: async () => {
      const res = await notificationsService.getPreferences();
      return ((res as any)?.data ?? res) as NotificationPreference;
    },
  });

  const prefs = (preferences ?? {}) as any;
  const emailEnabled = Boolean(prefs.emailEnabled);
  const pushEnabled = Boolean(prefs.pushEnabled);
  const mutedCategories: string[] = Array.isArray(prefs.mutedCategories)
    ? prefs.mutedCategories.map(String)
    : [];

  const updatePreferences = useMutation({
    mutationFn: (patch: Partial<NotificationPreference>) =>
      notificationsService.updatePreferences(patch as any),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: NOTIFICATION_PREFS_KEY });
      const previous = queryClient.getQueryData<NotificationPreference>(NOTIFICATION_PREFS_KEY);
      queryClient.setQueryData<NotificationPreference>(
        NOTIFICATION_PREFS_KEY,
        (old) => ({ ...((old ?? {}) as any), ...(patch as any) }) as NotificationPreference,
      );
      return { previous };
    },
    onError: (err, _patch, context) => {
      if (context?.previous) {
        queryClient.setQueryData(NOTIFICATION_PREFS_KEY, context.previous);
      }
      queryClient.invalidateQueries({ queryKey: NOTIFICATION_PREFS_KEY });
      toast.error(prefsErrorMessage(err, 'Gagal memperbarui preferensi notifikasi'));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: NOTIFICATION_PREFS_KEY });
    },
  });

  const sendTest = useMutation({
    mutationFn: () => notificationsService.sendTest(),
    onSuccess: (res: any) => {
      toast.success(res?.message || 'Notifikasi tes berhasil dikirim');
    },
    onError: (err) => {
      toast.error(prefsErrorMessage(err, 'Gagal mengirim notifikasi tes'));
    },
  });

  const handlePushToggle = async (checked: boolean) => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      if (checked) {
        const result = (await subscribeBrowserPush()) as { ok: boolean; reason?: string };
        if (!result?.ok) {
          toast.error(result?.reason || 'Notifikasi push tidak dapat diaktifkan');
          return;
        }
        updatePreferences.mutate({ pushEnabled: true });
      } else {
        await unsubscribeBrowserPush();
        updatePreferences.mutate({ pushEnabled: false });
      }
    } catch (err) {
      toast.error(
        prefsErrorMessage(
          err,
          checked ? 'Gagal mengaktifkan notifikasi push' : 'Gagal menonaktifkan notifikasi push',
        ),
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleCategoryToggle = (category: string, enabled: boolean) => {
    const withoutCategory = mutedCategories.filter(
      (c) => c.toLowerCase() !== category.toLowerCase(),
    );
    const nextMuted = enabled ? withoutCategory : [...withoutCategory, category];
    updatePreferences.mutate({ mutedCategories: nextMuted } as any);
  };

  return (
    <div className="space-y-6">
      <BreadcrumbHeader title="Pengaturan" subtitle="Kelola preferensi dan pengaturan akun Anda" />

      {/* Settings Sections */}
      <div className="space-y-6">
        {/* Notification Settings */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <div className="flex items-center gap-3 mb-4">
            <Bell className="w-5 h-5 text-gray-600 dark:text-gray-400" />
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Notifikasi</h2>
          </div>
          {prefsLoading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between py-2">
                <div>
                  <p className="font-medium text-gray-900 dark:text-gray-100">Notifikasi Email</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Terima notifikasi via email</p>
                </div>
                <Switch
                  aria-label="Notifikasi Email"
                  checked={emailEnabled}
                  disabled={updatePreferences.isPending}
                  onCheckedChange={(checked) =>
                    updatePreferences.mutate({ emailEnabled: checked })
                  }
                />
              </div>
              <div className="flex items-center justify-between py-2">
                <div>
                  <p className="font-medium text-gray-900 dark:text-gray-100">Notifikasi Push</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Terima notifikasi push di browser</p>
                </div>
                <Switch
                  aria-label="Notifikasi Push"
                  checked={pushEnabled}
                  disabled={pushBusy || updatePreferences.isPending}
                  onCheckedChange={handlePushToggle}
                />
              </div>
              <div className="rounded-lg bg-gray-50 dark:bg-gray-950 p-3">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Kategori Notifikasi</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Matikan kategori yang tidak ingin Anda terima
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                  {NOTIFICATION_CATEGORIES.map((category) => {
                    const muted = mutedCategories.some(
                      (c) => c.toLowerCase() === category.toLowerCase(),
                    );
                    return (
                      <div key={category} className="flex items-center gap-2">
                        <Switch
                          aria-label={`Kategori ${category}`}
                          checked={!muted}
                          disabled={updatePreferences.isPending}
                          onCheckedChange={(checked) => handleCategoryToggle(category, checked)}
                        />
                        <span className="text-sm text-gray-700 dark:text-gray-300">{category}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-gray-100 dark:border-gray-800 pt-3">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Uji pengiriman notifikasi ke akun Anda
                </p>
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
              </div>
            </div>
          )}
        </div>

        {/* Security Settings */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <div className="flex items-center gap-3 mb-4">
            <Shield className="w-5 h-5 text-gray-600 dark:text-gray-400" />
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Keamanan</h2>
          </div>
          <div className="space-y-4">
            <div className="p-4 bg-gray-50 dark:bg-gray-950 rounded-lg">
              <p className="font-medium text-gray-900 dark:text-gray-100 mb-1">Ubah Password</p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">Ubah password akun Anda untuk keamanan yang lebih baik</p>
              <button
                disabled
                className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400 rounded-lg cursor-not-allowed"
              >
                Fitur ini akan segera tersedia
              </button>
            </div>
            <div className="p-4 bg-gray-50 dark:bg-gray-950 rounded-lg">
              <p className="font-medium text-gray-900 dark:text-gray-100 mb-1">Sesi Aktif</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">Kelola sesi aktif Anda di berbagai perangkat</p>
              <button
                disabled
                className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400 rounded-lg mt-2 cursor-not-allowed"
              >
                Fitur ini akan segera tersedia
              </button>
            </div>
          </div>
        </div>

        {/* Preferences */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <div className="flex items-center gap-3 mb-4">
            <Globe className="w-5 h-5 text-gray-600 dark:text-gray-400" />
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Preferensi</h2>
          </div>
          <div className="space-y-4">
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="font-medium text-gray-900 dark:text-gray-100">Bahasa</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Pilih bahasa untuk antarmuka</p>
              </div>
              <FormSelect
                defaultValue="id"
              >
                <option value="id">Bahasa Indonesia</option>
                <option value="en">English</option>
              </FormSelect>
            </div>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="font-medium text-gray-900 dark:text-gray-100">Tema</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Pilih tema tampilan</p>
              </div>
              <div className="flex items-center gap-2">
                {THEME_OPTIONS.map(({ value, label, Icon }) => (
                  <button
                    key={value}
                    onClick={() => setMode(value)}
                    title={label}
                    aria-pressed={mode === value}
                    className={cn(
                      'p-2 rounded-lg transition-colors',
                      mode === value
                        ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700'
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
