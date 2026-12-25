import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbHeader } from '@/components/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { usePermissions } from '@/hooks/usePermissions';
import { companySettingsService } from '@/services/company-settings.service';
import OpnameApproverCard from './OpnameApproverCard';

/**
 * Administrator → General. The Stock Opname approver card itself lives in
 * OpnameApproverCard (shared with the Approval page, the sidebar entry).
 */
export default function GeneralSettings() {
  const queryClient = useQueryClient();
  const { userRoles } = usePermissions();
  const canEdit =
    userRoles.includes('SUPERADMIN') || userRoles.includes('OWNER');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['company-settings'],
    queryFn: () => companySettingsService.getCompanySettings(),
  });

  const updateMutation = useMutation({
    mutationFn: (posTransferOutletEnabled: boolean) =>
      companySettingsService.updateCompanySettings({ posTransferOutletEnabled }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['company-settings'], updated);
      queryClient.invalidateQueries({ queryKey: ['company-settings'] });
      toast.success('Opsi perusahaan berhasil disimpan.');
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || 'Gagal menyimpan opsi perusahaan.');
    },
  });

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="General" subtitle="Pengaturan umum aplikasi" />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Opsi Perusahaan</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                Penjualan Transfer Antar Outlet
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Aktifkan fitur pemindahan stok &amp; faktur pembelian antar outlet pada POS
              </p>
            </div>
            {isLoading ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <Switch
                checked={!!settings?.posTransferOutletEnabled}
                disabled={!canEdit || updateMutation.isPending}
                onCheckedChange={(checked) => updateMutation.mutate(checked)}
                aria-label="Penjualan Transfer Antar Outlet"
              />
            )}
          </div>
          {!canEdit && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Hanya SUPERADMIN/OWNER yang dapat mengubah opsi ini.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 space-y-5">
        <OpnameApproverCard />
      </div>
    </div>
  );
}
