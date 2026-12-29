import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Search } from 'lucide-react';
import { rolesService } from '../../services/roles.service';
import { mandatoryRulesService } from '../../services/mandatory-rules.service';
import { toast } from 'sonner';
import { BreadcrumbHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '@/lib/utils';

/**
 * IGDERP-329 — Mandatory Rules per-role setup (locked mock 2026-12-01).
 * Menu tabs (POS active, others Belum ada aturan), in-card search filter,
 * name + switch rows, every flip auto-saves (no save button).
 * IGDERP-334: 5 remaining dead keys are not wired anywhere yet — their
 * switches stay disabled until the underlying feature exists.
 * `transfer_outlet` is unlocked because its feature is gated by the
 * company setting Opsi Perusahaan → Penjualan Transfer Antar Outlet.
 */
const DEAD_FIELD_KEYS = new Set([
  'info_bahan',
  'simpan_cetak',
  'faktur_manual',
  'duplikasi',
  'tukar_tambah',
]);
export default function MandatoryRulesSetup() {
  const { roleId } = useParams();
  const queryClient = useQueryClient();
  const { userRoles } = usePermissions();
  const canEdit = userRoles.includes('SUPERADMIN');
  const [menu, setMenu] = useState('pos');
  const [search, setSearch] = useState('');
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set());

  const { data: role, isLoading: roleLoading } = useQuery({
    queryKey: ['role', roleId],
    queryFn: () => rolesService.getById(roleId!),
    enabled: !!roleId,
  });

  const { data: menus } = useQuery({
    queryKey: ['mandatory-menus'],
    queryFn: () => mandatoryRulesService.getMenus(),
  });

  const {
    data: rules,
    isLoading: rulesLoading,
    error,
  } = useQuery({
    queryKey: ['mandatory-rules', roleId, menu],
    queryFn: () => mandatoryRulesService.getRules(roleId!, menu),
    enabled: !!roleId,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = rules?.items ?? [];
    if (!q) return items;
    return items.filter((i) => i.label.toLowerCase().includes(q));
  }, [rules, search]);

  const toggle = async (fieldKey: string, checked: boolean) => {
    if (!canEdit || !roleId) return;
    setPendingKeys((prev) => new Set(prev).add(fieldKey));
    // Optimistic update
    queryClient.setQueryData(['mandatory-rules', roleId, menu], (old: any) => {
      if (!old) return old;
      const items = old.items.map((i: any) =>
        i.fieldKey === fieldKey ? { ...i, isRequired: checked } : i,
      );
      return { ...old, items, requiredCount: items.filter((i: any) => i.isRequired).length };
    });
    try {
      await mandatoryRulesService.toggle({ roleId, menuKey: menu, fieldKey, isRequired: checked });
    } catch (e: any) {
      // Rollback on failure
      queryClient.invalidateQueries({ queryKey: ['mandatory-rules', roleId, menu] });
      toast.error(e.response?.data?.message || 'Gagal menyimpan perubahan');
    } finally {
      setPendingKeys((prev) => {
        const next = new Set(prev);
        next.delete(fieldKey);
        return next;
      });
    }
  };

  if (roleLoading || rulesLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 text-primary-500 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (error || !role) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <p className="text-muted-foreground mb-4">Role tidak ditemukan</p>
        <Button asChild>
          <Link to="/mandatory-rules">Kembali ke Daftar</Link>
        </Button>
      </div>
    );
  }

  const requiredCount = rules?.requiredCount ?? 0;
  const total = rules?.total ?? 0;
  const menuList = menus?.length ? menus : [{ key: 'pos', label: 'Penjualan (POS)', totalFields: total }];

  return (
    <div className="space-y-6">
      <BreadcrumbHeader
        title={`Mandatory Rules — ${role.name}`}
        subtitle={`Aturan per menu untuk peran ini · ${role.code} · ${requiredCount} dari ${total} wajib`}
      />

      {/* Menu tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {menuList.map((m) => {
          const active = m.key === menu;
          const menuTotal = active ? total : m.totalFields;
          const menuRequired = active ? requiredCount : 0;
          const hasRules = menuTotal > 0;
          return (
            <button
              key={m.key}
              type="button"
              disabled={!hasRules}
              onClick={() => {
                setMenu(m.key);
                setSearch('');
              }}
              className={cn(
                'inline-flex items-center gap-2 text-[13px] font-medium px-3.5 py-2 rounded-lg border transition-colors',
                active
                  ? 'bg-foreground text-background border-foreground font-semibold'
                  : 'bg-background text-muted-foreground border-input hover:bg-muted',
                !hasRules && 'opacity-75 cursor-default',
              )}
            >
              {m.label}
              <span
                className={cn(
                  'text-[11px] font-semibold rounded-full px-2 py-0.5 tabular-nums',
                  active ? 'bg-background/20' : 'bg-muted',
                )}
              >
                {hasRules ? `${menuRequired} dari ${menuTotal} wajib` : 'Belum ada aturan'}
              </span>
            </button>
          );
        })}
        <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Check className="w-3.5 h-3.5 text-green-600" />
          Tersimpan otomatis
        </span>
      </div>

      {!canEdit && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 p-4 text-sm text-blue-800 dark:text-blue-200">
          Anda memiliki akses lihat saja — hubungi SUPERADMIN untuk mengubah mandatory rules.
        </div>
      )}

      {/* Rules card with in-card search filter */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
        <div className="p-3 border-b border-gray-100 dark:border-gray-800">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-gray-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kolom..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-background"
              data-caps="off"
            />
          </div>
        </div>
        <div className="divide-y divide-gray-100 dark:divide-gray-800">
          {filtered.map((item) => (
            <div
              key={item.fieldKey}
              className={cn(
                'flex items-center gap-3 px-4 py-2.5',
                DEAD_FIELD_KEYS.has(item.fieldKey) && 'opacity-50',
              )}
            >
              <div className="flex-1 min-w-0 text-[13.5px] font-medium text-foreground">
                {item.label}
              </div>
              <Switch
                checked={item.isRequired}
                disabled={!canEdit || pendingKeys.has(item.fieldKey) || DEAD_FIELD_KEYS.has(item.fieldKey)}
                onCheckedChange={(checked) => toggle(item.fieldKey, checked)}
                title={
                  DEAD_FIELD_KEYS.has(item.fieldKey)
                    ? 'Belum tersedia — fitur ini belum di-wire'
                    : item.isRequired
                      ? 'Wajib aktif — klik untuk menonaktifkan'
                      : 'Jadikan wajib'
                }
              />
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="text-center py-10 text-sm text-gray-400 dark:text-gray-500">
              {search ? `Tidak ada kolom yang cocok dengan pencarian "${search}"` : 'Belum ada aturan untuk menu ini.'}
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Geser switch untuk menjadikan wajib. {requiredCount} wajib dari{' '}
        {total} kolom untuk {role.name} ({role.code}). 5 baris Belum tersedia dikunci sampai fiturnya di-wire.
      </p>
    </div>
  );
}
