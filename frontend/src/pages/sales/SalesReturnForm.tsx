import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbHeader, CoaSelect, SearchableSelect } from '@/components/shared';
import type { SearchOption } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/services/api';
import { branchesService } from '@/services/branches.service';
import { paymentMethodsService } from '@/services/payment-methods.service';
import { productsService } from '@/services/products.service';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import {
  salesService,
  type CreateSalesReturnPayload,
  type SalesReturnItemPayload,
  type SalesReturnMode,
  type SalesReturnSettlementType,
} from '@/services/sales.service';
import { warehousesService } from '@/services/warehouses.service';
import { formatCurrency, formatDateForInput } from '@/utils/format';
import { toNullableNumber } from '@/utils/numberInput';

const CENTRAL_BAD_ID = '00000000-0000-4000-8000-000000000001';
const REASON_CATEGORIES = ['Rusak / Cacat', 'Salah Tipe', 'Tidak Sesuai Pesanan', 'Lainnya'];

const num = (value: any, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const pickNum = (...values: any[]): number => {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') return num(value);
  }
  return 0;
};

const getErrorMessage = (error: any, fallback: string): string => {
  const message = error?.response?.data?.message ?? error?.message;
  if (Array.isArray(message)) return message.join(', ');
  return typeof message === 'string' && message.trim() ? message : fallback;
};

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID').format(n);

interface ReturnLine {
  key: string;
  transactionItemId?: string;
  productId: string;
  productName: string;
  productSku?: string;
  quantitySold?: number;
  quantityReturned?: number;
  quantityRemaining?: number;
  quantity: number | null;
  unitPrice: number | null;
  discount: number | null;
  unitDiscount: number;
}

interface ReturnableMeta {
  transactionId: string;
  invoiceNumber: string;
  outletName: string;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  customerId: string;
  customerName: string;
  paymentTermName: string;
  totalInvoice: number;
  totalReturned: number;
  maxReturn: number;
  arCapacity: number;
  salesPersonId: string;
}

interface NormalizedReturnable {
  meta: ReturnableMeta;
  items: ReturnLine[];
}

