import { useState, useEffect } from 'react';
import { BreadcrumbHeader, FilterToolbar, RowsPerPageSelect, StatCard, StatusDot, DataTable, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Users, User, Building2, Briefcase, Calendar, CheckCircle, XCircle, AlertCircle, Eye, Edit, Save, Plus } from 'lucide-react';
import { formatDate, formatDateForInput } from '@/utils/format';
import { useBranchStore } from '@/stores/branchStore';
import { api } from '@/services/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import IntakeDialog from '@/components/hr/IntakeDialog';
import { toast } from 'sonner';
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { toNullableNumber } from '@/utils/numberInput';

const emptyForm = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  branchId: '',
  departmentId: '',
  divisionId: '',
  positionId: '',
  basicSalary: null as number | null,
  hireDate: '',
  employmentType: '' as 'PKWT' | 'PKWTT' | '',
  endDate: '',
  isActive: true,
};

// IGDERP-352: FE speaks PKWT/PKWTT, canonical API/DB values are
// contract/full-time. Map both ways so old rows still display.
const toApiEmploymentType = (v: string): string | undefined => {
  if (!v) return undefined;
  if (v === 'PKWT') return 'contract';
  if (v === 'PKWTT') return 'full-time';
  return v;
};
const fromApiEmploymentType = (v: unknown): 'PKWT' | 'PKWTT' | '' => {
  if (v === 'contract' || v === 'PKWT') return 'PKWT';
  if (v === 'full-time' || v === 'PKWTT') return 'PKWTT';
  return '';
};

