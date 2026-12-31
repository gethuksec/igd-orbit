import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Copy,
  Edit,
  Link2,
  Loader2,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Save,
  ShoppingCart,
  Store,
  Users,
  Warehouse as WarehouseIcon,
  Wrench,
  X,
} from 'lucide-react';
import {
  branchesService,
  type BranchType,
  type UpdateBranchDto,
  type UpdateInternalEntitiesDto,
} from '../../services/branches.service';
import { customersService } from '../../services/customers.service';
import { suppliersService } from '../../services/suppliers.service';
import { usePermissions } from '../../hooks/usePermissions';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { financeService, type BranchCoaMappingGroup } from '../../services/finance.service';
import { stockRequestsService } from '../../services/stock-requests.service';
import { warehousesService } from '../../services/warehouses.service';
import { api } from '../../services/api';
import { toast } from 'sonner';
import WilayahCascade from '@/components/WilayahCascade';
import LocationMapPicker, {
  formatCoordPair,
  parseCoordInput,
} from '@/components/branch/LocationMapPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import { cn } from '@/lib/utils';

type BranchCoaKey = 'BANK_SPP' | 'PETTY_CASH';

const BRANCH_COA_LEGACY_FIELDS: Record<BranchCoaKey, string> = {
  BANK_SPP: 'bankSppAccountId',
  PETTY_CASH: 'pettyCashAccountId',
};

function extractMappingAccountId(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const v = value as {
      coaId?: string;
      coa?: { id?: string };
      accountId?: string;
      account_id?: string;
      id?: string;
    };
    return v.coaId || v.coa?.id || v.accountId || v.account_id || v.id || '';
  }
  return '';
}

function readBranchCoaValue(row: BranchCoaMappingGroup, key: BranchCoaKey): string {
  if (row.mappings) {
    const direct = row.mappings[key];
    if (direct !== undefined) return extractMappingAccountId(direct);
    const caseInsensitiveKey = Object.keys(row.mappings).find(
      (k) => k.toUpperCase() === key,
    );
    if (caseInsensitiveKey) return extractMappingAccountId(row.mappings[caseInsensitiveKey]);
  }
  const anyRow = row as unknown as Record<string, unknown>;
  const legacy = BRANCH_COA_LEGACY_FIELDS[key];
  if (anyRow[legacy] !== undefined) return extractMappingAccountId(anyRow[legacy]);
  const snake = legacy.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
  if (anyRow[snake] !== undefined) return extractMappingAccountId(anyRow[snake]);
  return '';
}

interface BranchFormState {
  name: string;
  type: BranchType;
  latitude: string;
  longitude: string;
  attendanceRadiusM: number | null;
  outletLevel: number | null;
  group: string;
  phone: string;
  email: string;
  address: string;
  subdistrict: string;
  city: string;
  province: string;
  director: string;
  contactPerson: string;
  mobilePhone: string;
  printHeaderTitle: string;
  printHeaderSubtitle: string;
  headOfServiceId: string;
  isActive: boolean;
}

const emptyBranchForm: BranchFormState = {
  name: '',
  type: 'SALES',
  latitude: '',
  longitude: '',
  attendanceRadiusM: null,
  outletLevel: 1,
  group: '',
  phone: '',
  email: '',
  address: '',
  subdistrict: '',
  city: '',
  province: '',
  director: '',
  contactPerson: '',
  mobilePhone: '',
  printHeaderTitle: '',
  printHeaderSubtitle: '',
  headOfServiceId: '',
  isActive: true,
};

interface HsUser {
  id: string;
  name?: string;
  fullName?: string;
  email?: string;
  phone?: string;
}

const hsUserLabel = (user: HsUser) =>
  user.name || user.fullName || user.email || user.id;

interface BranchStats {
  stock?: {
    totalQuantity?: number;
    totalAvailable?: number;
    totalReserved?: number;
    totalDamaged?: number;
    productStockRecords?: number;
  };
  sales?: {
    totalTransactions?: number;
    completedRevenue?: number;
    totalRevenue?: number;
  };
  service?: {
    totalOrders?: number;
    completedRevenue?: number;
    totalRevenue?: number;
  };
  inventory?: {
    stockMovements?: number;
    stockTransfersFrom?: number;
    stockTransfersTo?: number;
    stockOpnames?: number;
  };
  users?: {
    userBranches?: number;
    userRoles?: number;
    employees?: number;
  };
}

const parseOptionalNumber = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatNumber = (value: number | null | undefined) =>
  Number(value ?? 0).toLocaleString('id-ID');

const labelCls = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5';

const ViewField = ({
  label,
  value,
  mono,
}: {
  label: string;
  value: string | number | null | undefined;
  mono?: boolean;
}) => (
  <div>
    <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
    <p
      className={cn(
        'mt-1 text-sm text-gray-900 dark:text-gray-100',
        mono && 'font-mono tabular-nums',
      )}
    >
      {value === null || value === undefined || value === '' ? '—' : value}
    </p>
  </div>
);

type SummaryTone = 'emerald' | 'sky' | 'amber' | 'primary';

const SUMMARY_TONES: Record<SummaryTone, string> = {
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
  primary: 'bg-primary/10 text-primary',
};

function SummaryCard({
  title,
  value,
  subtitle,
  icon,
  tone,
}: {
  title: string;
  value: ReactNode;
  subtitle: ReactNode;
  icon: ReactNode;
  tone: SummaryTone;
}) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{title}</p>
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
            SUMMARY_TONES[tone],
          )}
        >
          {icon}
        </span>
      </div>
      <p className="mt-3 text-xl font-semibold tracking-tight text-gray-900 dark:text-gray-100 tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 px-3 py-2.5">
      <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-1 font-mono text-sm font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
        {value}
      </p>
    </div>
  );
}