function normalizeReturnable(raw: any, fallbackTxId: string): NormalizedReturnable {
  const root = raw?.data ?? raw ?? {};
  const tx = root.transaction ?? root.salesTransaction ?? root.sourceTransaction ?? root;
  const rawItems = root.items ?? root.returnableItems ?? root.transactionItems ?? tx.items ?? [];

  const totalInvoice = pickNum(
    root.totalInvoice,
    root.invoiceTotal,
    root.total,
    tx.total,
    tx.totalPrice,
  );
  const totalReturned = pickNum(
    root.totalReturned,
    root.totalPreviousReturns,
    root.previousReturnsTotal,
    root.totalReturnedAmount,
    root.returnedAmount,
  );
  const maxReturn = pickNum(
    root.maxReturnAmount,
    root.maxReturn,
    root.remainingReturnAmount,
    root.remainingAmount,
    Math.max(totalInvoice - totalReturned, 0),
  );

  const paymentStatus = String(root.paymentStatus ?? tx.paymentStatus ?? '').toLowerCase();
  const payments: any[] = root.payments ?? tx.payments ?? [];
  const paidFromPayments = Array.isArray(payments)
    ? payments.reduce((sum, p) => {
        const status = String(p?.status ?? '').toLowerCase();
        return status === 'completed' || status === 'paid' ? sum + num(p?.amount) : sum;
      }, 0)
    : 0;
  const paidAmount = pickNum(root.paidAmount, root.totalPaid, paidFromPayments);
  const termObj = tx.paymentTerm ?? root.paymentTerm;
  const termName =
    typeof termObj === 'string'
      ? termObj
      : termObj?.name || root.paymentTermName || tx.paymentTermName || '';
  const termIsSystem = Boolean(termObj?.isSystem ?? tx.paymentTerm?.isSystem);
  const hasCreditPayment = Array.isArray(payments)
    ? payments.some((p) => String(p?.paymentMethod ?? p?.method ?? '').toLowerCase() === 'credit')
    : false;
  const explicitAr = [
    root.outstandingAmount,
    root.arAmount,
    root.arBalance,
    root.remainingAr,
    root.remainingReceivable,
    root.unpaidAmount,
  ].find((v) => v !== undefined && v !== null && v !== '');
  const hasCreditSignal =
    explicitAr !== undefined ||
    ['pending', 'partial', 'unpaid', 'unpaid_credit'].includes(paymentStatus) ||
    hasCreditPayment ||
    Boolean(termName && !termIsSystem && !/tunai|cash/i.test(termName));

  let arCapacity = 0;
  if (totalInvoice > 0 && paymentStatus !== 'paid' && paymentStatus !== 'refunded' && hasCreditSignal) {
    arCapacity =
      explicitAr !== undefined
        ? Math.max(0, Math.min(totalInvoice, num(explicitAr)))
        : Math.max(0, Math.min(totalInvoice, totalInvoice - paidAmount));
  }

  const items = (Array.isArray(rawItems) ? rawItems : []).map((item: any, index: number) => {
    const productId = item.productId ?? item.product?.id ?? item.product_id ?? '';
    const transactionItemId =
      item.transactionItemId ?? item.transaction_item_id ?? item.id ?? undefined;
    const quantitySold = pickNum(
      item.quantitySold,
      item.soldQuantity,
      item.quantity,
      item.sold,
    );
    const quantityReturned = pickNum(
      item.quantityReturned,
      item.returnedQuantity,
      item.totalReturned,
      item.returned,
    );
    const quantityRemaining = pickNum(
      item.quantityRemaining,
      item.remainingQuantity,
      item.maxReturnQuantity,
      Math.max(quantitySold - quantityReturned, 0),
    );
    const unitPrice = pickNum(
      item.unitPrice,
      item.unit_price,
      item.price,
      item.product?.sellingPrice,
    );
    const lineDiscount = pickNum(item.discount, item.discountAmount, item.discount_amount);
    return {
      key: transactionItemId || productId || `item-${index}`,
      transactionItemId,
      productId,
      productName: item.productName ?? item.product?.name ?? item.name ?? productId,
      productSku: item.productSku ?? item.product?.sku ?? item.sku ?? '',
      quantitySold,
      quantityReturned,
      quantityRemaining: Math.max(0, quantityRemaining),
      quantity: null,
      unitPrice: toNullableNumber(unitPrice),
      discount: null,
      unitDiscount: quantitySold > 0 ? lineDiscount / quantitySold : 0,
    } as ReturnLine;
  });

  const meta: ReturnableMeta = {
    transactionId: tx.id || root.transactionId || fallbackTxId,
    invoiceNumber: tx.transactionNumber || root.transactionNumber || root.invoiceNumber || '-',
    outletName: tx.branch?.name || root.branch?.name || root.outletName || '-',
    branchId: tx.branchId || root.branchId || tx.branch?.id || root.branch?.id || '',
    warehouseId: tx.warehouseId || root.warehouseId || tx.warehouse?.id || root.warehouse?.id || '',
    warehouseName:
      tx.warehouse?.name || root.warehouse?.name || root.warehouseName || '-',
    customerId: tx.customerId || root.customerId || tx.customer?.id || root.customer?.id || '',
    customerName: tx.customer?.name || root.customer?.name || root.customerName || '',
    paymentTermName: termName || '-',
    totalInvoice,
    totalReturned,
    maxReturn,
    arCapacity,
    salesPersonId: tx.salesPersonId || root.salesPersonId || '',
  };

  return { meta, items };
}

const lineSubtotal = (line: ReturnLine) =>
  Math.max(0, (line.quantity ?? 0) * (line.unitPrice ?? 0) - (line.discount ?? 0));

