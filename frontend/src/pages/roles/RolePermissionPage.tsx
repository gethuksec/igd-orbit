import { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, Lock, Search, X } from 'lucide-react';
import { rolesService } from '../../services/roles.service';
import { toast } from 'sonner';
import { BreadcrumbHeader } from '@/components/shared';
import PermissionAccordion from '@/components/shared/PermissionAccordion';
import { Button } from '@/components/ui/button';
import { usePermissions } from '../../hooks/usePermissions';
import {
  PERMISSION_CATALOG_KEYS,
  labelForPermission,
} from '../../utils/permissionLabels';

export default function RolePermissionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');

  const { data: role, isLoading, error } = useQuery({
    queryKey: ['role', id],
    queryFn: () => rolesService.getById(id!),
    enabled: !!id,
  });

  // Init selected from role once loaded
  const effectiveSelected = selected ?? role?.defaultPermissions ?? [];

  const isSuperAdminRole = role?.code === 'SUPERADMIN';
  const canEdit = !!role && !isSuperAdminRole && hasPermission('roles.role.edit');

  const mutation = useMutation({
    mutationFn: (keys: string[]) => rolesService.update(id!, { defaultPermissions: keys }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['role', id] });
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      toast.success('Hak default role berhasil disimpan');
      navigate(`/roles/${id}`);
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'Gagal menyimpan hak default');
    },
  });

  const legacyKeys = effectiveSelected.filter((k) => !PERMISSION_CATALOG_KEYS.includes(k));
  const selectedCount = effectiveSelected.filter((k) => PERMISSION_CATALOG_KEYS.includes(k)).length;

  const removeLegacyKey = (key: string) => {
    if (!canEdit) return;
    setSelected(effectiveSelected.filter((k) => k !== key));
  };

  const clearLegacyKeys = () => {
    if (!canEdit) return;
    setSelected(effectiveSelected.filter((k) => PERMISSION_CATALOG_KEYS.includes(k)));
  };

  if (isLoading) {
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
          <Link to="/roles">Kembali ke Daftar</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <BreadcrumbHeader title={`Kelola Hak Default — ${role.name}`} subtitle={`${role.code} · ${selectedCount} dari ${PERMISSION_CATALOG_KEYS.length} hak dipilih`}>
        <Button
          size="sm"
          disabled={!canEdit || mutation.isPending}
          onClick={() => mutation.mutate(effectiveSelected)}
        >
          {mutation.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          Simpan Perubahan
        </Button>
      </BreadcrumbHeader>

      {isSuperAdminRole && (
        <div className="rounded-xl border-2 border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-950 p-5">
          <div className="flex items-start gap-3">
            <Lock className="w-6 h-6 text-yellow-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-medium text-yellow-700 dark:text-yellow-300">Hak SUPERADMIN Terkunci</h3>
              <p className="text-sm text-yellow-600 dark:text-yellow-400 mt-1">
                SUPERADMIN memiliki akses penuh ke seluruh sistem. Hak defaultnya tidak dapat diubah —
                daftar di bawah hanya untuk referensi.
              </p>
            </div>
          </div>
        </div>
      )}

      {!canEdit && !isSuperAdminRole && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 p-4 text-sm text-blue-800 dark:text-blue-200">
          Anda memiliki akses lihat saja — hubungi SUPERADMIN untuk mengubah hak default role ini.
        </div>
      )}

      {legacyKeys.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-3 space-y-2">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                Hak lama terdeteksi ({legacyKeys.length})
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                Kunci di bawah tidak ada di katalog baru. Hapus bila tidak dipakai lagi, atau biarkan
                agar tidak tersimpan diam-diam.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canEdit || mutation.isPending}
              onClick={clearLegacyKeys}
            >
              Bersihkan Hak Lama
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {legacyKeys.map((key) => (
              <span
                key={key}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-100/60 dark:bg-amber-900/40 px-2 py-1 text-[11px] text-amber-900 dark:text-amber-100"
                title={key}
              >
                <span className="font-medium">{labelForPermission(key)}</span>
                <span className="font-mono text-[10px] opacity-70">{key}</span>
                <button
                  type="button"
                  aria-label={`Hapus hak lama ${key}`}
                  disabled={!canEdit || mutation.isPending}
                  onClick={() => removeLegacyKey(key)}
                  className="ml-0.5 rounded hover:bg-amber-200 dark:hover:bg-amber-800 disabled:opacity-40"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-gray-500" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari hak akses… (nama atau kode)"
          className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
          data-caps="off"
        />
      </div>

      {/* Unified tree editor */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
        <PermissionAccordion
          value={effectiveSelected}
          onChange={(keys) => setSelected(keys)}
          search={search}
          disabled={!canEdit}
        />
      </div>

      {!isSuperAdminRole && (
        <div className="flex items-start gap-2 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-3 max-w-2xl">
          <span className="text-blue-600 dark:text-blue-400 text-xs mt-0.5">ℹ️</span>
          <p className="text-xs text-blue-800 dark:text-blue-200">
            <b>Alur saat membuat role baru:</b> tombol di modal menjadi <b>"Simpan &amp; Kelola Hak Default →"</b> — role
            disimpan dulu (kode/nama/level), lalu otomatis diarahkan ke halaman ini. Perubahan hak hanya bisa dilakukan
            setelah role tersimpan.
          </p>
        </div>
      )}
    </div>
  );
}