export default function BranchDetail({ mode = 'view' }: { mode?: 'view' | 'edit' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isView = mode === 'view';
  const initializedBranchIdRef = useRef<string | null>(null);
  const initialFormRef = useRef<BranchFormState>(emptyBranchForm);
  const { userRoles, hasPermission } = usePermissions();
  const isAdmin = userRoles.some((role: string) =>
    ['SUPERADMIN', 'OWNER', 'ADMIN', 'CFO', 'MGR', 'CHR'].includes(role),
  );
  const hasBranchEditPermission =
    userRoles.includes('SUPERADMIN') ||
    userRoles.includes('OWNER') ||
    hasPermission('master_data.branch.view');
  const isBranchBrandingRole = userRoles.some(
    (role: string) =>
      role === 'HS' || role === 'SPV' || role.startsWith('SPV-'),
  );
  const isBrandingOnly =
    !isView && isBranchBrandingRole && !hasBranchEditPermission;
  const canEditInternalRelation =
    userRoles.includes('SUPERADMIN') || userRoles.includes('OWNER');
  const canManageIntakeToken = userRoles.some((role: string) =>
    ['SUPERADMIN', 'OWNER', 'CFO', 'MGR', 'SODO'].includes(role),
  );

  const [formData, setFormData] = useState<BranchFormState>(emptyBranchForm);
  const [coordInput, setCoordInput] = useState('');
  const [coordFocused, setCoordFocused] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { data: branch, isLoading, error } = useQuery({
    queryKey: ['branch', id],
    queryFn: () => branchesService.getById(id!),
    enabled: !!id,
    retry: 1,
  });

  const isNonSales = branch?.type === 'NON_SALES';

  const { data: warehouses, isLoading: whLoading } = useQuery({
    queryKey: ['branch-warehouses', id],
    queryFn: async () => {
      if (!id) return [];
      const res = await warehousesService.getAll({ outletId: id, status: 'all', limit: 100 });
      return res.data || [];
    },
    enabled: !!id && !isNonSales,
  });

  const { data: detailedStats, isLoading: loadingStats } = useQuery<BranchStats>({
    queryKey: ['branch-stats', id],
    queryFn: async () => (await branchesService.getDetailedStats(id!)) as BranchStats,
    enabled: !!id,
  });

  const { data: hsUsers = [], isLoading: loadingHSUsers } = useQuery<HsUser[]>({
    queryKey: ['hs-users'],
    queryFn: async () => {
      const response = await api.get('/branches/hs-users/list');
      return Array.isArray(response.data) ? response.data : response.data?.data || [];
    },
  });

  const { data: customersResp, isLoading: loadingCustomers } = useQuery({
    queryKey: ['customers', 'transfer-outlet-options'],
    queryFn: () => customersService.getAll({ page: 1, limit: 100, status: 'active' }),
    enabled: !isView && !!branch && !isNonSales && isAdmin && canEditInternalRelation,
    retry: false,
  });

  const { data: suppliersResp, isLoading: loadingSuppliers } = useQuery({
    queryKey: ['suppliers', 'transfer-outlet-options'],
    queryFn: () => suppliersService.getAll({ page: 1, limit: 100, status: 'active' }),
    enabled: !isView && !!branch && !isNonSales && isAdmin && canEditInternalRelation,
    retry: false,
  });

  const internalEntitiesMutation = useMutation({
    mutationFn: (payload: UpdateInternalEntitiesDto) =>
      branchesService.updateInternalEntities(id!, payload),
    onSuccess: (_updated, payload) => {
      queryClient.invalidateQueries({ queryKey: ['branch', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      if (payload.autoCreateCustomer) {
        queryClient.invalidateQueries({ queryKey: ['customers'] });
      }
      if (payload.autoCreateSupplier) {
        queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      }
      toast.success(
        payload.autoCreateCustomer
          ? 'Customer internal dibuat dan ditautkan.'
          : payload.autoCreateSupplier
            ? 'Supplier internal dibuat dan ditautkan.'
            : payload.customerId === null
              ? 'Tautan customer internal dikosongkan.'
              : payload.supplierId === null
                ? 'Tautan supplier internal dikosongkan.'
                : 'Relasi transfer outlet diperbarui.',
      );
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.message || 'Gagal memperbarui relasi transfer outlet.');
    },
  });

  const { data: missingCoaMappings } = useQuery({
    queryKey: ['branch-coa-mapping-status', id],
    queryFn: async () => {
      try {
        const data = await financeService.getCoaMappings();
        const groups = data?.branches ?? data?.branchMappings ?? [];
        const row = groups.find((g) => (g.branchId || g.branch?.id) === id);
        const missing: string[] = [];
        if (!row || !readBranchCoaValue(row, 'BANK_SPP')) missing.push('Bank SPP');
        if (!row || !readBranchCoaValue(row, 'PETTY_CASH')) missing.push('Petty Cash');
        return missing;
      } catch {
        return null;
      }
    },
    enabled: !!id,
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (payload: UpdateBranchDto) => branchesService.update(id!, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branch', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (e: any) => {
      setSaveError(
        e?.response?.data?.message || e?.message || 'Gagal menyimpan perubahan cabang.',
      );
    },
  });

  const uploadPrintLogoMutation = useMutation({
    mutationFn: (file: File) => branchesService.uploadPrintLogo(id!, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branch', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      toast.success('Logo faktur berhasil disimpan.');
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.message || 'Gagal mengunggah logo faktur.');
    },
  });

  const deletePrintLogoMutation = useMutation({
    mutationFn: () => branchesService.deletePrintLogo(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branch', id] });
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      toast.success('Logo faktur dihapus.');
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.message || 'Gagal menghapus logo faktur.');
    },
  });

  const rotateMutation = useMutation({
    mutationFn: () => {
      if (!branch?.id) throw new Error('Cabang tidak ditemukan.');
      return stockRequestsService.rotateIntakeToken(branch.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branch', id] });
      queryClient.invalidateQueries({ queryKey: ['stock-request-intake-links'] });
      toast.success('Token diputar — slug link tetap sama.');
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.message || 'Gagal memutar token.');
    },
  });

  const ensureIntakeMutation = useMutation({
    mutationFn: () => {
      if (!branch?.id) throw new Error('Cabang tidak ditemukan.');
      return branchesService.ensureIntakeToken(branch.id);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['branch', id] });
      queryClient.invalidateQueries({ queryKey: ['stock-request-intake-links'] });
      toast.success(
        res.created ? 'Link request berhasil dibuat.' : 'Link request sudah tersedia.',
      );
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.message || 'Gagal membuat link request.');
    },
  });

  // Populate the inline form once per branch id so refetches (e.g. token rotate)
  // never discard unsaved inline edits.
  useEffect(() => {
    if (!branch) return;
    if (initializedBranchIdRef.current === branch.id) return;
    initializedBranchIdRef.current = branch.id;
    const next: BranchFormState = {
      name: branch.name || '',
      type: branch.type || 'SALES',
      latitude: branch.latitude != null ? String(branch.latitude) : '',
      longitude: branch.longitude != null ? String(branch.longitude) : '',
      attendanceRadiusM: toNullableNumber(branch.attendanceRadiusM),
      outletLevel: toNullableNumber(branch.outletLevel) ?? 1,
      group: branch.group || '',
      phone: branch.phone || '',
      email: branch.email || '',
      address: branch.address || '',
      subdistrict: branch.subdistrict || '',
      city: branch.city || '',
      province: branch.province || '',
      director: branch.director || '',
      contactPerson: branch.contactPerson || '',
      mobilePhone: branch.mobilePhone || '',
      printHeaderTitle: branch.printHeaderTitle || '',
      printHeaderSubtitle: branch.printHeaderSubtitle || '',
      headOfServiceId: branch.headOfServiceId || branch.headOfService?.id || '',
      isActive: branch.isActive !== false,
    };
    initialFormRef.current = next;
    setFormData(next);
    setCoordFocused(false);
  }, [branch]);

  // Keep the Titik Lokasi text field synced with map/coordinate updates.
  useEffect(() => {
    if (!coordFocused) {
      setCoordInput(formatCoordPair(formData.latitude, formData.longitude));
    }
  }, [formData.latitude, formData.longitude, coordFocused]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (error || !branch) {
    return (
      <div className="w-full text-center py-12">
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm max-w-md mx-auto">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error)?.message || 'Cabang tidak ditemukan'}
          </p>
        </div>
        <Button
          variant="link"
          onClick={() => navigate('/branches')}
          className="mt-4"
        >
          Kembali ke daftar cabang
        </Button>
      </div>
    );
  }

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);

  const storeList = warehouses || [];
  const activeWarehousesCount = storeList.filter((warehouse) => warehouse.isActive).length;
  const userCount =
    detailedStats?.users?.userBranches ??
    detailedStats?.users?.userRoles ??
    branch.userCount ??
    0;

  const intakeUrl = branch.intakePath
    ? `${window.location.origin}${branch.intakePath}`
    : branch.intakeToken
      ? `${window.location.origin}/r/${branch.intakeToken}`
      : '';
  const customerIntakeSlugOrToken = branch.intakeSlug || branch.intakeToken || '';
  const customerIntakeUrl = customerIntakeSlugOrToken
    ? `${window.location.origin}/c/${customerIntakeSlugOrToken}`
    : '';
  const isMissingIntake = !branch.intakeToken || !branch.intakeSlug;

  const customerRelationOptions = [
    ...(branch.linkedCustomer
      ? [
          {
            value: branch.linkedCustomer.id,
            label: branch.linkedCustomer.name,
            sub: branch.linkedCustomer.customerCode,
          },
        ]
      : []),
    ...(customersResp?.data ?? [])
      .filter((customer) => customer.id !== branch.linkedCustomer?.id)
      .map((customer) => ({
        value: customer.id,
        label: customer.name,
        sub: customer.customerCode,
      })),
  ];

  const supplierRelationOptions = [
    ...(branch.linkedSupplier
      ? [
          {
            value: branch.linkedSupplier.id,
            label: branch.linkedSupplier.name,
            sub: branch.linkedSupplier.supplierCode,
          },
        ]
      : []),
    ...(suppliersResp?.data ?? [])
      .filter((supplier) => supplier.id !== branch.linkedSupplier?.id)
      .map((supplier) => ({
        value: supplier.id,
        label: supplier.name,
        sub: supplier.supplierCode,
      })),
  ];

  const updateForm = (patch: Partial<BranchFormState>) => {
    setFormData((prev) => ({ ...prev, ...patch }));
    setSaveError(null);
  };

  const commitCoordInput = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      updateForm({ latitude: '', longitude: '' });
      setCoordInput('');
      return;
    }
    const parsed = parseCoordInput(trimmed);
    if (!parsed) {
      toast.error('Format koordinat tidak valid. Gunakan "lat, lng" atau link Google Maps.');
      setCoordInput(formatCoordPair(formData.latitude, formData.longitude));
      return;
    }
    const latitude = String(parsed.lat);
    const longitude = String(parsed.lng);
    updateForm({ latitude, longitude });
    setCoordInput(formatCoordPair(latitude, longitude));
  };

  const handleCoordPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const parsed = parseCoordInput(pasted);
    if (!parsed) return;
    e.preventDefault();
    const latitude = String(parsed.lat);
    const longitude = String(parsed.lng);
    updateForm({ latitude, longitude });
    setCoordInput(formatCoordPair(latitude, longitude));
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSaveError(null);
    const payload: UpdateBranchDto = isBrandingOnly
      ? {
          printHeaderTitle: formData.printHeaderTitle,
          printHeaderSubtitle: formData.printHeaderSubtitle,
        }
      : {
          name: formData.name,
          type: formData.type,
          group: formData.group,
          phone: formData.phone,
          email: formData.email,
          address: formData.address,
          subdistrict: formData.subdistrict,
          city: formData.city,
          province: formData.province,
          director: formData.director,
          contactPerson: formData.contactPerson,
          mobilePhone: formData.mobilePhone,
          printHeaderTitle: formData.printHeaderTitle,
          printHeaderSubtitle: formData.printHeaderSubtitle,
          headOfServiceId: formData.headOfServiceId || null,
          isActive: formData.isActive,
          latitude: parseOptionalNumber(formData.latitude),
          longitude: parseOptionalNumber(formData.longitude),
          attendanceRadiusM: formData.attendanceRadiusM,
          outletLevel: Math.max(1, formData.outletLevel ?? 1),
        };
    updateMutation.mutate(payload);
  };

  const handleReset = () => {
    const initial = initialFormRef.current;
    setFormData(initial);
    setCoordInput(formatCoordPair(initial.latitude, initial.longitude));
    setCoordFocused(false);
    setSaveError(null);
    updateMutation.reset();
  };

  const handleCopyIntakeLink = async () => {
    try {
      await navigator.clipboard.writeText(intakeUrl);
      toast.success('Link request disalin.');
    } catch {
      toast.error('Gagal menyalin otomatis — salin manual dari kolom.');
    }
  };

  const handleCopyCustomerIntakeLink = async () => {
    try {
      await navigator.clipboard.writeText(customerIntakeUrl);
      toast.success('Link formulir pelanggan disalin.');
    } catch {
      toast.error('Gagal menyalin otomatis — salin manual dari kolom.');
    }
  };

  const handleRotateIntakeToken = () => {
    if (!window.confirm('Putar token link request? Token lama tidak akan berlaku lagi.')) return;
    rotateMutation.mutate();
  };

  const statsSpinner = <Loader2 className="h-4 w-4 animate-spin text-gray-400" />;

  const stockTiles = [
    { label: 'Tersedia', value: formatNumber(detailedStats?.stock?.totalAvailable) },
    { label: 'Reserved', value: formatNumber(detailedStats?.stock?.totalReserved) },
    { label: 'Rusak', value: formatNumber(detailedStats?.stock?.totalDamaged) },
    { label: 'Stock Movements', value: formatNumber(detailedStats?.inventory?.stockMovements) },
    {
      label: 'Transfer Keluar / Masuk',
      value: `${formatNumber(detailedStats?.inventory?.stockTransfersFrom)} / ${formatNumber(
        detailedStats?.inventory?.stockTransfersTo,
      )}`,
    },
    { label: 'Stock Opname', value: formatNumber(detailedStats?.inventory?.stockOpnames) },
  ];

  const tipeLabel =
    branch.type === 'NON_SALES'
      ? 'Non-Sales (Kantor / Operasional)'
      : 'Sales / Outlet';

  const resolvedHSUsers = hsUsers.find(
    (user) => user.id === (branch.headOfServiceId || branch.headOfService?.id),
  );
  const headOfServiceLabel =
    branch.headOfService?.name ||
    resolvedHSUsers?.name ||
    resolvedHSUsers?.fullName ||
    resolvedHSUsers?.email ||
    '';

  const branchLatitude = branch.latitude != null ? String(branch.latitude) : '';
  const branchLongitude = branch.longitude != null ? String(branch.longitude) : '';
  const branchCoords =
    formatCoordPair(branchLatitude, branchLongitude) ||
    [branchLatitude, branchLongitude].filter(Boolean).join(', ');
  const branchRadiusLabel =
    branch.attendanceRadiusM != null ? `${branch.attendanceRadiusM} m` : '';

  const displayLatitude = isView ? branchLatitude : formData.latitude;
  const displayLongitude = isView ? branchLongitude : formData.longitude;
  const displayRadius = isView
    ? branch.attendanceRadiusM != null
      ? String(branch.attendanceRadiusM)
      : ''
    : formData.attendanceRadiusM != null
      ? String(formData.attendanceRadiusM)
      : '';

  const handlePrintLogoUpload = (file: File) => {
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      toast.error('Logo harus berformat PNG atau JPEG.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Ukuran logo maksimal 2MB.');
      return;
    }
    uploadPrintLogoMutation.mutate(file);
  };

  const previewPrintTitle =
    (isView ? branch.printHeaderTitle : formData.printHeaderTitle)?.trim() ||
    branch.name ||
    'IGD PONSEL';
  const previewPrintSubtitle =
    (isView ? branch.printHeaderSubtitle : formData.printHeaderSubtitle)?.trim() ||
    'by: IGD Service Center';
  const previewPrintLogo = branch.printLogoContentUrl || '/logo/igd-group.png';
  const printBrandingBusy =
    uploadPrintLogoMutation.isPending || deletePrintLogoMutation.isPending;

  const printBrandingSection = (
    <section className="flex flex-col gap-3">
      <header className="border-b border-gray-200 dark:border-gray-700 pb-2">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
          Kop &amp; Logo Faktur
        </h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
          Berlaku untuk faktur SR &amp; POS/Sales outlet ini. Alamat &amp; telepon mengikuti profil cabang.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col gap-3">
          <div>
            <span className={labelCls}>Logo Faktur (PNG/JPEG, maks 2MB)</span>
            {isView ? (
              <div className="flex h-10 items-center">
                {branch.printLogoContentUrl ? (
                  <img
                    src={branch.printLogoContentUrl}
                    alt="Logo faktur"
                    className="h-9 w-auto max-w-[180px] object-contain"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Logo default IGD Group
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="branch-print-logo"
                  type="file"
                  accept="image/png,image/jpeg"
                  className="h-9 max-w-[230px] cursor-pointer text-xs"
                  disabled={printBrandingBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) handlePrintLogoUpload(file);
                  }}
                />
                {branch.printLogoContentUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    disabled={printBrandingBusy}
                    onClick={() => deletePrintLogoMutation.mutate()}
                  >
                    {deletePrintLogoMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <X className="h-3.5 w-3.5" />
                    )}
                    Hapus Logo
                  </Button>
                )}
                {uploadPrintLogoMutation.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                )}
              </div>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">
              {branch.printLogoContentUrl
                ? 'Unggah file baru untuk mengganti logo.'
                : 'Tanpa logo khusus, faktur memakai logo default IGD Group.'}
            </p>
          </div>

          <div>
            <label htmlFor="branch-print-header-title" className={labelCls}>
              Judul Kop
            </label>
            <Input
              id="branch-print-header-title"
              type="text"
              value={
                isView
                  ? branch.printHeaderTitle || ''
                  : formData.printHeaderTitle
              }
              onChange={(e) => updateForm({ printHeaderTitle: e.target.value })}
              readOnly={isView}
              placeholder={branch.name || 'IGD PONSEL'}
              data-caps="off"
            />
          </div>

          <div>
            <label htmlFor="branch-print-header-subtitle" className={labelCls}>
              Subjudul Kop
            </label>
            <Input
              id="branch-print-header-subtitle"
              type="text"
              value={
                isView
                  ? branch.printHeaderSubtitle || ''
                  : formData.printHeaderSubtitle
              }
              onChange={(e) =>
                updateForm({ printHeaderSubtitle: e.target.value })
              }
              readOnly={isView}
              placeholder="by: IGD Service Center"
              data-caps="off"
            />
          </div>
        </div>

        <div>
          <span className={labelCls}>Preview Kop Faktur SR</span>
          <div
            className="rounded-lg border border-gray-200 bg-white p-3 text-[#020817]"
            style={{
              colorScheme: 'light',
              color: '#020817',
              fontFamily: 'Roboto, Arial, Helvetica, sans-serif',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 text-[10px] leading-[1.5]">
                <div className="truncate text-[11px] font-bold">
                  {previewPrintTitle} | {previewPrintSubtitle}
                </div>
                <div className="break-words">
                  {branch.address || 'Alamat cabang'}
                </div>
                <div>Telp. {branch.phone || '0853 66688 345'}</div>
              </div>
              <div className="shrink-0 text-center leading-none">
                <img
                  src={previewPrintLogo}
                  alt="Logo faktur"
                  className="mx-auto h-10 w-auto max-w-[120px] object-contain"
                />
                <div className="mt-1 text-[9px] text-[#64748B]">
                  {previewPrintSubtitle}
                </div>
              </div>
              <div className="shrink-0 text-right text-[16px] font-bold leading-tight">
                Tanda Terima
                <br />
                Service
              </div>
            </div>
            <hr className="my-2 border-t border-[#E2E8F0]" />
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <div className="w-full flex flex-col gap-3">
      {/* Header Card */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-5 py-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <button
            type="button"
            onClick={() => navigate('/branches')}
            aria-label="Kembali ke daftar cabang"
            className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-10 h-10 rounded-lg bg-primary-600 text-white flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400"
            >
              <Link to="/admin" className="hover:text-gray-700 dark:hover:text-gray-200">
                Beranda
              </Link>
              <span>&gt;</span>
              <Link to="/branches" className="hover:text-gray-700 dark:hover:text-gray-200">
                Cabang
              </Link>
              <span>&gt;</span>
              <span className="truncate text-gray-700 dark:text-gray-300">
                {isView ? branch.name : 'Edit Cabang'}
              </span>
            </nav>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
                {isView ? branch.name : 'Edit Cabang'}
              </h1>
              <span className="font-mono text-xs text-gray-500 dark:text-gray-400">
                {branch.code}
              </span>
              <Badge
                variant={isNonSales ? 'secondary' : 'outline'}
                className="h-5 px-2 py-0 text-[10px]"
              >
                {isNonSales ? 'Non-Sales' : 'Sales'}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {!isNonSales && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => setLinkModalOpen(true)}
              >
                <Link2 className="h-4 w-4" />
                Link Publik
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => setStockModalOpen(true)}
              >
                <Package className="h-4 w-4" />
                Cek Stok
              </Button>
            </>
          )}
          {isView && (
            <Button asChild size="sm" className="h-9">
              <Link to={`/branches/${id}/edit`}>
                <Edit className="h-4 w-4" />
                Edit
              </Link>
            </Button>
          )}
        </div>
      </section>

      {/* Non-blocking COA Mapping Alert */}
      {missingCoaMappings && missingCoaMappings.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <div className="flex-1">
            <span className="font-medium">Mapping COA cabang belum lengkap:</span>{' '}
            {missingCoaMappings.join(', ')} belum diatur.{' '}
            <Link to="/finance/coa" className="font-medium underline">
              Atur di COA Mappings
            </Link>
          </div>
        </div>
      )}

      {/* Branch Summary Cards */}
      {!isNonSales ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SummaryCard
            title="Total Stok"
            tone="emerald"
            icon={<Box className="h-4 w-4" />}
            value={loadingStats ? statsSpinner : formatNumber(detailedStats?.stock?.totalQuantity)}
            subtitle={
              loadingStats
                ? 'Memuat…'
                : `${formatNumber(detailedStats?.stock?.productStockRecords)} produk`
            }
          />
          <SummaryCard
            title="Revenue Penjualan"
            tone="sky"
            icon={<ShoppingCart className="h-4 w-4" />}
            value={
              loadingStats
                ? statsSpinner
                : formatCurrency(
                    detailedStats?.sales?.completedRevenue ??
                      detailedStats?.sales?.totalRevenue ??
                      0,
                  )
            }
            subtitle={
              loadingStats
                ? 'Memuat…'
                : `${formatNumber(detailedStats?.sales?.totalTransactions)} transaksi`
            }
          />
          <SummaryCard
            title="Service Order"
            tone="amber"
            icon={<Wrench className="h-4 w-4" />}
            value={
              loadingStats
                ? statsSpinner
                : `${formatNumber(detailedStats?.service?.totalOrders)} order`
            }
            subtitle={
              loadingStats
                ? 'Memuat…'
                : formatCurrency(
                    detailedStats?.service?.completedRevenue ??
                      detailedStats?.service?.totalRevenue ??
                      0,
                  )
            }
          />
          <SummaryCard
            title="Karyawan & Gudang"
            tone="primary"
            icon={<Users className="h-4 w-4" />}
            value={loadingStats ? statsSpinner : formatNumber(userCount)}
            subtitle={`${activeWarehousesCount} gudang aktif`}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SummaryCard
            title="Karyawan"
            tone="primary"
            icon={<Users className="h-4 w-4" />}
            value={loadingStats ? statsSpinner : formatNumber(userCount)}
            subtitle={`${formatNumber(
              detailedStats?.users?.employees ?? branch.employeeCount,
            )} karyawan`}
          />
          <SummaryCard
            title="Lokasi & Radius Absensi"
            tone="emerald"
            icon={<MapPin className="h-4 w-4" />}
            value={displayRadius.trim() ? `${displayRadius} m` : '—'}
            subtitle={formatCoordPair(displayLatitude, displayLongitude) || 'Belum diatur'}
          />
        </div>
      )}

      {/* Relasi Transfer Outlet */}
      {!isNonSales && isAdmin && (
        <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 dark:border-gray-700 pb-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                Relasi Transfer Outlet
              </h2>
            </div>
            {!isView && internalEntitiesMutation.isPending && (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            )}
          </div>

          <p className="mt-2 text-xs text-muted-foreground">
            Identitas internal yang dipakai saat transfer stok &amp; faktur antar outlet.
          </p>

          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-950/40 p-3 space-y-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                    Customer Internal
                  </p>
                  <Badge
                    variant={branch.linkedCustomer ? 'secondary' : 'outline'}
                    className="h-5 px-2 py-0 text-[10px]"
                  >
                    {branch.linkedCustomer ? branch.linkedCustomer.customerCode : 'Belum tertaut'}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Pembeli saat outlet lain menjual/transfer ke cabang ini
                </p>
                {isView ? (
                  <p className="mt-1 text-xs font-medium text-gray-900 dark:text-gray-100">
                    {branch.linkedCustomer?.name || '—'}
                  </p>
                ) : (
                  branch.linkedCustomer && (
                    <p className="mt-1 text-xs font-medium text-gray-900 dark:text-gray-100">
                      {branch.linkedCustomer.name}
                    </p>
                  )
                )}
              </div>
              {!isView && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-[180px] flex-1">
                    <SearchableSelect
                      options={customerRelationOptions}
                      value={branch.linkedCustomer?.id || ''}
                      onChange={(value) => {
                        if (!value || value === branch.linkedCustomer?.id) return;
                        internalEntitiesMutation.mutate({ customerId: value });
                      }}
                      placeholder={loadingCustomers ? 'Memuat customer…' : 'Pilih customer internal…'}
                      searchPlaceholder="Cari customer…"
                      selectSize="sm"
                      disabled={!canEditInternalRelation || internalEntitiesMutation.isPending}
                    />
                  </div>
                  {branch.linkedCustomer && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 shrink-0 p-0"
                      title="Kosongkan tautan customer internal"
                      aria-label="Kosongkan tautan customer internal"
                      disabled={!canEditInternalRelation || internalEntitiesMutation.isPending}
                      onClick={() => internalEntitiesMutation.mutate({ customerId: null })}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1 px-2 text-xs"
                    disabled={!canEditInternalRelation || internalEntitiesMutation.isPending}
                    onClick={() => internalEntitiesMutation.mutate({ autoCreateCustomer: true })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Buat Otomatis
                  </Button>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-950/40 p-3 space-y-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                    Supplier Internal
                  </p>
                  <Badge
                    variant={branch.linkedSupplier ? 'secondary' : 'outline'}
                    className="h-5 px-2 py-0 text-[10px]"
                  >
                    {branch.linkedSupplier ? branch.linkedSupplier.supplierCode : 'Belum tertaut'}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Penjual saat cabang ini menjual/transfer ke outlet lain
                </p>
                {isView ? (
                  <p className="mt-1 text-xs font-medium text-gray-900 dark:text-gray-100">
                    {branch.linkedSupplier?.name || '—'}
                  </p>
                ) : (
                  branch.linkedSupplier && (
                    <p className="mt-1 text-xs font-medium text-gray-900 dark:text-gray-100">
                      {branch.linkedSupplier.name}
                    </p>
                  )
                )}
              </div>
              {!isView && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-[180px] flex-1">
                    <SearchableSelect
                      options={supplierRelationOptions}
                      value={branch.linkedSupplier?.id || ''}
                      onChange={(value) => {
                        if (!value || value === branch.linkedSupplier?.id) return;
                        internalEntitiesMutation.mutate({ supplierId: value });
                      }}
                      placeholder={loadingSuppliers ? 'Memuat supplier…' : 'Pilih supplier internal…'}
                      searchPlaceholder="Cari supplier…"
                      selectSize="sm"
                      disabled={!canEditInternalRelation || internalEntitiesMutation.isPending}
                    />
                  </div>
                  {branch.linkedSupplier && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 shrink-0 p-0"
                      title="Kosongkan tautan supplier internal"
                      aria-label="Kosongkan tautan supplier internal"
                      disabled={!canEditInternalRelation || internalEntitiesMutation.isPending}
                      onClick={() => internalEntitiesMutation.mutate({ supplierId: null })}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1 px-2 text-xs"
                    disabled={!canEditInternalRelation || internalEntitiesMutation.isPending}
                    onClick={() => internalEntitiesMutation.mutate({ autoCreateSupplier: true })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Buat Otomatis
                  </Button>
                </div>
              )}
            </div>
          </div>

          {!isView && !canEditInternalRelation && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Hanya SUPERADMIN/OWNER yang dapat mengubah relasi transfer outlet.
            </p>
          )}
        </section>
      )}

      {/* Main Branch Profile & Settings Card */}
      {isView || isBrandingOnly ? (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 flex flex-col gap-8">
          {/* Informasi Cabang */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                Informasi Cabang
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Identitas utama, tipe, status, dan penanggung jawab
              </p>
            </header>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ViewField label="Kode Cabang" value={branch.code} mono />
              <ViewField label="Nama" value={branch.name} />
              <ViewField label="Tipe" value={tipeLabel} />
              <ViewField
                label="Status"
                value={branch.isActive !== false ? 'Aktif' : 'Tidak Aktif'}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ViewField label="Grup" value={branch.group} />
              <ViewField label="Level Outlet" value={branch.outletLevel} mono />
              <ViewField label="Head of Service (HS)" value={headOfServiceLabel} />
              <ViewField label="Direktur" value={branch.director} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ViewField label="Contact Person" value={branch.contactPerson} />
              <ViewField label="No. HP / WhatsApp" value={branch.mobilePhone} mono />
            </div>
          </section>

          {/* Alamat & Kontak */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                Alamat &amp; Kontak
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Alamat wilayah, kontak komunikasi, dan titik lokasi absensi
              </p>
            </header>
            <ViewField label="Alamat Lengkap" value={branch.address} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <ViewField label="Provinsi" value={branch.province} />
              <ViewField label="Kabupaten/Kota" value={branch.city} />
              <ViewField label="Kecamatan" value={branch.subdistrict} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ViewField label="Telepon" value={branch.phone} mono />
              <ViewField label="Email" value={branch.email} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ViewField label="Titik Lokasi" value={branchCoords} mono />
              <ViewField label="Radius Absensi" value={branchRadiusLabel} mono />
            </div>
          </section>

          {isBrandingOnly ? (
            <form onSubmit={handleSave} className="flex flex-col gap-8">
              {printBrandingSection}
              {saveError && (
                <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                  {saveError}
                </p>
              )}
              {updateMutation.isSuccess && !saveError && (
                <p className="text-sm text-green-600 dark:text-green-400">Perubahan tersimpan.</p>
              )}
              <footer className="pt-4 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  onClick={handleReset}
                  disabled={updateMutation.isPending}
                >
                  Batal
                </Button>
                <Button type="submit" className="h-10" disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {updateMutation.isPending ? 'Menyimpan...' : 'Simpan Perubahan'}
                </Button>
              </footer>
            </form>
          ) : (
            printBrandingSection
          )}
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 flex flex-col gap-8"
        >
          {/* Group 1: Informasi Cabang */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                Informasi Cabang
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Identitas utama, tipe, status, dan penanggung jawab
              </p>
            </header>

            <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start lg:flex-nowrap">
              <div className="w-full shrink-0 sm:w-36">
                <label htmlFor="branch-code" className={labelCls}>
                  Kode Cabang
                </label>
                <Input
                  id="branch-code"
                  type="text"
                  readOnly
                  disabled
                  value={branch.code}
                  className="bg-gray-50 dark:bg-gray-950 font-mono text-xs text-gray-500 dark:text-gray-400"
                  data-caps="off"
                />
              </div>
              <div className="w-full min-w-0 sm:flex-1 sm:min-w-[200px]">
                <label htmlFor="branch-name-input" className={labelCls}>
                  Nama Cabang <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <Input
                  id="branch-name-input"
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => updateForm({ name: e.target.value })}
                  placeholder="Nama cabang"
                />
              </div>
              <div className="w-full shrink-0 sm:w-48">
                <label htmlFor="branch-type-select" className={labelCls}>
                  Tipe Cabang
                </label>
                <FormSelect
                  id="branch-type-select"
                  value={formData.type}
                  onChange={(e) => updateForm({ type: e.target.value as BranchType })}
                >
                  <option value="SALES">Sales / Outlet</option>
                  <option value="NON_SALES">Non-Sales (Kantor / Operasional)</option>
                </FormSelect>
              </div>
              <div className="w-full shrink-0 sm:w-auto">
                <span className={labelCls}>Status</span>
                <div className="flex h-10 items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={formData.isActive}
                    aria-label="Status Cabang Aktif"
                    onClick={() => updateForm({ isActive: !formData.isActive })}
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      formData.isActive
                        ? 'bg-emerald-500'
                        : 'bg-gray-300 dark:bg-gray-600',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
                        formData.isActive ? 'translate-x-6' : 'translate-x-1',
                      )}
                    />
                  </button>
                  <span
                    className={cn(
                      'text-xs font-medium',
                      formData.isActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-gray-500 dark:text-gray-400',
                    )}
                  >
                    {formData.isActive ? 'Aktif' : 'Tidak Aktif'}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="branch-group" className={labelCls}>
                  Grup
                </label>
                <Input
                  id="branch-group"
                  type="text"
                  value={formData.group}
                  onChange={(e) => updateForm({ group: e.target.value })}
                  placeholder="Pusat, Cabang"
                />
              </div>
              <div>
                <label htmlFor="branch-outlet-level" className={labelCls}>
                  Level Outlet
                </label>
                <NumberInput
                  id="branch-outlet-level"
                  integer={true}
                  min={1}
                  step={1}
                  value={formData.outletLevel}
                  onValueChange={(outletLevel) => updateForm({ outletLevel })}
                  placeholder="1"
                  className="font-mono"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Level 1 = Pusat/Distributor, dapat melakukan Transfer Outlet
                </p>
              </div>
              <div>
                <label htmlFor="branch-head-of-service" className={labelCls}>
                  Head of Service (HS)
                  {formData.type === 'SALES' ? (
                    <span className="text-red-500 dark:text-red-400"> *</span>
                  ) : (
                    <span className="text-gray-400 dark:text-gray-500"> (Opsional)</span>
                  )}
                </label>
                <FormSelect
                  id="branch-head-of-service"
                  required={formData.type === 'SALES'}
                  disabled={loadingHSUsers}
                  value={formData.headOfServiceId}
                  onChange={(e) => updateForm({ headOfServiceId: e.target.value })}
                  placeholder={
                    loadingHSUsers ? 'Memuat data HS...' : 'Pilih Head of Service'
                  }
                >
                  {hsUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {hsUserLabel(user)}
                      {user.phone ? ` (${user.phone})` : ''}
                    </option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <label htmlFor="branch-director" className={labelCls}>
                  Direktur
                </label>
                <Input
                  id="branch-director"
                  type="text"
                  value={formData.director}
                  onChange={(e) => updateForm({ director: e.target.value })}
                  placeholder="Nama direktur"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="branch-contact-person" className={labelCls}>
                  Contact Person
                </label>
                <Input
                  id="branch-contact-person"
                  type="text"
                  value={formData.contactPerson}
                  onChange={(e) => updateForm({ contactPerson: e.target.value })}
                  placeholder="Nama contact person"
                />
              </div>
              <div>
                <label htmlFor="branch-mobile-phone" className={labelCls}>
                  No. HP / WhatsApp
                </label>
                <Input
                  id="branch-mobile-phone"
                  type="tel"
                  value={formData.mobilePhone}
                  onChange={(e) => updateForm({ mobilePhone: e.target.value })}
                  placeholder="081234567890"
                  data-caps="off"
                />
              </div>
            </div>
          </section>

          {/* Group 2: Alamat & Kontak */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-gray-200 dark:border-gray-700 pb-3">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                Alamat &amp; Kontak
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Alamat wilayah, kontak komunikasi, dan titik lokasi absensi
              </p>
            </header>

            <div>
              <label htmlFor="branch-address" className={labelCls}>
                Alamat Lengkap
              </label>
              <Input
                id="branch-address"
                type="text"
                value={formData.address}
                onChange={(e) => updateForm({ address: e.target.value })}
                placeholder="Jl. Contoh No. 123"
              />
            </div>

            <WilayahCascade
              value={{
                province: formData.province,
                city: formData.city,
                subdistrict: formData.subdistrict,
              }}
              onChange={(next) => updateForm(next)}
              required
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="branch-phone" className={labelCls}>
                  Telepon
                </label>
                <Input
                  id="branch-phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => updateForm({ phone: e.target.value })}
                  placeholder="081234567890"
                  data-caps="off"
                />
              </div>
              <div>
                <label htmlFor="branch-email" className={labelCls}>
                  Email
                </label>
                <Input
                  id="branch-email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => updateForm({ email: e.target.value })}
                  placeholder="cabang@example.com"
                  data-caps="off"
                />
              </div>
            </div>

            <LocationMapPicker
              latitude={formData.latitude}
              longitude={formData.longitude}
              radiusM={
                formData.attendanceRadiusM != null ? String(formData.attendanceRadiusM) : ''
              }
              label={formData.name || branch.name}
              onChange={({ latitude, longitude }) =>
                updateForm({ latitude, longitude })
              }
              heightClass="h-56"
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="branch-coordinates" className={labelCls}>
                  Titik Lokasi
                </label>
                <Input
                  id="branch-coordinates"
                  type="text"
                  value={coordInput}
                  onChange={(e) => setCoordInput(e.target.value)}
                  onFocus={() => setCoordFocused(true)}
                  onBlur={() => {
                    commitCoordInput(coordInput);
                    setCoordFocused(false);
                  }}
                  onPaste={handleCoordPaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="-8.172400, 113.700700"
                  spellCheck={false}
                  className="font-mono text-xs"
                  data-caps="off"
                />
              </div>
              <div>
                <label htmlFor="branch-radius" className={labelCls}>
                  Radius Absensi (meter)
                </label>
                <NumberInput
                  id="branch-radius"
                  integer={true}
                  min={10}
                  max={50000}
                  step={1}
                  value={formData.attendanceRadiusM}
                  onValueChange={(attendanceRadiusM) =>
                    updateForm({ attendanceRadiusM })
                  }
                  placeholder="100"
                  className="font-mono"
                />
              </div>
            </div>
          </section>

          {printBrandingSection}

          {saveError && (
            <p className="text-sm text-red-600 dark:text-red-400" role="alert">
              {saveError}
            </p>
          )}
          {updateMutation.isSuccess && !saveError && (
            <p className="text-sm text-green-600 dark:text-green-400">Perubahan tersimpan.</p>
          )}

          {/* Save Footer */}
          <footer className="pt-4 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={handleReset}
              disabled={updateMutation.isPending}
            >
              Batal
            </Button>
            <Button type="submit" className="h-10" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {updateMutation.isPending ? 'Menyimpan...' : 'Simpan Perubahan'}
            </Button>
          </footer>
        </form>
      )}

      {/* Inventory & Gudang Modal */}
      <Dialog open={stockModalOpen} onOpenChange={setStockModalOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-primary" />
              Inventory &amp; Gudang
            </DialogTitle>
            <DialogDescription>
              Ringkasan stok dan gudang outlet {branch.name}.
            </DialogDescription>
          </DialogHeader>

          {loadingStats ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 text-primary-600 dark:text-primary-400 animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {stockTiles.map((tile) => (
                <StatTile key={tile.label} label={tile.label} value={tile.value} />
              ))}
            </div>
          )}

          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
              <WarehouseIcon className="h-4 w-4 text-primary" />
              Gudang Outlet Ini ({storeList.length})
            </h3>
            {whLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 text-primary-600 dark:text-primary-400 animate-spin" />
              </div>
            ) : storeList.length === 0 ? (
              <p className="py-3 text-sm text-gray-500 dark:text-gray-400">
                Belum ada gudang untuk outlet ini.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {storeList.map((wh) => (
                  <Link
                    key={wh.id}
                    to={`/warehouses/${wh.id}`}
                    onClick={() => setStockModalOpen(false)}
                    className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-950 p-3 transition-colors hover:border-primary/40 hover:bg-primary-50/40 dark:hover:bg-primary-950/30"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {wh.name}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-gray-500 dark:text-gray-400">
                        {wh.code}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold',
                        wh.isActive
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
                      )}
                    >
                      {wh.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between sm:space-x-0">
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm" className="h-9">
                <Link to="/inventory/stock" onClick={() => setStockModalOpen(false)}>
                  Buka Daftar Stok Produk
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="h-9">
                <Link
                  to={`/warehouses?outletId=${id}`}
                  onClick={() => setStockModalOpen(false)}
                >
                  Kelola Gudang
                </Link>
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => setStockModalOpen(false)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Link Publik Outlet Modal */}
      <Dialog open={linkModalOpen} onOpenChange={setLinkModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-primary" />
              Link Publik Outlet
            </DialogTitle>
            <DialogDescription>
              Dibuat otomatis saat outlet dibuat — bagikan link request stok dan formulir pelanggan
              ke ASA/CS, keduanya terbuka tanpa login.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {intakeUrl ? (
              <>
                <div>
                  <label htmlFor="intake-link-input" className={labelCls}>
                    URL Link Request
                  </label>
                  <Input
                    id="intake-link-input"
                    readOnly
                    value={intakeUrl}
                    className="font-mono text-xs"
                    onFocus={(e) => e.target.select()}
                    data-caps="off"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    onClick={handleCopyIntakeLink}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Salin Link
                  </Button>
                  {!isView && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9"
                      onClick={handleRotateIntakeToken}
                      disabled={rotateMutation.isPending}
                    >
                      <RefreshCw
                        className={cn('h-3.5 w-3.5', rotateMutation.isPending && 'animate-spin')}
                      />
                      {rotateMutation.isPending ? 'Memutar…' : 'Putar Token'}
                    </Button>
                  )}
                  {isMissingIntake && canManageIntakeToken && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9"
                      onClick={() => ensureIntakeMutation.mutate()}
                      disabled={ensureIntakeMutation.isPending}
                    >
                      {ensureIntakeMutation.isPending && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Lengkapi Token
                    </Button>
                  )}
                </div>
              </>
            ) : canManageIntakeToken ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Outlet ini belum memiliki link/token request.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9"
                  onClick={() => ensureIntakeMutation.mutate()}
                  disabled={ensureIntakeMutation.isPending}
                >
                  {ensureIntakeMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  Buat Link Request
                </Button>
              </>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Belum ada link — hubungi admin.
              </p>
            )}
            {customerIntakeUrl && (
              <div className="space-y-3 border-t pt-3">
                <div>
                  <label htmlFor="customer-intake-link-input" className={labelCls}>
                    URL Link Formulir Pelanggan
                  </label>
                  <Input
                    id="customer-intake-link-input"
                    readOnly
                    value={customerIntakeUrl}
                    className="font-mono text-xs"
                    onFocus={(e) => e.target.select()}
                    data-caps="off"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    onClick={handleCopyCustomerIntakeLink}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Salin Link
                  </Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => setLinkModalOpen(false)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
