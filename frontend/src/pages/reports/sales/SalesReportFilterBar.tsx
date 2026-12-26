import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FilterToolbar, type FilterField } from '@/components/shared';
import type { SalesReportFilters } from '@/services/sales-reports.service';
import { warehousesService } from '@/services/warehouses.service';
import { suppliersService } from '@/services/suppliers.service';
import { customerTypesService } from '@/services/customer-types.service';
import { customerTiersService } from '@/services/customer-tiers.service';
import { customersService } from '@/services/customers.service';
import { paymentTermsService } from '@/services/payment-terms.service';
import { paymentMethodsService } from '@/services/payment-methods.service';
import { financeService } from '@/services/finance.service';
import { usersService } from '@/services/users.service';

interface SalesReportFilterBarProps {
  filters: SalesReportFilters;
  searchPlaceholder?: string;
  showDetailToggle?: boolean;
  onChange: (next: Partial<SalesReportFilters>) => void;
  onReset: () => void;
  children?: ReactNode;
}

type Option = { value: string; label: string };

export function SalesReportFilterBar({
  filters,
  searchPlaceholder = 'Cari No. Faktur / Pelanggan...',
  showDetailToggle = false,
  onChange,
  onReset,
  children,
}: SalesReportFilterBarProps) {
  const [optionLabels, setOptionLabels] = useState<Record<string, string>>({});

  const rememberLabels = useCallback((options: Option[]) => {
    if (options.length === 0) return;
    setOptionLabels((prev) => {
      let changed = false;
      const next = { ...prev };
      options.forEach((opt) => {
        if (opt.value && opt.label && next[opt.value] !== opt.label) {
          next[opt.value] = opt.label;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, []);

  const { data: warehousesRes } = useQuery({
    queryKey: ['sales-report-filter-warehouses'],
    queryFn: () => warehousesService.getAll({ page: 1, limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const { data: customerTypesRes } = useQuery({
    queryKey: ['sales-report-filter-customer-types'],
    queryFn: () => customerTypesService.getAll({ page: 1, limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const { data: customerTiersRes } = useQuery({
    queryKey: ['sales-report-filter-customer-tiers'],
    queryFn: () => customerTiersService.getAll({ page: 1, limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const { data: paymentTermsRes } = useQuery({
    queryKey: ['sales-report-filter-payment-terms'],
    queryFn: () => paymentTermsService.getAll({ page: 1, limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const { data: paymentMethodsRes } = useQuery({
    queryKey: ['sales-report-filter-payment-methods'],
    queryFn: () => paymentMethodsService.getAll({ page: 1, limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ['sales-report-filter-coa'],
    queryFn: () => financeService.getChartOfAccounts(),
    staleTime: 5 * 60 * 1000,
  });

  const warehouseOptions = useMemo<Option[]>(
    () =>
      (warehousesRes?.data ?? [])
        .filter((warehouse) => warehouse.isActive !== false)
        .map((warehouse) => ({
          value: warehouse.id,
          label: warehouse.code ? `${warehouse.name} (${warehouse.code})` : warehouse.name,
        })),
    [warehousesRes],
  );
  const customerTypeOptions = useMemo<Option[]>(
    () =>
      (customerTypesRes?.data ?? [])
        .filter((item) => item.isActive !== false)
        .map((item) => ({ value: item.id, label: item.name })),
    [customerTypesRes],
  );
  const customerTierOptions = useMemo<Option[]>(
    () =>
      (customerTiersRes?.data ?? [])
        .filter((item) => item.isActive !== false)
        .map((item) => ({ value: item.id, label: item.name })),
    [customerTiersRes],
  );
  const paymentTermOptions = useMemo<Option[]>(
    () =>
      (paymentTermsRes?.data ?? [])
        .filter((item) => item.isActive !== false)
        .map((item) => ({ value: item.id, label: item.name })),
    [paymentTermsRes],
  );
  const paymentMethodOptions = useMemo<Option[]>(
    () =>
      (paymentMethodsRes?.data ?? [])
        .filter((item) => item.isActive !== false)
        .map((item) => ({ value: item.code, label: item.name })),
    [paymentMethodsRes],
  );

  const fields = useMemo<FilterField[]>(() => {
    const fetchSuppliers = async (q: string) => {
      const res = await suppliersService.getAll({
        search: q || undefined,
        page: 1,
        limit: 20,
      });
      const options = (res.data ?? [])
        .filter((supplier) => supplier.isActive !== false)
        .map((supplier) => ({
          value: supplier.id,
          label: supplier.supplierCode
            ? `${supplier.name} (${supplier.supplierCode})`
            : supplier.name,
        }));
      rememberLabels(options);
      return options;
    };

    const fetchCustomers = async (q: string) => {
      const res = await customersService.getAll({
        search: q || undefined,
        page: 1,
        limit: 20,
      });
      const options = (res.data ?? []).map((customer) => ({
        value: customer.id,
        label: customer.customerCode ? `${customer.name} (${customer.customerCode})` : customer.name,
      }));
      rememberLabels(options);
      return options;
    };

    const fetchAccounts = async (q: string) => {
      const needle = (q || '').toLowerCase();
      const options = accounts
        .filter((account) => account.isActive !== false && !account.isHeader)
        .filter((account) => {
          if (!needle) return true;
          return (
            account.code.toLowerCase().includes(needle) ||
            account.name.toLowerCase().includes(needle)
          );
        })
        .slice(0, 20)
        .map((account) => ({
          value: account.id,
          label: `${account.code} - ${account.name}`,
        }));
      rememberLabels(options);
      return options;
    };

    const fetchUsers = async (q: string) => {
      const res = await usersService.getAll({
        search: q || undefined,
        page: 1,
        limit: 20,
      });
      const options = (res.data ?? [])
        .filter((user) => user.isActive !== false)
        .map((user) => ({
          value: user.id,
          label: user.fullName || user.email,
        }));
      rememberLabels(options);
      return options;
    };

    const list: FilterField[] = [
      { key: 'date', label: 'Periode', type: 'date-range' },
      { key: 'warehouseId', label: 'Gudang', type: 'select', options: warehouseOptions },
    ];

    if (showDetailToggle) {
      list.push({
        key: 'detailProduk',
        label: 'Detail Produk',
        type: 'toggle',
        hint: 'Tampilkan rincian produk per faktur',
      });
    }

    list.push(
      {
        key: 'supplierId',
        label: 'Supplier',
        type: 'search-select',
        fetchOptions: fetchSuppliers,
        placeholder: 'Ketik nama / kode supplier...',
      },
      { key: 'batchNumber', label: 'No Batch', type: 'input', placeholder: 'cth. BATCH-001' },
      {
        key: 'arStatus',
        label: 'Status Piutang',
        type: 'select',
        options: [
          { value: 'paid', label: 'Lunas' },
          { value: 'unpaid', label: 'Belum Lunas' },
        ],
      },
      {
        key: 'transactionType',
        label: 'Tipe Transaksi',
        type: 'select',
        options: [
          { value: 'pos', label: 'POS' },
          { value: 'order', label: 'Order' },
          { value: 'pre-order', label: 'Pre-Order' },
          { value: 'service', label: 'Service' },
        ],
      },
      {
        key: 'customerTypeId',
        label: 'Tipe Customer',
        type: 'select',
        options: customerTypeOptions,
      },
      {
        key: 'customerTierId',
        label: 'Tier Customer',
        type: 'select',
        options: customerTierOptions,
      },
      {
        key: 'customerId',
        label: 'Customer',
        type: 'search-select',
        fetchOptions: fetchCustomers,
        placeholder: 'Ketik nama / kode customer...',
      },
      { key: 'invoiceNumber', label: 'No Faktur', type: 'input', placeholder: 'cth. TRX-...' },
      {
        key: 'paymentTermId',
        label: 'Termin Pembayaran',
        type: 'select',
        options: paymentTermOptions,
      },
      {
        key: 'paymentMethod',
        label: 'Metode Pembayaran',
        type: 'select',
        options: paymentMethodOptions,
      },
      {
        key: 'cashAccountId',
        label: 'Akun Kas',
        type: 'search-select',
        fetchOptions: fetchAccounts,
        placeholder: 'Ketik kode / nama akun...',
      },
      {
        key: 'cashierId',
        label: 'Kasir',
        type: 'search-select',
        fetchOptions: fetchUsers,
        placeholder: 'Ketik nama kasir...',
      },
      {
        key: 'salesPersonId',
        label: 'Sales',
        type: 'search-select',
        fetchOptions: fetchUsers,
        placeholder: 'Ketik nama sales...',
      },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        options: [
          { value: 'completed', label: 'Sukses' },
          { value: 'cancelled', label: 'Dibatalkan' },
          { value: 'void', label: 'Void' },
          { value: 'pending', label: 'Pending' },
          { value: 'held', label: 'Held' },
        ],
      },
      { key: 'notes', label: 'Keterangan', type: 'input', placeholder: 'Cari di catatan...' },
      { key: 'country', label: 'Negara', type: 'input', placeholder: 'cth. Indonesia' },
      { key: 'province', label: 'Provinsi', type: 'input', placeholder: 'cth. Jawa Timur' },
      { key: 'city', label: 'Kota', type: 'input', placeholder: 'cth. Jember' },
      { key: 'subdistrict', label: 'Kecamatan', type: 'input', placeholder: 'cth. Kalisat' },
    );

    return list;
  }, [
    accounts,
    customerTierOptions,
    customerTypeOptions,
    paymentMethodOptions,
    paymentTermOptions,
    rememberLabels,
    showDetailToggle,
    warehouseOptions,
  ]);

  const values: Record<string, string> = {
    dateFrom: filters.dateFrom ?? '',
    dateTo: filters.dateTo ?? '',
    warehouseId: filters.warehouseId ?? '',
    detailProduk: filters.detailProduk ?? '',
    supplierId: filters.supplierId ?? '',
    batchNumber: filters.batchNumber ?? '',
    arStatus: filters.arStatus ?? '',
    transactionType: filters.transactionType ?? '',
    customerTypeId: filters.customerTypeId ?? '',
    customerTierId: filters.customerTierId ?? '',
    customerId: filters.customerId ?? '',
    invoiceNumber: filters.invoiceNumber ?? '',
    paymentTermId: filters.paymentTermId ?? '',
    paymentMethod: filters.paymentMethod ?? '',
    cashAccountId: filters.cashAccountId ?? '',
    cashierId: filters.cashierId ?? '',
    salesPersonId: filters.salesPersonId ?? '',
    status: filters.status ?? '',
    notes: filters.notes ?? '',
    country: filters.country ?? '',
    province: filters.province ?? '',
    city: filters.city ?? '',
    subdistrict: filters.subdistrict ?? '',
  };

  const handleFieldChange = (key: string, value: string) => {
    if (key === 'dateFrom') {
      onChange({ dateFrom: value });
      return;
    }
    if (key === 'dateTo') {
      onChange({ dateTo: value });
      return;
    }
    if (key === 'detailProduk') {
      const detailProduk: SalesReportFilters['detailProduk'] =
        value === 'true' ? 'true' : value === 'false' ? 'false' : '';
      onChange({ detailProduk });
      return;
    }
    onChange({ [key]: value } as Partial<SalesReportFilters>);
  };

  return (
    <FilterToolbar
      searchValue={filters.search ?? ''}
      onSearchChange={(value) => onChange({ search: value })}
      searchPlaceholder={searchPlaceholder}
      branchScope="sales"
      branchFilter={{
        value: filters.branchId ?? '',
        onChange: (value) => onChange({ branchId: value }),
        allowAll: true,
      }}
      fields={fields}
      values={values}
      onFieldChange={handleFieldChange}
      onReset={onReset}
      optionLabels={optionLabels}
    >
      {children}
    </FilterToolbar>
  );
}