export default function SalesReturnForm() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const paramMode = params.get('mode');
  const transactionIdParam = params.get('transactionId') || '';
  const mode: SalesReturnMode = paramMode === 'manual' ? 'manual' : 'invoice';

  const [selectedTxId, setSelectedTxId] = useState(mode === 'invoice' ? transactionIdParam : '');
  const [returnReasonCategory, setReturnReasonCategory] = useState('');
  const [otherReason, setOtherReason] = useState('');
  const [notes, setNotes] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [returnDate, setReturnDate] = useState(formatDateForInput(new Date()));
  const [salesPersonId, setSalesPersonId] = useState('');
  const [outletId, setOutletId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerOption, setCustomerOption] = useState<SearchOption | null>(null);
  const [customerTierId, setCustomerTierId] = useState('');
  const [isConsignment, setIsConsignment] = useState(false);
  const [lines, setLines] = useState<ReturnLine[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [debouncedProductSearch] = useDebouncedValue(productSearch, SEARCH_DEBOUNCE_MS, (v) => v.trim().length <= 1);
  const [shippingRefund, setShippingRefund] = useState<number | null>(null);
  const [discountAdjustment, setDiscountAdjustment] = useState<number | null>(null);
  const [roundingAdjustment, setRoundingAdjustment] = useState<number | null>(null);
  const [settlementType, setSettlementType] = useState<SalesReturnSettlementType>('cash');
  const [coaId, setCoaId] = useState('');
  const [refundMethod, setRefundMethod] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const customerLabelMap = useRef<Map<string, SearchOption>>(new Map());
  const customerCache = useRef<Map<string, any>>(new Map());
  const loadedTxRef = useRef('');
  const settlementTouchedRef = useRef(false);

  // Completed invoices for the invoice picker.
  const { data: completedData } = useQuery({
    queryKey: ['sales-transactions', 'return-invoices'],
    queryFn: () =>
      salesService.getAll({
        status: 'completed',
        page: 1,
        limit: 100,
        sort: 'createdAt',
        order: 'desc',
      }),
    enabled: mode === 'invoice',
  });
  const completedInvoices = completedData?.data || [];

  const {
    data: returnableRaw,
    isLoading: loadingReturnable,
    isError: returnableError,
    error: returnableErrorObj,
  } = useQuery({
    queryKey: ['sales-returnable', selectedTxId],
    queryFn: () => salesService.getReturnableTransaction(selectedTxId),
    enabled: mode === 'invoice' && !!selectedTxId,
  });

  const returnable = useMemo(
    () => (returnableRaw ? normalizeReturnable(returnableRaw, selectedTxId) : null),
    [returnableRaw, selectedTxId],
  );

  const { data: activeWarehousesRaw } = useQuery({
    queryKey: ['warehouses', 'active', 'sales-return-form'],
    queryFn: () => warehousesService.getActive({ includeSystem: true }),
  });
  const activeWarehouses = useMemo(
    () => (Array.isArray(activeWarehousesRaw) ? (activeWarehousesRaw as any[]) : []),
    [activeWarehousesRaw],
  );

  const centralBadId = useMemo(() => {
    const exact = activeWarehouses.find((w) => w.id === CENTRAL_BAD_ID);
    if (exact) return String(exact.id);
    const systemBad = activeWarehouses.find(
      (w) =>
        String(w.type || '').toUpperCase() === 'BAD' &&
        String(w.scope || '').toUpperCase() === 'SYSTEM',
    );
    if (systemBad) return String(systemBad.id);
    const anyBad = activeWarehouses.find((w) => String(w.type || '').toUpperCase() === 'BAD');
    return anyBad ? String(anyBad.id) : '';
  }, [activeWarehouses]);

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', 'active', 'sales-return-form'],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
    enabled: mode === 'manual',
  });

  const effectiveBranchId = mode === 'invoice' ? returnable?.meta.branchId || '' : outletId;

  const { data: salesPersonsRaw } = useQuery({
    queryKey: ['staff-picker', 'pos', effectiveBranchId || 'all'],
    queryFn: async () => {
      const response = await api.get('/users/staff-picker', {
        params: {
          usage: 'pos',
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        },
      });
      const body = response.data;
      return Array.isArray(body) ? body : body?.data || [];
    },
  });
  const salesPersons: any[] = Array.isArray(salesPersonsRaw) ? salesPersonsRaw : [];

  const { data: refundMethods = [] } = useQuery({
    queryKey: ['payment-methods', 'sr'],
    queryFn: () => paymentMethodsService.getActive('sr'),
    enabled: settlementType === 'cash',
  });

  const { data: productResults } = useQuery({
    queryKey: ['products', 'sales-return-search', debouncedProductSearch],
    queryFn: () => productsService.getAll({ limit: 40, search: debouncedProductSearch }),
    enabled: mode === 'manual' && debouncedProductSearch.trim().length > 1,
  });
  const manualProducts = productResults?.data || [];

  const searchCustomers = useCallback(async (query: string): Promise<SearchOption[]> => {
    const rows = await salesService.searchCustomers(query);
    rows.forEach((customer) => customerCache.current.set(customer.id, customer));
    const options = rows.map((customer) => ({
      value: customer.id,
      label: customer.name,
      sub: customer.customerCode,
    }));
    options.forEach((option) => customerLabelMap.current.set(option.value, option));
    return options;
  }, []);

  // Auto-select the only outlet for manual returns.
  useEffect(() => {
    if (mode === 'manual' && !outletId && branches.length === 1) {
      setOutletId(branches[0].id);
    }
  }, [mode, branches, outletId]);

  // Load returnable items once per selected invoice.
  useEffect(() => {
    if (mode !== 'invoice' || !returnable) return;
    if (loadedTxRef.current === selectedTxId) return;
    loadedTxRef.current = selectedTxId;
    setLines(returnable.items);
    setCustomerId(returnable.meta.customerId);
    setSalesPersonId((prev) => prev || returnable.meta.salesPersonId);
    const defaultWarehouse =
      returnReasonCategory === 'Rusak / Cacat' && centralBadId
        ? centralBadId
        : returnable.meta.warehouseId || '';
    setWarehouseId(defaultWarehouse);
  }, [mode, selectedTxId, returnable, returnReasonCategory, centralBadId]);

  // Rusak / Cacat defaults to Central BAD.
  useEffect(() => {
    if (returnReasonCategory === 'Rusak / Cacat' && centralBadId) {
      setWarehouseId(centralBadId);
    }
  }, [returnReasonCategory, centralBadId]);

  // Deposit requires a customer.
  useEffect(() => {
    if (settlementType === 'deposit' && !customerId) {
      setSettlementType('cash');
    }
  }, [settlementType, customerId]);

  const activeLines = useMemo(
    () => lines.filter((line) => (line.quantity ?? 0) > 0),
    [lines],
  );
  const subtotal = activeLines.reduce((sum, line) => sum + lineSubtotal(line), 0);
  const shipping = shippingRefund ?? 0;
  const discountAdj = discountAdjustment ?? 0;
  const roundingAdj = roundingAdjustment ?? 0;
  const totalReturn = Math.max(0, subtotal + shipping - discountAdj + roundingAdj);
  const totalQty = activeLines.reduce((sum, line) => sum + (line.quantity ?? 0), 0);

  const arCapacity = returnable?.meta.arCapacity ?? 0;
  const creditReturnAmount =
    mode === 'invoice'
      ? Math.min(totalReturn, Math.max(arCapacity, 0))
      : settlementType === 'credit'
        ? totalReturn
        : 0;
  const cashReturnAmount = Math.max(totalReturn - creditReturnAmount, 0);

  // Unpaid credit invoice: when nothing is refunded as cash, settle to AR.
  useEffect(() => {
    if (
      mode === 'invoice' &&
      !settlementTouchedRef.current &&
      cashReturnAmount === 0 &&
      creditReturnAmount > 0 &&
      settlementType !== 'credit'
    ) {
      setSettlementType('credit');
    }
  }, [mode, cashReturnAmount, creditReturnAmount, settlementType]);

  const selectedWarehouse = activeWarehouses.find((w) => w.id === warehouseId);
  const isBadWarehouse = String(selectedWarehouse?.type || '').toUpperCase() === 'BAD';

  const invoiceOptions = useMemo<SearchOption[]>(() => {
    const options = completedInvoices.map((tx) => ({
      value: tx.id,
      label: tx.transactionNumber,
      sub: `${tx.customer?.name || '-'} · ${formatCurrency(Number(tx.total ?? tx.totalPrice ?? 0))}`,
    }));
    if (selectedTxId && !options.some((o) => o.value === selectedTxId)) {
      options.unshift({
        value: selectedTxId,
        label: returnable?.meta.invoiceNumber || selectedTxId,
        sub: returnable?.meta.customerName || '',
      });
    }
    return options;
  }, [completedInvoices, selectedTxId, returnable]);

  const handleInvoiceChange = (txId: string) => {
    if (txId === selectedTxId) return;
    loadedTxRef.current = '';
    settlementTouchedRef.current = false;
    setSelectedTxId(txId);
    setLines([]);
    setWarehouseId('');
    setCustomerId('');
    setSalesPersonId('');
    setSettlementType('cash');
    setCoaId('');
    setRefundMethod('');
  };

  const handleCustomerChange = (value: string) => {
    setCustomerId(value);
    setCustomerOption(value ? customerLabelMap.current.get(value) ?? { value, label: value } : null);
    const customer = customerCache.current.get(value);
    const tier = customer?.tier;
    setCustomerTierId(tier && typeof tier === 'object' ? tier.id || '' : '');
  };

  const priceForProduct = (product: any): number => {
    const memberPricing = product?.memberPricing;
    if (customerTierId && memberPricing && typeof memberPricing === 'object') {
      const raw = memberPricing[customerTierId];
      const price = raw && typeof raw === 'object' ? raw.price : raw;
      if (num(price) > 0) return num(price);
    }
    const tierRows = product?.tierPrices;
    if (customerTierId && Array.isArray(tierRows)) {
      const row = tierRows.find(
        (r: any) => r.tierId === customerTierId || r.tier?.id === customerTierId,
      );
      if (row && num(row.price) > 0) return num(row.price);
    }
    return pickNum(
      product?.sellingPrice,
      product?.minSellingPrice,
      product?.effectivePrice,
      product?.price,
    );
  };

  const addProduct = (product: any) => {
    const price = priceForProduct(product);
    setProductSearch('');
    setLines((prev) => {
      const index = prev.findIndex((line) => line.productId === product.id);
      if (index >= 0) {
        const copy = [...prev];
        copy[index] = { ...copy[index], quantity: (copy[index].quantity ?? 0) + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          key: product.id,
          productId: product.id,
          productName: product.name,
          productSku: product.sku || '',
          quantity: 1,
          unitPrice: toNullableNumber(price),
          discount: null,
          unitDiscount: 0,
        },
      ];
    });
  };

  const updateQuantity = (key: string, value: number | null) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        let quantity = value;
        if (quantity !== null) {
          if (!Number.isFinite(quantity)) {
            quantity = null;
          } else {
            if (quantity < 0) quantity = 0;
            if (line.quantityRemaining !== undefined && quantity > line.quantityRemaining) {
              quantity = line.quantityRemaining;
            }
          }
        }
        const discount =
          mode === 'invoice'
            ? quantity === null
              ? null
              : quantity * Number(line.unitDiscount || 0)
            : line.discount;
        return { ...line, quantity, discount };
      }),
    );
  };

  const updateManualLine = (key: string, field: 'unitPrice' | 'discount', value: number | null) => {
    const nextValue = value === null ? null : Math.max(0, value);
    setLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, [field]: nextValue } : line)),
    );
  };

  const removeLine = (key: string) => {
    setLines((prev) => prev.filter((line) => line.key !== key));
  };

  const setAllRemaining = () => {
    setLines((prev) =>
      prev.map((line) => {
        const quantity = line.quantityRemaining ?? 0;
        return {
          ...line,
          quantity,
          discount: quantity * Number(line.unitDiscount || 0),
        };
      }),
    );
  };

  const reasonText = returnReasonCategory === 'Lainnya' ? otherReason.trim() : returnReasonCategory;

  const handleOpenConfirm = () => {
    if (mode === 'invoice') {
      if (!selectedTxId) {
        toast.error('Pilih faktur penjualan terlebih dahulu');
        return;
      }
      if (!returnable) {
        toast.error('Data faktur belum tersedia');
        return;
      }
    } else if (!outletId) {
      toast.error('Outlet wajib dipilih');
      return;
    }
    if (!returnReasonCategory) {
      toast.error('Alasan retur wajib dipilih');
      return;
    }
    if (returnReasonCategory === 'Lainnya' && !otherReason.trim()) {
      toast.error('Alasan lainnya wajib diisi');
      return;
    }
    if (!warehouseId) {
      toast.error('Gudang tujuan wajib dipilih');
      return;
    }
    if (!returnDate) {
      toast.error('Tanggal retur wajib diisi');
      return;
    }
    if (settlementType === 'deposit' && !customerId) {
      toast.error('Pelanggan wajib dipilih untuk penyelesaian deposit');
      return;
    }
    if (activeLines.length === 0) {
      toast.error('Tentukan minimal satu barang dengan qty retur');
      return;
    }
    if (mode === 'invoice') {
      const over = activeLines.find(
        (line) =>
          line.quantityRemaining !== undefined &&
          (line.quantity ?? 0) > line.quantityRemaining + 1e-9,
      );
      if (over) {
        toast.error(`Qty retur ${over.productName} melebihi sisa yang bisa diretur`);
        return;
      }
    } else {
      const missingPrice = activeLines.find((line) => (line.unitPrice ?? 0) <= 0);
      if (missingPrice) {
        toast.error(`Harga ${missingPrice.productName} wajib diisi`);
        return;
      }
    }
    setConfirmOpen(true);
  };

  const mutation = useMutation({
    mutationFn: async (payload: CreateSalesReturnPayload) => {
      const created = await salesService.createReturn(payload);
      if (proofFile) {
        try {
          await salesService.uploadReturnProof(created.id, proofFile);
        } catch (error) {
          toast.error(
            `Retur dibuat, tetapi gagal mengunggah bukti pembayaran: ${getErrorMessage(
              error,
              'Terjadi kesalahan',
            )}`,
          );
        }
      }
      return created;
    },
    onSuccess: (created) => {
      const txId = mode === 'invoice' ? selectedTxId : '';
      queryClient.invalidateQueries({ queryKey: ['sales-returns'] });
      queryClient.invalidateQueries({ queryKey: ['sales-transactions'] });
      if (txId) {
        queryClient.invalidateQueries({ queryKey: ['sales-transaction', txId] });
        queryClient.invalidateQueries({ queryKey: ['sales-return-by-transaction', txId] });
        queryClient.invalidateQueries({ queryKey: ['sales-invoice-nota', txId] });
        queryClient.invalidateQueries({ queryKey: ['sales-returnable', txId] });
      }
      toast.success(`Retur ${created.returnNumber || ''} berhasil dibuat`.trim());
      setConfirmOpen(false);
      navigate(`/sales/returns/${created.id}`);
    },
    onError: (error: any) => {
      toast.error(getErrorMessage(error, 'Gagal membuat retur penjualan'));
    },
  });

  const doSubmit = () => {
    const items: SalesReturnItemPayload[] = activeLines.map((line) => ({
      ...(line.transactionItemId ? { transactionItemId: line.transactionItemId } : {}),
      productId: line.productId,
      productName: line.productName,
      quantity: line.quantity ?? 0,
      unitPrice: line.unitPrice ?? 0,
      discount: line.discount ?? 0,
      subtotal: lineSubtotal(line),
    }));
    const payload: CreateSalesReturnPayload = {
      mode,
      ...(mode === 'invoice' ? { transactionId: selectedTxId } : {}),
      branchId: effectiveBranchId || undefined,
      customerId: customerId || undefined,
      items,
      warehouseId,
      salesPersonId: salesPersonId || undefined,
      returnDate,
      reasonCategory: returnReasonCategory,
      reason: reasonText,
      notes: notes.trim() || undefined,
      isConsignment: mode === 'manual' ? isConsignment : false,
      settlementType,
      refundMethod: settlementType === 'cash' ? refundMethod || undefined : undefined,
      coaId: coaId || undefined,
      referenceNumber: referenceNumber.trim() || undefined,
      shippingRefund: shipping,
      discountAdjustment: discountAdj,
      roundingAdjustment: roundingAdj,
    };
    mutation.mutate(payload);
  };

  const settlementAmountLabel =
    settlementType === 'deposit'
      ? 'Deposit Pelanggan'
      : settlementType === 'exchange'
        ? 'Nilai Tukar Barang'
        : settlementType === 'credit'
          ? 'Retur Kredit (AR)'
          : 'Tunai / Refund';
  const settlementAmount =
    settlementType === 'credit' ? creditReturnAmount : cashReturnAmount;

  return (
    <div className="space-y-4">
      <BreadcrumbHeader title="Buat Retur Penjualan">
        <Badge variant="outline">{mode === 'invoice' ? 'Dari Faktur' : 'Tanpa Faktur'}</Badge>
        <Button variant="outline" size="sm" onClick={() => navigate('/sales/returns')}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Kembali
        </Button>
      </BreadcrumbHeader>

      {/* Card 1 — Sumber & Informasi Retur */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Sumber &amp; Informasi Retur</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {mode === 'invoice' ? (
            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Faktur Penjualan *
                </label>
                <SearchableSelect
                  options={invoiceOptions}
                  value={selectedTxId}
                  onChange={handleInvoiceChange}
                  placeholder="Pilih faktur penjualan selesai"
                  searchPlaceholder="Cari nomor faktur atau pelanggan..."
                  emptyText="Faktur selesai tidak ditemukan"
                />
              </div>

              {loadingReturnable && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memuat data faktur...
                </div>
              )}

              {returnableError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
                  {getErrorMessage(returnableErrorObj, 'Gagal memuat data faktur')}
                </div>
              )}

              {returnable && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border bg-muted/30 px-4 py-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
                  <div>
                    <div className="text-xs text-muted-foreground">No Faktur</div>
                    <div className="font-medium">{returnable.meta.invoiceNumber}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Outlet</div>
                    <div className="font-medium">{returnable.meta.outletName}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Gudang</div>
                    <div className="font-medium">{returnable.meta.warehouseName}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Pelanggan</div>
                    <div className="font-medium">{returnable.meta.customerName || '-'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Termin</div>
                    <div className="font-medium">{returnable.meta.paymentTermName}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Total Faktur</div>
                    <div className="font-medium tabular-nums">
                      {formatCurrency(returnable.meta.totalInvoice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Total Retur Lalu</div>
                    <div className="font-medium tabular-nums">
                      {formatCurrency(returnable.meta.totalReturned)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Sisa Maks. Retur</div>
                    <div className="font-semibold tabular-nums text-red-600 dark:text-red-400">
                      {formatCurrency(returnable.meta.maxReturn)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Outlet *
                </label>
                <FormSelect
                  value={outletId}
                  onChange={(e) => setOutletId(e.target.value)}
                  placeholder="— Pilih outlet —"
                >
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Pelanggan
                </label>
                <SearchableSelect
                  options={customerOption ? [customerOption] : []}
                  value={customerId}
                  onChange={handleCustomerChange}
                  onSearch={searchCustomers}
                  placeholder="Pilih pelanggan"
                  searchPlaceholder="Cari nama atau kode pelanggan..."
                  emptyText="Pelanggan tidak ditemukan"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm md:col-span-2">
                <Checkbox
                  checked={isConsignment}
                  onCheckedChange={(checked) => setIsConsignment(checked)}
                />
                Retur Penjualan Konsinyasi
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                Alasan Retur *
              </label>
              <FormSelect
                value={returnReasonCategory}
                onChange={(e) => setReturnReasonCategory(e.target.value)}
                placeholder="— Pilih alasan —"
              >
                {REASON_CATEGORIES.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </FormSelect>
            </div>
            {returnReasonCategory === 'Lainnya' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Alasan Lainnya *
                </label>
                <Input
                  value={otherReason}
                  onChange={(e) => setOtherReason(e.target.value)}
                  placeholder="Tulis alasan retur"
                />
              </div>
            )}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                Dikembalikan ke Gudang *
              </label>
              <FormSelect
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                placeholder="— Pilih gudang —"
              >
                {activeWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name} ·{' '}
                    {String(warehouse.type || '').toUpperCase() === 'BAD' ? 'Central BAD' : 'GOOD'}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                Tanggal Retur *
              </label>
              <Input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                Sales
              </label>
              <FormSelect
                value={salesPersonId}
                onChange={(e) => setSalesPersonId(e.target.value)}
                placeholder="— Pilih sales —"
              >
                {salesPersons.map((person: any) => (
                  <option key={person.id} value={person.id}>
                    {person.fullName}
                    {person.position ? ` · ${person.position}` : ''}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                Keterangan
              </label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opsional"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Card 2 — Daftar Barang */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-base">Daftar Barang</CardTitle>
          {mode === 'invoice' && lines.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={setAllRemaining}>
              Retur Semua
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {mode === 'invoice' ? (
            !selectedTxId ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                Pilih faktur terlebih dahulu untuk memuat daftar barang.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead className="text-right">Qty Retur</TableHead>
                    <TableHead className="text-right">@Harga</TableHead>
                    <TableHead className="text-right">@Diskon</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="py-8 text-center text-muted-foreground"
                      >
                        {loadingReturnable
                          ? 'Memuat barang...'
                          : 'Tidak ada barang yang dapat diretur.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    lines.map((line) => (
                      <TableRow key={line.key}>
                        <TableCell>
                          <div className="font-medium">{line.productName}</div>
                          {line.productSku && (
                            <div className="text-xs text-muted-foreground">{line.productSku}</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center whitespace-nowrap rounded-full border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                            Dijual {fmtQty(Number(line.quantitySold || 0))} · Diretur{' '}
                            {fmtQty(Number(line.quantityReturned || 0))}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <NumberInput
                            integer={false}
                            min={0}
                            max={line.quantityRemaining}
                            className="ml-auto h-8 w-24 text-right"
                            value={line.quantity}
                            onValueChange={(v) => updateQuantity(line.key, v)}
                            placeholder="0"
                          />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrency(Number(line.unitPrice || 0))}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrency(Number(line.discount || 0))}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {formatCurrency(lineSubtotal(line))}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )
          ) : (
            <>
              <div className="relative mb-4">
                <Input
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Cari produk... klik hasil untuk menambah"
                  data-caps="off"
                />
                {productSearch.trim().length > 1 && manualProducts.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900">
                    {manualProducts.map((product: any) => (
                      <button
                        key={product.id}
                        type="button"
                        className="w-full border-b border-gray-100 px-4 py-2.5 text-left last:border-0 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800"
                        onClick={() => addProduct(product)}
                      >
                        <div className="text-sm font-medium">{product.name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">
                          {product.sku} · Harga:{' '}
                          {formatCurrency(priceForProduct(product))}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Harga</TableHead>
                    <TableHead className="text-right">Diskon</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="py-8 text-center text-muted-foreground"
                      >
                        Belum ada produk — gunakan pencarian di atas.
                      </TableCell>
                    </TableRow>
                  ) : (
                    lines.map((line) => (
                      <TableRow key={line.key}>
                        <TableCell>
                          <div className="font-medium">{line.productName}</div>
                          {line.productSku && (
                            <div className="text-xs text-muted-foreground">{line.productSku}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <NumberInput
                            integer={false}
                            min={0}
                            className="ml-auto h-8 w-24 text-right"
                            value={line.quantity}
                            onValueChange={(v) => updateQuantity(line.key, v)}
                            placeholder="0"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <CurrencyInput
                            className="ml-auto h-8 w-28 text-right"
                            value={line.unitPrice}
                            onValueChange={(v) =>
                              updateManualLine(line.key, 'unitPrice', v)
                            }
                            placeholder="0"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <CurrencyInput
                            className="ml-auto h-8 w-28 text-right"
                            value={line.discount}
                            onValueChange={(v) =>
                              updateManualLine(line.key, 'discount', v)
                            }
                            placeholder="0"
                          />
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {formatCurrency(lineSubtotal(line))}
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeLine(line.key)}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </>
          )}
        </CardContent>
      </Card>

      {/* Card 3 — Ringkasan Retur | Penyelesaian */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Ringkasan Retur</h3>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="tabular-nums">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Beban Angkut</span>
                <CurrencyInput
                  className="h-8 w-36 text-right"
                  value={shippingRefund}
                  onValueChange={(v) => setShippingRefund(v)}
                  placeholder="0"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Potongan Penjualan</span>
                <CurrencyInput
                  className="h-8 w-36 text-right"
                  value={discountAdjustment}
                  onValueChange={(v) => setDiscountAdjustment(v)}
                  placeholder="0"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Pembulatan</span>
                <CurrencyInput
                  className="h-8 w-36 text-right"
                  value={roundingAdjustment}
                  onValueChange={(v) => setRoundingAdjustment(v)}
                  allowNegative={true}
                  placeholder="0"
                />
              </div>
              <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
                <span>Total Retur</span>
                <span className="tabular-nums">{formatCurrency(totalReturn)}</span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Nilai Retur Kredit (AR)</span>
                <span className="tabular-nums">{formatCurrency(creditReturnAmount)}</span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Nilai Retur Tunai</span>
                <span className="tabular-nums">{formatCurrency(cashReturnAmount)}</span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Penyelesaian</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Penyelesaian *
                </label>
                <FormSelect
                  value={settlementType}
                  onChange={(e) => {
                    settlementTouchedRef.current = true;
                    setSettlementType(e.target.value as SalesReturnSettlementType);
                  }}
                >
                  <option value="cash">Tunai / Refund</option>
                  <option value="deposit" disabled={!customerId}>
                    Deposit Pelanggan
                  </option>
                  <option value="exchange">Tukar Barang</option>
                  <option value="credit">Kredit / AR</option>
                </FormSelect>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Akun CoA
                </label>
                <CoaSelect
                  value={coaId}
                  onChange={setCoaId}
                  placeholder="— Pilih akun —"
                />
              </div>
              {settlementType === 'cash' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Metode Pembayaran
                  </label>
                  <FormSelect
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value)}
                    placeholder="— Pilih metode —"
                  >
                    {refundMethods.map((method) => (
                      <option key={method.code} value={method.code}>
                        {method.name}
                      </option>
                    ))}
                  </FormSelect>
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  No. Transaksi
                </label>
                <Input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Opsional"
                  data-caps="off"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Bukti Pembayaran
                </label>
                <Input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-3">
        <Button
          variant="outline"
          onClick={() => navigate('/sales/returns')}
          disabled={mutation.isPending}
        >
          Batal
        </Button>
        <Button
          onClick={handleOpenConfirm}
          disabled={
            mutation.isPending ||
            (mode === 'invoice' && (!selectedTxId || loadingReturnable))
          }
        >
          Simpan Retur
        </Button>
      </div>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!mutation.isPending) setConfirmOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi Retur Penjualan</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="space-y-2 rounded-lg border bg-muted/30 p-4">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Jumlah item</span>
                <span className="font-medium">
                  {activeLines.length} item · {fmtQty(totalQty)} qty
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Gudang tujuan</span>
                <span className="text-right font-medium">
                  {selectedWarehouse?.name || '-'}
                </span>
              </div>
              {isBadWarehouse && (
                <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
                  <span>
                    Barang akan masuk ke stok BAD (Central Bad Stock) dan tidak dapat dijual
                    kembali.
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t pt-2">
                <span className="text-muted-foreground">Pengurangan AR (Kredit)</span>
                <span className="font-medium tabular-nums">
                  {formatCurrency(creditReturnAmount)}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">{settlementAmountLabel}</span>
                <span className="font-medium tabular-nums">
                  {formatCurrency(settlementAmount)}
                </span>
              </div>
              <div className="flex justify-between gap-3 border-t pt-2 text-base font-bold">
                <span>Total Retur</span>
                <span className="tabular-nums">{formatCurrency(totalReturn)}</span>
              </div>
            </div>
            {mode === 'invoice' && returnable && (
              <div className="text-xs text-muted-foreground">
                Faktur sumber: {returnable.meta.invoiceNumber} · Pelanggan:{' '}
                {returnable.meta.customerName || '-'}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={mutation.isPending}
            >
              Batal
            </Button>
            <Button onClick={doSubmit} disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Ya, Simpan Retur
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