export default function EmployeeList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const { availableBranches } = useBranchStore();

  // Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...emptyForm });

  useEffect(() => {
    setPage(1);
  }, [searchTerm, statusFilter, selectedBranchId, limit]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['employees', page, limit, searchTerm, statusFilter, selectedBranchId],
    queryFn: async () => {
      const response = await api.get('/users', {
        params: {
          page,
          limit,
          search: searchTerm || undefined,
          includeEmployee: true,
        },
      });
      return response.data;
    },
  });

  // Fetch departments for dropdown
  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: async () => {
      const response = await api.get('/departments?page=1&limit=100');
      return response.data.data || response.data || [];
    },
  });

  // Divisions + positions for pickers (IGDERP-277)
  const { data: divisions } = useQuery({
    queryKey: ['divisions-options'],
    queryFn: async () => {
      const response = await api.get('/divisions');
      return response.data?.data || [];
    },
  });
  const { data: positions } = useQuery({
    queryKey: ['positions-options'],
    queryFn: async () => {
      const response = await api.get('/positions', { params: { limit: 200 } });
      return response.data?.data || [];
    },
  });
  const selectedPosition = (positions || []).find((p: any) => p.id === form.positionId);
  const minSalary = selectedPosition?.minSalary != null ? Number(selectedPosition.minSalary) : null;
  const salaryNum = form.basicSalary;
  const belowMin = minSalary !== null && salaryNum !== null && !Number.isNaN(salaryNum) && salaryNum < minSalary;

  const users = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  // Filter employees only (users that have employee data)
  const employees = users.filter((user: any) => user.employee);

  // Additional filtering by branch and status
  const filteredEmployees = employees.filter((user: any) => {
    if (selectedBranchId && user.employee?.branchId !== selectedBranchId) {
      return false;
    }
    if (statusFilter === 'active' && !user.employee?.isActive) {
      return false;
    }
    if (statusFilter === 'inactive' && user.employee?.isActive) {
      return false;
    }
    if (statusFilter === 'nonip' && user.employee?.nip) {
      return false;
    }
    return true;
  });

  const activeCount = employees.filter((u: any) => u.employee?.isActive).length;
  const inactiveCount = employees.filter((u: any) => !u.employee?.isActive).length;
  const noNipCount = employees.filter((u: any) => !u.employee?.nip).length;

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, statusFilter, selectedBranchId]);

  // Update mutation (for editing from modal)
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const { password, ...updateData } = data;
      const response = await api.put(`/users/${id}`, updateData);
      return response.data.data || response.data;
    },
    onSuccess: () => {
      toast.success('Data karyawan berhasil diperbarui');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      closeAddModal();
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal memperbarui data karyawan');
    },
  });

  const closeAddModal = () => {
    setShowAddModal(false);
    setEditId(null);
    setForm({ ...emptyForm });
  };

  const openEditModal = async (user: any) => {
    setEditId(user.id);
    setForm({
      fullName: user.fullName || '',
      email: user.email || '',
      phone: user.phone || '',
      password: '',
      branchId: user.employee?.branchId || '',
      departmentId: user.employee?.departmentId || '',
      divisionId: user.employee?.divisionId || '',
      positionId: user.employee?.positionId || '',
      basicSalary: toNullableNumber(user.employee?.basicSalary),
      hireDate: user.employee?.hireDate ? formatDateForInput(user.employee.hireDate) : '',
      employmentType: fromApiEmploymentType(user.employee?.employmentType),
      endDate: user.employee?.endDate ? formatDateForInput(user.employee.endDate) : '',
      isActive: user.employee?.isActive !== undefined ? user.employee.isActive : true,
    });
    setShowAddModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = (v: any) => (v === '' ? undefined : v);
    const payload = {
      ...form,
      branchId: norm(form.branchId),
      departmentId: norm(form.departmentId),
      divisionId: norm(form.divisionId),
      positionId: norm(form.positionId),
      basicSalary: form.basicSalary ?? undefined,
      hireDate: norm(form.hireDate),
      endDate: norm(form.endDate),
      employmentType: toApiEmploymentType(form.employmentType),
    };
    if (editId) {
      updateMutation.mutate({ id: editId, data: payload });
    }
  };

  const isPending = updateMutation.isPending;

  const getPageNumbers = (current: number, totalPages: number): (number | '...')[] => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = new Set<number>([1, current - 1, current, current + 1, totalPages]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    const result: (number | '...')[] = [];
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) result.push('...');
      result.push(p);
      prev = p;
    }
    return result;
  };

  const columns: Column<any>[] = [
    {
      key: 'name',
      header: 'Karyawan',
      stickyLeft: true,
      cell: (user: any) => (
        <Link to={`/hr/employees/${user.id}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity cursor-pointer">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <User className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{user.fullName || user.email}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{user.email}</div>
            {user.phone && <div className="text-xs text-gray-500 dark:text-gray-400">{user.phone}</div>}
          </div>
        </Link>
      ),
    },
    {
      key: 'nip',
      header: 'NIP',
      cell: (user: any) => (
        /* NIP optional — empty shows a follow-up badge until HR fills it. */
        user.employee?.nip ? (
          <span className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100">{user.employee.nip}</span>
        ) : (
          <span className="rounded bg-amber-100 dark:bg-amber-900 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
            belum diisi
          </span>
        )
      ),
    },
    {
      key: 'position',
      header: 'Posisi',
      cell: (user: any) => (
        <>
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-gray-400 dark:text-gray-500" />
            <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{user.employee?.position || user.employee?.positionDetail?.name || '-'}</div>
            {/* IGDERP-380: current grade = active contract grade */}
            {(user.employee as any)?.grade && (
              <span className="font-mono text-xs text-muted-foreground">
                G{(user.employee as any).grade.rank}
              </span>
            )}
          </div>
          {user.employee?.department && (
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{user.employee.department.name}</div>
          )}
        </>
      ),
    },
    {
      key: 'branch',
      header: 'Cabang',
      cell: (user: any) => (
        user.employee?.branch ? (
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-gray-400 dark:text-gray-500" />
            <div>
              <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{user.employee.branch.name}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">{user.employee.branch.code}</div>
            </div>
          </div>
        ) : <span className="text-sm text-gray-400 dark:text-gray-500">-</span>
      ),
    },
    {
      key: 'hireDate',
      header: 'Tanggal masuk',
      cell: (user: any) => (
        user.employee?.hireDate ? (
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-gray-400 dark:text-gray-500" />
            <div className="text-[15px] font-medium text-gray-900 dark:text-gray-100">{formatDate(user.employee.hireDate)}</div>
          </div>
        ) : <span className="text-sm text-gray-400 dark:text-gray-500">-</span>
      ),
    },
    {
      key: 'employmentType',
      header: 'Tipe',
      cell: (user: any) => (
        user.employee?.employmentType ? (
          <StatusDot tone={fromApiEmploymentType(user.employee.employmentType) === 'PKWT' ? 'warn' : 'ok'}>
            {fromApiEmploymentType(user.employee.employmentType) || user.employee.employmentType}
          </StatusDot>
        ) : <span className="text-sm text-gray-400 dark:text-gray-500">-</span>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      cell: (user: any) => (
        user.employee?.isActive ? (
          <StatusDot tone="ok">Aktif</StatusDot>
        ) : (
          <StatusDot tone="off">Tidak Aktif</StatusDot>
        )
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <BreadcrumbHeader title="Data Karyawan" subtitle="Kelola data karyawan dan informasi HR">
        <button
            onClick={() => setIntakeOpen(true)}
            className="px-6 py-3 bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl font-semibold transition-all flex items-center gap-2"
          >
            <Plus className="w-5 h-5" />
            Karyawan Baru
          </button>
      </BreadcrumbHeader>

      {/* Toolbar: search inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama, email, NIP"
        branchFilter={{ value: selectedBranchId, onChange: setSelectedBranchId, allowAll: true }}
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'active', label: 'Aktif' },
              { value: 'inactive', label: 'Tidak Aktif' },
              { value: 'nonip', label: 'NIP Belum Diisi' },
            ],
          },
        ]}
        values={{
          status: statusFilter === 'all' ? '' : statusFilter,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setStatusFilter(v || 'all');
            setPage(1);
          }
        }}
        onReset={() => {
          setStatusFilter('all');
          setSelectedBranchId('');
          setPage(1);
        }}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard icon={<Users className="h-5 w-5" />} label="Total Karyawan" value={employees.length} />
        <StatCard icon={<CheckCircle className="h-5 w-5" />} label="Aktif" value={activeCount} />
        <StatCard icon={<XCircle className="h-5 w-5" />} label="Tidak Aktif" value={inactiveCount} />
        <StatCard icon={<AlertCircle className="h-5 w-5" />} label="NIP Belum Diisi" value={noNipCount} />
      </div>

      {/* Table */}
      {error ? (
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-12 text-center">
          <AlertCircle className="w-12 h-12 text-red-500 dark:text-red-400 mx-auto mb-4" />
          <p className="text-red-600 dark:text-red-400">Gagal memuat data karyawan</p>
        </div>
      ) : (
        <>
          {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
          <div className="hidden lg:block">
            <DataTable
              actionsPosition="left"
              scrollHeightClass="max-h-[68vh]"
              columns={columns}
              data={filteredEmployees}
              keyExtractor={(user: any) => user.id}
              isLoading={isLoading}
              emptyMessage="Tidak ada data karyawan"
              emptyIcon={<Users className="w-16 h-16" />}
              actions={(user: any) => (
                <div className="flex items-center justify-end gap-2">
                  <Link to={`/hr/employees/${user.id}`} title="Detail" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                    <Eye className="h-4 w-4" />
                  </Link>
                  <button type="button" onClick={() => openEditModal(user)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                    <Edit className="h-4 w-4" />
                  </button>
                </div>
              )}
            />
          </div>

          {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
          <MobileRecordCards
            data={filteredEmployees}
            keyExtractor={(user: any) => user.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada data karyawan"
            emptyIcon={<Users className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
            renderCard={(user: any) => (
              <MobileRecordCard
                icon={<User className="h-5 w-5" />}
                title={user.fullName || user.email}
                subtitle={user.email}
                status={
                  user.employee?.isActive ? (
                    <StatusDot tone="ok">Aktif</StatusDot>
                  ) : (
                    <StatusDot tone="off">Tidak Aktif</StatusDot>
                  )
                }
                meta={[
                  { label: 'NIP', value: user.employee?.nip || 'belum diisi' },
                  { label: 'Posisi', value: user.employee?.position || user.employee?.positionDetail?.name || '-' },
                  {
                    label: 'Cabang',
                    value: user.employee?.branch
                      ? `${user.employee.branch.name}${user.employee.branch.code ? ` (${user.employee.branch.code})` : ''}`
                      : '-',
                  },
                  {
                    label: 'Tipe',
                    value: user.employee?.employmentType
                      ? fromApiEmploymentType(user.employee.employmentType) || user.employee.employmentType
                      : '-',
                  },
                ]}
                footer={user.employee?.hireDate ? `Masuk ${formatDate(user.employee.hireDate)}` : undefined}
                actions={
                  <div className="flex items-center justify-end gap-2">
                    <Link to={`/hr/employees/${user.id}`} title="Detail" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                      <Eye className="h-4 w-4" />
                    </Link>
                    <button type="button" onClick={() => openEditModal(user)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                      <Edit className="h-4 w-4" />
                    </button>
                  </div>
                }
              />
            )}
          />

          {!isLoading && filteredEmployees.length > 0 && (
            <div className="bg-white dark:bg-gray-900 px-4 sm:px-6 py-4 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <RowsPerPageSelect
                value={limit}
                options={[10, 20, 50, 100]}
                onChange={(v) => {
                  setLimit(v as 10 | 20 | 50 | 100);
                  setPage(1);
                }}
              />
              <div className="text-center text-sm tabular-nums text-gray-700 dark:text-gray-300 sm:text-left">
                Menampilkan {(page - 1) * limit + 1} - {Math.min(page * limit, pagination.total)} dari{' '}
                <span className="font-medium tabular-nums">{pagination.total}</span> karyawan
                <span className="ml-2 text-gray-500 dark:text-gray-400">
                  (Halaman {pagination.page} dari {pagination.totalPages})
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 sm:justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                >
                  Sebelumnya
                </Button>
                <span className="hidden items-center gap-1 sm:flex">
                  {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                    n === '...' ? (
                      <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                        …
                      </span>
                    ) : (
                      <Button
                        key={n}
                        variant={n === pagination.page ? 'default' : 'outline'}
                        size="sm"
                        className={n === pagination.page ? 'bg-primary text-white' : ''}
                        onClick={() => setPage(n)}
                      >
                        {n}
                      </Button>
                    ),
                  )}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  disabled={page === pagination.totalPages}
                >
                  Selanjutnya
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Add/Edit Employee Modal */}
      <Dialog open={showAddModal} onOpenChange={(o) => { if (!o) closeAddModal(); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Edit Karyawan</DialogTitle>
          </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
          {/* Personal Information */}
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-3">Informasi Pribadi</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Nama Lengkap *</label>
                <Input type="text" required value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email *</label>
                <input type="email" required value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  data-caps="off"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              {!editId && (
                <div>
                  <label className="block text-sm font-medium mb-1">Password *</label>
                  <input type="password" required={!editId} value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    data-caps="off"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-1">Telepon</label>
                <input type="tel" value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  data-caps="off"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              {editId && (
                <div>
                  <label className="block text-sm font-medium mb-1">Status</label>
                  <FormSelect value={form.isActive ? 'true' : 'false'}
                    onChange={(e) => setForm({ ...form, isActive: e.target.value === 'true' })}>
                    <option value="true">Aktif</option>
                    <option value="false">Tidak Aktif</option>
                  </FormSelect>
                </div>
              )}
            </div>
          </div>

          {/* Employee Information */}
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
              <Briefcase className="w-4 h-4" /> Informasi Karyawan
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Jabatan (picker, IGDERP-277) */}
              <div>
                <label className="block text-sm font-medium mb-1">Jabatan</label>
                <FormSelect value={form.positionId}
                  onChange={(e) => setForm({ ...form, positionId: e.target.value })}>
                  <option value="">Pilih Jabatan (Opsional)</option>
                  {(positions || []).map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.name}{p.grade ? ` — G${p.grade.rank}` : ''} (L{p.rank})
                    </option>
                  ))}
                </FormSelect>
              </div>
              {/* Divisi */}
              <div>
                <label className="block text-sm font-medium mb-1">Divisi</label>
                <FormSelect value={form.divisionId}
                  onChange={(e) => setForm({ ...form, divisionId: e.target.value })}>
                  <option value="">Pilih Divisi (Opsional)</option>
                  {(divisions || []).map((d: any) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </FormSelect>
              </div>
              {/* Gaji Pokok + below-min warn */}
              <div>
                <label className="block text-sm font-medium mb-1">Gaji Pokok (Rp)</label>
                <CurrencyInput value={form.basicSalary}
                  onValueChange={(v) => setForm({ ...form, basicSalary: v })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm"
                  placeholder="0" />
                {belowMin && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                    Di bawah min. jabatan ({selectedPosition.name}: Rp {Number(minSalary).toLocaleString('id-ID')}) — bisa disimpan, tapi cek lagi.
                  </p>
                )}
              </div>
              {/* Tipe Karyawan */}
              <div>
                <label className="block text-sm font-medium mb-1">Tipe Karyawan</label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="employmentType" value="PKWT" checked={form.employmentType === 'PKWT'}
                      onChange={(e) => setForm({ ...form, employmentType: e.target.value as 'PKWT' | 'PKWTT' })}
                      className="w-4 h-4 text-primary-600 dark:text-primary-400 border-gray-300 dark:border-gray-600 focus:ring-primary-500" />
                    <span className="text-sm">PKWT (Kontrak)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="employmentType" value="PKWTT" checked={form.employmentType === 'PKWTT'}
                      onChange={(e) => setForm({ ...form, employmentType: e.target.value as 'PKWT' | 'PKWTT' })}
                      className="w-4 h-4 text-primary-600 dark:text-primary-400 border-gray-300 dark:border-gray-600 focus:ring-primary-500" />
                    <span className="text-sm">PKWTT (Tetap)</span>
                  </label>
                </div>
              </div>
              {/* Departemen */}
              <div>
                <label className="block text-sm font-medium mb-1">Departemen</label>
                <FormSelect value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
                  <option value="">Pilih Departemen</option>
                  {Array.isArray(departments) && departments.map((dept: any) => (
                    <option key={dept.id} value={dept.id}>{dept.name}</option>
                  ))}
                </FormSelect>
              </div>
              {/* Cabang */}
              <div>
                <label className="block text-sm font-medium mb-1">Cabang</label>
                <FormSelect value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                  <option value="">Pilih Cabang (Opsional)</option>
                  {availableBranches?.map((branch: any) => (
                    <option key={branch.id} value={branch.id}>{branch.name}</option>
                  ))}
                </FormSelect>
              </div>
              {/* Tanggal Masuk */}
              <div>
                <label className="block text-sm font-medium mb-1">Tanggal Masuk</label>
                <input type="date" value={form.hireDate}
                  onChange={(e) => setForm({ ...form, hireDate: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
              </div>
              {/* Tanggal Berakhir Kontrak — same row as Tanggal Masuk when PKWT */}
              {form.employmentType === 'PKWT' && (
                <div>
                  <label className="block text-sm font-medium mb-1">Tanggal Berakhir Kontrak</label>
                  <input type="date" value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm" />
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-2 pt-3 border-t border-gray-200 dark:border-gray-700">
            <button type="button" onClick={closeAddModal}
              className="flex-1 px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 text-sm">Batal</button>
            <button type="submit" disabled={isPending}
              className="flex-1 px-4 py-2.5 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
              {isPending ? (
                <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div> Menyimpan...</>
              ) : (
                <><Save className="w-4 h-4" /> {editId ? 'Simpan Perubahan' : 'Tambah Karyawan'}</>
              )}
            </button>
          </div>
        </form>
        </DialogContent>
      </Dialog>

      <IntakeDialog
        open={intakeOpen}
        mode="karyawan"
        onClose={() => setIntakeOpen(false)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['employees'] })}
      />
    </div>
  );
}
