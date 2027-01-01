import { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Save, Loader2, ArrowLeft, Wrench, User, Package, Search, Plus } from 'lucide-react';
import { serviceOrdersService } from '../../services/service-orders.service';
import { api } from '../../services/api';
import { salesService } from '../../services/sales.service';
import { customersService } from '../../services/customers.service';
import { toast } from 'sonner';
import KecamatanSearch from '@/components/KecamatanSearch';
import { BreadcrumbHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import LockModal, { LOCK_TYPE_LABELS, type LockType } from '@/components/services/LockModal';
import PatternPad from '@/components/services/PatternPad';
import { usePermissions } from '@/hooks/usePermissions';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import { mandatoryRulesService } from '@/services/mandatory-rules.service';
import { toNullableNumber } from '@/utils/numberInput';

// Common device units for combobox suggestions
const COMMON_DEVICE_UNITS = [
  'Samsung Galaxy A52',
  'Samsung Galaxy A54',
  'Samsung Galaxy S23',
  'Samsung Galaxy S24',
  'iPhone 13',
  'iPhone 14',
  'iPhone 15',
  'Xiaomi Redmi Note 12',
  'Xiaomi Redmi Note 13',
  'OPPO Reno 10',
  'OPPO A78',
  'Vivo V29',
  'Realme 11 Pro',
  'ASUS ROG Phone 7',
  'Google Pixel 8',
  'MacBook Air M1',
  'MacBook Air M2',
  'MacBook Pro M3',
  'ASUS Vivobook 14',
  'Lenovo ThinkPad X1',
  'HP Pavilion 15',
  'Dell Inspiron 16',
  'iPad Air 5',
  'iPad Pro 12.9',
  'Samsung Galaxy Tab S9',
];

// Service type code defaults
const SERVICE_TYPE_DEFAULTS: Record<string, { code: string; hasSubType: boolean }> = {
  'SVC-INTERFACE': { code: 'SVC-INTERFACE', hasSubType: true },
  'SVC-HARDWARE': { code: 'SVC-HARDWARE', hasSubType: true },
  'SVC-SOFTWARE': { code: 'SVC-SOFTWARE', hasSubType: true },
};

const toLocalDateTimeInput = (value?: string | Date | null) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function ServiceOrderForm() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasAnyPermission } = usePermissions();
  const canRevealLock = hasAnyPermission([
    'action.service.smart_repair.work',
    'action.service.edit',
    'action.service.assign',
  ]);
  const isEdit = !!id;
  const customerIdFromUrl = searchParams.get('customerId');

  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [debouncedCustomerSearchQuery] = useDebouncedValue(customerSearchQuery, SEARCH_DEBOUNCE_MS, (v) => v.trim().length < 2);
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [showCreateCustomerModal, setShowCreateCustomerModal] = useState(false);

  // Pre-form step state
  const [showPreForm, setShowPreForm] = useState(!isEdit);
  const [selectedServiceTypeId, setSelectedServiceTypeId] = useState('');
  const [selectedSubType, setSelectedSubType] = useState<'quick' | 'inap' | ''>('');

  // Device unit combobox
  const [deviceUnitFilter, setDeviceUnitFilter] = useState('');
  const [showDeviceUnits, setShowDeviceUnits] = useState(false);

  const [formData, setFormData] = useState({
    customerId: '',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerSubdistrict: '',
    customerCity: '',
    customerProvince: '',
    deviceType: 'handphone' as 'handphone' | 'laptop' | 'tablet' | 'other',
    deviceUnit: '',
    deviceColor: '',
    deviceSerial: '',
    deviceImei: '',
    deviceCondition: '',
    complaint: '',
    initialDiagnosis: '',
    serviceTypeId: '',
    serviceSubType: '' as 'quick' | 'inap' | '',
    estimatedCost: null as number | null,
    priority: 'normal' as 'normal' | 'urgent',
    promisedDate: '',
    receivedDate: toLocalDateTimeInput(new Date()),
    customerNotes: '',
    assignedTechnicianId: '',
  });

  // IGDERP-185: lock credential lives in a modal, mirroring Smart Repair intake.
  const [lockType, setLockType] = useState<LockType>('none');
  const [lockValue, setLockValue] = useState('');
  const [lockTouched, setLockTouched] = useState(false);
  const [openLock, setOpenLock] = useState(false);
  const [openLockView, setOpenLockView] = useState(false);
  const [lockReveal, setLockReveal] = useState<{ lockType: string; value: string | null } | null>(null);
  const [showLockValue, setShowLockValue] = useState(false);
  const [lockLoading, setLockLoading] = useState(false);

  // IGDERP-169: device types strictly from master (no free "lainnya")
  const { data: deviceTypes = [] } = useQuery({
    queryKey: ['service-order-form', 'device-types'],
    queryFn: async () => {
      const res = await api.get('/device-types/active');
      return res.data?.data || res.data || [];
    },
  });

  // Fetch customer data if customerId is provided in URL
  const { data: customerFromUrl } = useQuery({
    queryKey: ['customer', customerIdFromUrl],
    queryFn: () => customersService.getById(customerIdFromUrl!),
    enabled: !!customerIdFromUrl && !isEdit,
  });

  // Customer search query
  const { data: customerSearchResults = [], isFetching: customerSearchFetching } = useQuery({
    queryKey: ['customers', 'search', debouncedCustomerSearchQuery],
    queryFn: () => salesService.searchCustomers(debouncedCustomerSearchQuery),
    enabled: debouncedCustomerSearchQuery.trim().length >= 2 && showCustomerSearch,
  });

  const { data: serviceOrder, isLoading: loadingServiceOrder } = useQuery({
    queryKey: ['service-order', id],
    queryFn: () => serviceOrdersService.getById(id!),
    enabled: !!id,
  });

  // Fetch eligible technicians for the order's outlet
  const technicianBranchId = (serviceOrder as any)?.branchId as string | undefined;
  const { data: technicians = [] } = useQuery({
    queryKey: ['technicians', technicianBranchId],
    queryFn: async () => {
      const res = await api.get('/users/technicians', {
        params: { branchId: technicianBranchId || undefined },
      });
      const rows = res.data?.data || res.data || [];
      return Array.isArray(rows) ? rows : [];
    },
    enabled: true,
  });

  const { data: serviceTypes } = useQuery({
    queryKey: ['service-types'],
    queryFn: async () => {
      const res = await api.get('/service-types');
      return res.data.data || res.data;
    },
  });

  useEffect(() => {
    if (serviceOrder) {
      setFormData({
        customerId: (serviceOrder as any).customerId || '',
        customerName: (serviceOrder as any).customerName || '',
        customerPhone: (serviceOrder as any).customerPhone || '',
        customerEmail: (serviceOrder as any).customerEmail || '',
        customerSubdistrict: (serviceOrder as any)?.customer?.subdistrict || '',
        customerCity: (serviceOrder as any)?.customer?.city || (serviceOrder as any)?.customerCity || '',
        customerProvince: (serviceOrder as any)?.customer?.province || (serviceOrder as any)?.customerProvince || '',
        deviceType: (serviceOrder as any).deviceType || 'handphone',
        deviceUnit: (serviceOrder as any).deviceUnit || '',
        deviceColor: (serviceOrder as any).deviceColor || '',
        deviceSerial: (serviceOrder as any).deviceSerial || '',
        deviceImei: (serviceOrder as any).deviceImei || '',
        deviceCondition: (serviceOrder as any).deviceCondition || '',
        complaint: (serviceOrder as any).complaint || '',
        initialDiagnosis: (serviceOrder as any).initialDiagnosis || '',
        serviceTypeId: (serviceOrder as any).serviceTypeId || '',
        serviceSubType: (serviceOrder as any).serviceSubType || '',
        estimatedCost: toNullableNumber((serviceOrder as any).estimatedCost),
        priority: (serviceOrder as any).priority || 'normal',
        promisedDate: (serviceOrder as any).promisedDate 
          ? new Date((serviceOrder as any).promisedDate).toISOString().split('T')[0] 
          : '',
        receivedDate: toLocalDateTimeInput((serviceOrder as any).receivedDate),
        customerNotes: (serviceOrder as any).customerNotes || '',
        assignedTechnicianId: (serviceOrder as any).assignedTechnicianId || '',
      });
      const soLockType = ((serviceOrder as any).deviceLockType || 'none') as LockType;
      setLockType(soLockType);
      const soPassword = (serviceOrder as any).devicePassword;
      setLockValue(typeof soPassword === 'string' ? soPassword : '');
      setLockTouched(false);
      setLockReveal(null);
      setShowLockValue(false);
      // Populate pre-form from existing data
      if ((serviceOrder as any).serviceTypeId) {
        setSelectedServiceTypeId((serviceOrder as any).serviceTypeId);
      }
      if ((serviceOrder as any).serviceSubType) {
        setSelectedSubType((serviceOrder as any).serviceSubType);
      }
    } else if (customerFromUrl && !isEdit) {
      // Auto-fill customer data from URL parameter
      setFormData((prev) => ({
        ...prev,
        customerId: customerFromUrl.id || '',
        customerName: customerFromUrl.name || '',
        customerPhone: customerFromUrl.phone || '',
        customerEmail: customerFromUrl.email || '',
        customerSubdistrict: (customerFromUrl as any).subdistrict || '',
        customerCity: (customerFromUrl as any).city || '',
        customerProvince: (customerFromUrl as any).province || '',
      }));
    }
  }, [serviceOrder, customerFromUrl, isEdit]);

  const mutation = useMutation({
    mutationFn: (data: any) => {
      if (isEdit) {
        return serviceOrdersService.update(id!, data);
      }
      return serviceOrdersService.create(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] });
      toast.success(isEdit ? 'Service order berhasil diupdate' : 'Service order berhasil dibuat');
      navigate('/service-orders');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Terjadi kesalahan');
    },
  });

  // Filtered device units based on input
  const filteredDeviceUnits = deviceUnitFilter
    ? COMMON_DEVICE_UNITS.filter((unit) =>
        unit.toLowerCase().includes(deviceUnitFilter.toLowerCase()),
      )
    : COMMON_DEVICE_UNITS;

  const hasExistingRestrictedLock = Boolean(
    isEdit &&
      (serviceOrder as any)?.deviceLockType &&
      (serviceOrder as any).deviceLockType !== 'none' &&
      ((serviceOrder as any)?.devicePassword === null ||
        (serviceOrder as any)?.devicePassword === undefined),
  );
  const statusReceivedDateLocked =
    isEdit &&
    !['pending', 'diagnosed'].includes(
      String((serviceOrder as any)?.status || '').toLowerCase(),
    );

  // Mandatory Rules: service tanggal_terima lock (mirrors Smart Repair intake)
  const { data: capsData } = useQuery({
    queryKey: ['service-capabilities'],
    queryFn: () => mandatoryRulesService.resolve('service'),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    networkMode: 'always',
  });
  const enforced = !!capsData && !capsData.legacy && capsData.configured;
  const caps: Record<string, boolean> = capsData?.caps ?? {};
  const receivedDateLocked =
    statusReceivedDateLocked || (enforced && !caps.tanggal_terima);

  const technicianOptions: any[] = Array.isArray(technicians) ? [...technicians] : [];
  const assignedTechnician = (serviceOrder as any)?.assignedTechnician;
  if (
    assignedTechnician?.id &&
    !technicianOptions.some((t: any) => t.id === assignedTechnician.id)
  ) {
    technicianOptions.unshift(assignedTechnician);
  }
  if (
    formData.assignedTechnicianId &&
    !technicianOptions.some((t: any) => t.id === formData.assignedTechnicianId)
  ) {
    technicianOptions.unshift({
      id: formData.assignedTechnicianId,
      fullName: assignedTechnician?.fullName || 'Teknisi saat ini',
    });
  }

  const openLockViewer = () => {
    setLockReveal(null);
    setShowLockValue(false);
    setOpenLockView(true);
  };

  const lockNodes: number[] =
    lockReveal && lockReveal.lockType === 'pattern' && lockReveal.value
      ? lockReveal.value
          .replace(/^pattern:/, '')
          .split('-')
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 8)
      : [];

  const handleRevealLock = async () => {
    if (!id) return;
    setLockLoading(true);
    try {
      const res = await serviceOrdersService.revealLock(id);
      setLockReveal(res);
      setShowLockValue(true);
      if (typeof res?.value === 'string') {
        setLockValue(res.value);
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Tidak dapat membuka kunci');
    } finally {
      setLockLoading(false);
    }
  };

  const handlePreFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServiceTypeId) {
      toast.error('Kategori (Service Type) wajib dipilih');
      return;
    }
    // Check if selected service type requires sub type
    const selectedType = (serviceTypes || []).find((st: any) => st.id === selectedServiceTypeId);
    const typeCode = selectedType?.code || '';
    const defaults = Object.values(SERVICE_TYPE_DEFAULTS).find((d) => d.code === typeCode);
    if (defaults?.hasSubType && !selectedSubType) {
      toast.error('Tipe (Quick/INAP) wajib dipilih');
      return;
    }
    // Populate main form
    setFormData((prev) => ({
      ...prev,
      serviceTypeId: selectedServiceTypeId,
      serviceSubType: selectedSubType as 'quick' | 'inap' | '',
    }));
    setShowPreForm(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // Basic client-side validation
    if (!formData.serviceTypeId) {
      toast.error('Service Type wajib dipilih');
      return;
    }

    if (!formData.promisedDate) {
      toast.error('Estimasi Selesai wajib diisi');
      return;
    }

    if (!isEdit && !formData.assignedTechnicianId) {
      toast.error('Teknisi wajib dipilih');
      return;
    }

    // Validate promised date based on priority
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const promisedDate = new Date(formData.promisedDate);
    promisedDate.setHours(0, 0, 0, 0);
    const daysDiff = Math.ceil((promisedDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    if (formData.priority === 'urgent' && daysDiff > 1) {
      toast.error('Prioritas urgent: Estimasi Selesai maksimal 1 hari dari hari ini');
      return;
    }

    if (formData.priority === 'normal' && daysDiff > 14) {
      toast.error('Prioritas normal: Estimasi Selesai maksimal 14 hari (2 pekan) dari hari ini');
      return;
    }

    if (daysDiff < 0) {
      toast.error('Estimasi Selesai tidak boleh lebih kecil dari hari ini');
      return;
    }

    if (lockTouched && lockType !== 'none' && !lockValue) {
      toast.error('Kunci layar belum diisi');
      return;
    }

    // Clean up empty strings for optional fields; never resend an unchanged
    // existing lock credential (restricted users only receive null).
    const { receivedDate, ...restFormData } = formData;
    const submitData: any = {
      ...restFormData,
      receivedDate: receivedDate ? new Date(receivedDate).toISOString() : undefined,
      deviceLockType: lockType,
      ...(lockTouched && lockType !== 'none' ? { devicePassword: lockValue } : {}),
      estimatedCost: formData.estimatedCost ?? undefined,
    };

    mutation.mutate(submitData);
  };

  if (loadingServiceOrder) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  // Pre-form step: Select Kategori and Tipe
  if (showPreForm && !isEdit) {
    return (
      <div className="w-full space-y-3">
        {/* Page Header */}
        <BreadcrumbHeader
          title="Tambah Service Order"
          subtitle="Pilih kategori dan tipe service"
        >

        </BreadcrumbHeader>

        {/* Pre-form Card */}
        <form onSubmit={handlePreFormSubmit} className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
          <div className="p-4 border-b border-gray-200 dark:border-gray-700 bg-gradient-to-r from-gray-50 dark:from-gray-900 to-white dark:to-gray-900">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <Wrench className="h-5 w-5" />
              </div>
              <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Pilih Kategori & Tipe Service</h2>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Kategori (Service Type) <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <FormSelect
                  required
                  value={selectedServiceTypeId}
                  onChange={(e) => {
                    setSelectedServiceTypeId(e.target.value);
                    setSelectedSubType('');
                  }}
                >
                  <option value="">Pilih Kategori Service</option>
                  {(serviceTypes || []).map((st: any) => (
                    <option key={st.id} value={st.id}>
                      {st.name} {st.code ? `(${st.code})` : ''}
                    </option>
                  ))}
                </FormSelect>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Tipe <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setSelectedSubType('quick')}
                  className={`p-4 border-2 rounded-xl text-center transition-all ${
                    selectedSubType === 'quick'
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300'
                      : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 text-gray-600 dark:text-gray-400'
                  }`}
                >
                  <div className="text-lg font-semibold">Quick</div>
                  <div className="text-sm mt-1">Service cepat (1-2 jam)</div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSubType('inap')}
                  className={`p-4 border-2 rounded-xl text-center transition-all ${
                    selectedSubType === 'inap'
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300'
                      : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 text-gray-600 dark:text-gray-400'
                  }`}
                >
                  <div className="text-lg font-semibold">INAP</div>
                  <div className="text-sm mt-1">Service menginap (&gt;1 hari)</div>
                </button>
              </div>
            </div>
          </div>
          </div>

          <div className="p-4 bg-gray-50 dark:bg-gray-950 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('/service-orders')}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-6 py-2 bg-primary text-primary-foreground rounded-lg font-medium shadow-sm hover:bg-primary/90 transition-colors flex items-center gap-2"
            >
              Lanjutkan
              <ArrowLeft className="w-4 h-4 rotate-180" />
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader
        title={isEdit ? 'Edit Service Order' : 'Tambah Service Order'}
        subtitle={isEdit ? 'Ubah informasi service order' : 'Lengkapi data service order'}
      >
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (!isEdit) {
              setShowPreForm(true);
              return;
            }
            navigate('/service-orders');
          }}

        >
          <ArrowLeft className="w-4 h-4" />
        </Button>

      </BreadcrumbHeader>

      {/* Form Card */}
      <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
        {/* Customer Information */}
        <div className="p-4 border-b border-gray-200 dark:border-gray-700 bg-gradient-to-r from-gray-50 dark:from-gray-900 to-white dark:to-gray-900">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <User className="h-5 w-5" />
              </div>
              <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Informasi Customer</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowCreateCustomerModal(true);
              }}
              className="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Customer Baru</span>
            </button>
          </div>

          {/* Customer Search */}
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Cari Customer dari Master Data
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-gray-400 dark:text-gray-500" />
              </div>
              <Input
                type="text"
                data-caps="off"
                value={customerSearchQuery}
                onChange={(e) => {
                  setCustomerSearchQuery(e.target.value);
                  setShowCustomerSearch(true);
                }}
                onFocus={() => setShowCustomerSearch(true)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Cari nama, telepon, atau kode customer..."
              />

              {/* Search Results Dropdown */}
              {showCustomerSearch && customerSearchQuery.length >= 2 && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg max-h-60 overflow-y-auto z-50">
                  {customerSearchResults.length === 0 ? (
                    <div className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                      {customerSearchQuery.trim().length >= 2 && (customerSearchQuery !== debouncedCustomerSearchQuery || customerSearchFetching)
                        ? 'Mencari pelanggan...'
                        : 'Tidak ada customer ditemukan.'}
                    </div>
                  ) : (
                    customerSearchResults.map((customer: any) => (
                      <button
                        key={customer.id}
                        type="button"
                        onClick={() => {
                          setFormData({
                            ...formData,
                            customerId: customer.id || '',
                            customerName: customer.name || '',
                            customerPhone: customer.phone || '',
                            customerEmail: customer.email || '',
                            customerSubdistrict: (customer as any).subdistrict || '',
                            customerCity: (customer as any).city || '',
                            customerProvince: (customer as any).province || '',
                          });
                          setCustomerSearchQuery('');
                          setShowCustomerSearch(false);
                        }}
                        className="w-full px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800 last:border-b-0"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-medium text-gray-900 dark:text-gray-100">{customer.name}</div>
                            <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                              {customer.phone} {customer.email ? `· ${customer.email}` : ''}
                            </div>
                            {customer.customerCode && (
                              <div className="text-xs text-gray-400 dark:text-gray-500 mt-1 font-mono">
                                {customer.customerCode}
                              </div>
                            )}
                          </div>
                          {customer.tier && (
                            <span className="px-2 py-1 text-xs bg-primary-100 dark:bg-primary-950 text-primary-700 dark:text-primary-300 rounded">
                              {typeof customer.tier === 'object' ? customer.tier.name : customer.tier}
                            </span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Customer {!isEdit && <span className="text-red-500 dark:text-red-400">*</span>}
              </label>
              <Input
                type="text"
                required={!isEdit}
                value={formData.customerName}
                onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                disabled={isEdit}
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent ${isEdit ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed' : 'border-gray-300 dark:border-gray-600'}`}
                placeholder="Nama customer"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Telepon {!isEdit && <span className="text-red-500 dark:text-red-400">*</span>}
              </label>
              <Input
                type="tel"
                data-caps="off"
                required={!isEdit}
                value={formData.customerPhone}
                onChange={(e) => setFormData({ ...formData, customerPhone: e.target.value })}
                disabled={isEdit}
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent ${isEdit ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed' : 'border-gray-300 dark:border-gray-600'}`}
                placeholder="081234567890"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Email
              </label>
              <Input
                type="email"
                data-caps="off"
                value={formData.customerEmail}
                onChange={(e) => setFormData({ ...formData, customerEmail: e.target.value })}
                disabled={isEdit}
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent ${isEdit ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed' : 'border-gray-300 dark:border-gray-600'}`}
                placeholder="email@example.com"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Kecamatan
              </label>
              <KecamatanSearch
                value={formData.customerSubdistrict}
                onChange={(v) =>
                  setFormData((prev) => ({
                    ...prev,
                    customerSubdistrict: v,
                    ...(v.trim().toUpperCase() === 'LAIN-LAIN' || !v ? { customerCity: '', customerProvince: '' } : {}),
                  }))
                }
                onPick={({ kecamatan, kabupaten, provinsi }) =>
                  setFormData((prev) => ({
                    ...prev,
                    customerSubdistrict: kecamatan,
                    customerCity: kabupaten,
                    customerProvince: provinsi,
                  }))
                }
                city={formData.customerCity}
                province={formData.customerProvince}
                scope="nasional"
                placeholder="Pilih kecamatan"
                className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-white ${isEdit ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed' : ''}`}
              />
            </div>
          </div>
        </div>

        {/* Device Information */}
        <div className="p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
              <Package className="h-5 w-5" />
            </div>
            <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Informasi Perangkat</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Jenis Perangkat <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <FormSelect
                required
                value={formData.deviceType}
                onChange={(e) => setFormData({ ...formData, deviceType: e.target.value as any })}
              >
                {(deviceTypes as any[]).map((d: any) => <option key={d.id} value={d.code}>{d.name}</option>)}
                {!(deviceTypes as any[]).some((d: any) => d.code === formData.deviceType) && formData.deviceType && (
                  <option value={formData.deviceType}>{formData.deviceType}</option>
                )}
              </FormSelect>
            </div>
            <div className="relative">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Tipe Unit
              </label>
              <Input
                type="text"
                value={deviceUnitFilter || formData.deviceUnit}
                onChange={(e) => {
                  setDeviceUnitFilter(e.target.value);
                  setFormData({ ...formData, deviceUnit: e.target.value });
                  setShowDeviceUnits(true);
                }}
                onFocus={() => setShowDeviceUnits(true)}
                onBlur={() => {
                  // Delay hiding to allow click on dropdown
                  setTimeout(() => setShowDeviceUnits(false), 200);
                }}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Cari atau ketik tipe unit..."
              />
              {showDeviceUnits && filteredDeviceUnits.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg max-h-48 overflow-y-auto z-50">
                  {filteredDeviceUnits.map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onMouseDown={() => {
                        setFormData({ ...formData, deviceUnit: unit });
                        setDeviceUnitFilter(unit);
                        setShowDeviceUnits(false);
                      }}
                      className="w-full px-4 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800 last:border-b-0"
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Warna Perangkat
              </label>
              <Input
                type="text"
                value={formData.deviceColor}
                onChange={(e) => setFormData({ ...formData, deviceColor: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Hitam, Putih, Silver, dll"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Serial Number
              </label>
              <Input
                type="text"
                data-caps="off"
                value={formData.deviceSerial}
                onChange={(e) => setFormData({ ...formData, deviceSerial: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Serial number"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                IMEI
              </label>
              <Input
                type="text"
                data-caps="off"
                value={formData.deviceImei}
                onChange={(e) => setFormData({ ...formData, deviceImei: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="IMEI (untuk handphone)"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Kunci Layar Perangkat
              </label>
              <div className="flex items-center gap-2">
                {lockType !== 'none' ? (
                  <span className="text-sm text-gray-700 dark:text-gray-300">
                    {hasExistingRestrictedLock && !lockTouched
                      ? `Sudah diatur (${LOCK_TYPE_LABELS[lockType]})`
                      : `Ada (${LOCK_TYPE_LABELS[lockType]})`}
                  </span>
                ) : (
                  <span className="text-sm text-gray-500 dark:text-gray-400">Tidak ada</span>
                )}
                <Button type="button" variant="outline" size="sm" onClick={() => setOpenLock(true)}>
                  {lockType !== 'none' ? 'Ubah' : 'Isi'}
                </Button>
                {hasExistingRestrictedLock && canRevealLock && (
                  <Button type="button" variant="ghost" size="sm" onClick={openLockViewer}>
                    Lihat
                  </Button>
                )}
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Vonis
              </label>
              <Textarea
                value={formData.deviceCondition}
                onChange={(e) => setFormData({ ...formData, deviceCondition: e.target.value })}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Deskripsikan kondisi fisik perangkat secara detail..."
              />
            </div>
          </div>

          {/* Customer Notes moved to Device Section */}
          <div className="mt-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Catatan Customer
            </label>
            <Textarea
              value={formData.customerNotes}
              onChange={(e) => setFormData({ ...formData, customerNotes: e.target.value })}
              rows={2}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Catatan tambahan dari customer"
            />
          </div>
        </div>

        {/* Service Information */}
        <div className="p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
              <Wrench className="h-5 w-5" />
            </div>
            <h2 className="text-[15px] font-medium text-gray-900 dark:text-gray-100">Informasi Service</h2>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Vonis <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Textarea
                required
                value={formData.complaint}
                onChange={(e) => setFormData({ ...formData, complaint: e.target.value })}
                rows={4}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Deskripsikan keluhan atau kerusakan..."
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Service Type <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <FormSelect
                  required
                  value={formData.serviceTypeId}
                  onChange={(e) => setFormData({ ...formData, serviceTypeId: e.target.value })}
                >
                  <option value="">Pilih Service Type</option>
                  {(serviceTypes || []).map((st: any) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Tipe Service
                </label>
                <FormSelect
                  value={formData.serviceSubType}
                  onChange={(e) => setFormData({ ...formData, serviceSubType: e.target.value as any })}
                >
                  <option value="">Pilih Tipe</option>
                  <option value="quick">Quick</option>
                  <option value="inap">INAP</option>
                </FormSelect>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Prioritas
                </label>
                <FormSelect
                  value={formData.priority}
                  onChange={(e) => {
                    const newPriority = e.target.value as 'normal' | 'urgent';
                    setFormData({ 
                      ...formData, 
                      priority: newPriority,
                      // Reset promisedDate when priority changes to ensure validation
                      promisedDate: '',
                    });
                  }}
                >
                  <option value="normal">Normal</option>
                  <option value="urgent">Urgent</option>
                </FormSelect>
                {formData.priority === 'urgent' && (
                  <p className="text-xs text-orange-600 dark:text-orange-400 mt-1">
                    ⚠️ Prioritas urgent: Service harus selesai dalam 1 hari
                  </p>
                )}
                {formData.priority === 'normal' && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    ℹ️ Prioritas normal: Maksimal 2 minggu (14 hari)
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Estimated Cost (Rp)
                </label>
                <CurrencyInput
                  value={formData.estimatedCost}
                  onValueChange={(value) =>
                    setFormData({ ...formData, estimatedCost: value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                  placeholder="0"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Tanggal Terima
                </label>
                <input
                  type="datetime-local"
                  value={formData.receivedDate}
                  onChange={(e) => setFormData({ ...formData, receivedDate: e.target.value })}
                  disabled={receivedDateLocked}
                  className={`w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent ${receivedDateLocked ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 cursor-not-allowed' : ''}`}
                />
                {receivedDateLocked && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {statusReceivedDateLocked
                      ? 'Terkunci — hanya bisa diubah saat status Pending/Diagnosa'
                      : 'Terkunci — tanggal terima diatur oleh aturan wajib'}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Estimasi Selesai <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={formData.promisedDate}
                  onChange={(e) => setFormData({ ...formData, promisedDate: e.target.value })}
                  min={(() => {
                    const today = new Date();
                    return today.toISOString().split('T')[0];
                  })()}
                  max={(() => {
                    const today = new Date();
                    if (formData.priority === 'urgent') {
                      // Urgent: maksimal 1 hari dari sekarang
                      const maxDate = new Date(today);
                      maxDate.setDate(maxDate.getDate() + 1);
                      return maxDate.toISOString().split('T')[0];
                    } else {
                      // Normal: maksimal 14 hari (2 pekan) dari sekarang
                      const maxDate = new Date(today);
                      maxDate.setDate(maxDate.getDate() + 14);
                      return maxDate.toISOString().split('T')[0];
                    }
                  })()}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
                {formData.priority === 'urgent' && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Pilih tanggal maksimal 1 hari dari hari ini
                  </p>
                )}
                {formData.priority === 'normal' && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Pilih tanggal maksimal 14 hari (2 pekan) dari hari ini
                  </p>
                )}
              </div>
            </div>

            {/* Assigned Technician dropdown */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Assign Teknisi {!isEdit && <span className="text-red-500 dark:text-red-400">*</span>}
                </label>
                <FormSelect
                  value={formData.assignedTechnicianId}
                  onChange={(e) => setFormData({ ...formData, assignedTechnicianId: e.target.value })}
                >
                  <option value="">Pilih Teknisi</option>
                  {technicianOptions.map((tech: any) => (
                    <option key={tech.id} value={tech.id}>
                      {tech.fullName || tech.name || tech.email}
                    </option>
                  ))}
                </FormSelect>
              </div>
          </div>
        </div>

        {/* Actions */}
        <div className="p-4 bg-gray-50 dark:bg-gray-950 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              if (!isEdit) {
                setShowPreForm(true);
                return;
              }
              navigate('/service-orders');
            }}
            className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            {!isEdit ? 'Kembali' : 'Batal'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="px-6 py-2 bg-primary text-primary-foreground rounded-lg font-medium shadow-sm hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Simpan
              </>
            )}
          </button>
        </div>
      </form>

      {/* Create Customer Modal */}
      {showCreateCustomerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => setShowCreateCustomerModal(false)}
        >
          <div
            className="bg-white dark:bg-gray-900 rounded-lg p-6 w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold mb-4">Buat Customer Baru</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const newCustomer = await customersService.create({
                    name: formData.customerName,
                    phone: formData.customerPhone,
                    email: formData.customerEmail || undefined,
                    subdistrict: formData.customerSubdistrict || undefined,
                    city: formData.customerCity || undefined,
                    province: formData.customerProvince || undefined,
                  });
                  // Set customerId after creating new customer
                  setFormData({
                    ...formData,
                    customerId: newCustomer.id || '',
                  });
                  setShowCreateCustomerModal(false);
                  toast.success('Customer berhasil dibuat');
                } catch (error: any) {
                  toast.error(error.response?.data?.message || 'Gagal membuat customer');
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-sm font-medium mb-2">
                  Nama <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <Input
                  type="text"
                  value={formData.customerName}
                  onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                  required
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">
                  Telepon <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <Input
                  type="tel"
                  data-caps="off"
                  value={formData.customerPhone}
                  onChange={(e) => setFormData({ ...formData, customerPhone: e.target.value })}
                  required
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Email</label>
                <Input
                  type="email"
                  data-caps="off"
                  value={formData.customerEmail}
                  onChange={(e) => setFormData({ ...formData, customerEmail: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Kecamatan</label>
                <KecamatanSearch
                  value={formData.customerSubdistrict}
                  onChange={(v) =>
                    setFormData((prev) => ({
                      ...prev,
                      customerSubdistrict: v,
                      ...(v.trim().toUpperCase() === 'LAIN-LAIN' || !v ? { customerCity: '', customerProvince: '' } : {}),
                    }))
                  }
                  onPick={({ kecamatan, kabupaten, provinsi }) =>
                    setFormData((prev) => ({
                      ...prev,
                      customerSubdistrict: kecamatan,
                      customerCity: kabupaten,
                      customerProvince: provinsi,
                    }))
                  }
                  city={formData.customerCity}
                  province={formData.customerProvince}
                  scope="nasional"
                  placeholder="Pilih kecamatan"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateCustomerModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700"
                >
                  Buat Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <LockModal
        open={openLock}
        onOpenChange={setOpenLock}
        initialType={lockType}
        initialValue={lockValue}
        onSave={(t, v) => {
          setLockType(t);
          setLockValue(v);
          setLockTouched(true);
          setOpenLock(false);
        }}
      />

      <Dialog open={openLockView} onOpenChange={setOpenLockView}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Kunci Layar Perangkat</DialogTitle>
          </DialogHeader>
          {!lockReveal ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Kunci tersimpan terenkripsi. Klik Lihat untuk membuka — tercatat di histori.
              </p>
              <Button
                type="button"
                onClick={handleRevealLock}
                disabled={lockLoading}
                className="w-full"
              >
                {lockLoading ? 'Membuka...' : 'Lihat'}
              </Button>
            </div>
          ) : lockReveal.lockType === 'pattern' ? (
            <div className="space-y-2">
              <PatternPad value={lockNodes} readOnly />
              <p className="text-xs text-muted-foreground">
                Ikuti urutan angka untuk membuka HP customer · tercatat di histori
              </p>
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold text-muted-foreground">
                {(LOCK_TYPE_LABELS as any)[lockReveal.lockType] || lockReveal.lockType}
              </p>
              <p className="font-mono text-lg tracking-widest break-all">
                {showLockValue ? lockReveal.value : '••••••'}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowLockValue((v) => !v)}
              >
                {showLockValue ? 'Sembunyikan' : 'Lihat'}
              </Button>
              <p className="text-xs text-muted-foreground">Tercatat di histori</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
