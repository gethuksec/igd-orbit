import { useParams, useNavigate, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Printer,
  Receipt,
  User,
  Phone,
  Mail,
  Loader2,
  DollarSign,
  ShoppingCart,
  Calendar,
  MapPin,
  CreditCard,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { salesService } from '../../services/sales.service';
import { formatCurrency } from '../../utils/format';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusDot } from '@/components/shared';
import { usePermissions } from '@/hooks/usePermissions';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const SETTLEMENT_META: Record<string, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' | 'info' }> = {
  cash: { label: 'Tunai', tone: 'ok' },
  deposit: { label: 'Deposit', tone: 'info' },
  exchange: { label: 'Tukar Barang', tone: 'warn' },
  credit: { label: 'Kredit / AR', tone: 'off' },
};

function getCurrentUserRoles(): string[] {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return [];
    const user = JSON.parse(raw);
    if (Array.isArray(user?.roles) && user.roles.length > 0) {
      return user.roles
        .map((role: unknown) => {
          if (typeof role === 'string') return role;
          const r = role as { code?: string; role?: { code?: string } };
          return r?.role?.code || r?.code || '';
        })
        .filter(Boolean);
    }
    if (user?.role?.code) return [user.role.code];
  } catch {
    // Ignore malformed local storage
  }
  return [];
}

export default function SalesTransactionDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [downloading, setDownloading] = useState(false);
  const { hasPermission } = usePermissions();
  const canCreateReturn = hasPermission('sales.retur.create');
  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const canVoid = getCurrentUserRoles().some((role) =>
    ['SUPERADMIN', 'OWNER'].includes(role.toUpperCase()),
  );

  // IGDERP-241 (D5): thermal PDF via Gotenberg, generate-on-download.
  const handleDownloadPdf = async () => {
    if (!id || downloading) return;
    setDownloading(true);
    try {
      const { blob, filename } = await salesService.downloadReceiptPdf(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      toast.error('Unduh PDF gagal — layanan PDF tidak tersedia, coba lagi nanti');
    } finally {
      setDownloading(false);
    }
  };

  const { data: transaction, isLoading } = useQuery({
    queryKey: ['sales-transaction', id],
    queryFn: () => salesService.getById(id!),
    enabled: !!id,
  });

  // All returns for this transaction (retur is separate from void).
  const { data: returnsResponse } = useQuery({
    queryKey: ['sales-returns', 'by-transaction', id],
    queryFn: () => salesService.getReturns({ transactionId: id!, limit: 100, page: 1 }),
    enabled: !!id,
  });
  const returns: any[] = returnsResponse?.data || [];

  const voidMutation = useMutation({
    mutationFn: (reason: string) => salesService.voidTransaction(id!, reason),
    onSuccess: () => {
      toast.success(
        transaction?.isTransferOutlet
          ? 'Transaksi Transfer Outlet dibatalkan — PO pembeli terkait ikut dibatalkan'
          : 'Transaksi berhasil dibatalkan',
      );
      setVoidDialogOpen(false);
      setVoidReason('');
      queryClient.invalidateQueries({ queryKey: ['sales-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['sales-transaction', id] });
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      queryClient.invalidateQueries({ queryKey: ['purchase-order'] });
      queryClient.invalidateQueries({ queryKey: ['purchasing-ap'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal membatalkan transaksi');
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (!transaction) {
    return (
      <div className="w-full text-center py-12">
        <p className="text-gray-600 dark:text-gray-400 text-lg">Transaksi tidak ditemukan</p>
        <Button
          variant="link"
          onClick={() => navigate('/sales/history')}
          className="mt-4"
        >
          Kembali ke riwayat penjualan
        </Button>
      </div>
    );
  }

  const tx = transaction as any;
  const branch = tx.branch || {};

  const customer = tx.customer || {};
  const cashier = tx.cashier || {};
  const items = tx.items || [];
  const payments = tx.payments || [];

  const formatDate = (date: string | Date | null) => {
    if (!date) return '--';
    const d = new Date(date);
    return d.toLocaleString('id-ID', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const statusVariant = (status: string): 'default' | 'secondary' | 'destructive' | 'outline' => {
    const s = status?.toUpperCase();
    if (s === 'COMPLETED') return 'default';
    if (s === 'RETUR') return 'outline';
    if (s === 'PENDING') return 'secondary';
    if (s === 'CANCELLED' || s === 'VOID') return 'destructive';
    return 'secondary';
  };

  const paymentStatusVariant = (status: string): 'default' | 'secondary' | 'destructive' | 'outline' => {
    const s = status?.toUpperCase();
    if (s === 'PAID') return 'default';
    if (s === 'PARTIAL') return 'secondary';
    if (s === 'REFUNDED') return 'outline';
    return 'secondary';
  };

  const subtotal = Number(tx.subtotal || 0);
  const discountAmount = Number(tx.discountAmount || 0);
  const taxAmount = Number(tx.taxAmount || 0);
  const total = Number(tx.total || 0);
  const shippingCost = Number(tx.shippingCost ?? 0);
  const shippingBearerLabel = tx.shippingBearer === 'BUYER' ? 'Ditanggung Pembeli' : tx.shippingBearer === 'NONE' ? 'Tanpa Ongkir' : null;
  const expeditionName = tx.expeditionName || tx.expedition?.name;
  const hasShippingInfo = !!(tx.isShipped || tx.expeditionName || tx.expedition?.name || shippingCost > 0 || shippingBearerLabel);

  return (
    <div className="w-full space-y-4">
      {/* Header */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => navigate('/sales/history')}
              >
                <ArrowLeft className="w-5 h-5" />
              </Button>
              <div className="flex items-center gap-4">
                <div className="h-12 w-12 bg-gradient-to-br from-primary-500 to-primary-600 rounded-xl flex items-center justify-center text-white font-bold text-xl shadow-md">
                  <Receipt className="w-6 h-6" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-foreground">{tx.transactionNumber}</h1>
                  <div className="flex items-center gap-3 mt-1">
                    <Badge variant={statusVariant(tx.status)}>
                      {tx.status === 'completed' ? 'Selesai' : tx.status === 'draft' ? 'Draft' : tx.status === 'pending' ? 'Pending' : tx.status === 'retur' ? 'Retur' : tx.status === 'cancelled' || tx.status === 'void' ? 'Dibatalkan' : tx.status}
                    </Badge>
                    {tx.isTransferOutlet === true && (
                      <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                        Transfer Outlet
                      </Badge>
                    )}
                    {tx.paymentStatus && (
                      <Badge variant={paymentStatusVariant(tx.paymentStatus)}>
                        {tx.paymentStatus === 'paid' ? 'Lunas' : tx.paymentStatus === 'partial' ? 'Cicilan' : tx.paymentStatus === 'pending' ? 'Belum Bayar' : tx.paymentStatus === 'refunded' ? 'Dikembalikan' : tx.paymentStatus}
                      </Badge>
                    )}
                    {tx.serviceOrderId && (
                      <Link to={`/service-orders/${tx.serviceOrderId}`}>
                        <Badge variant="secondary" className="cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800">
                          Dari Service Order ↗
                        </Badge>
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {String(tx.status || '').toLowerCase() === 'completed' && canCreateReturn && (
                <Button onClick={() => navigate(`/sales/returns/new?mode=invoice&transactionId=${id}`)}>
                  <RotateCcw className="w-4 h-4 mr-1" />
                  Buat Retur
                </Button>
              )}
              {canVoid && tx.status === 'completed' && (
                <Button variant="destructive" onClick={() => setVoidDialogOpen(true)}>
                  <Ban className="w-4 h-4 mr-1" />
                  Batalkan Transaksi
                </Button>
              )}
              <Link to={`/sales/transactions/${id}/print`} target="_blank">
                <Button>
                  <Printer className="w-4 h-4 mr-1" />
                  Cetak Nota
                </Button>
              </Link>
              <Button variant="outline" onClick={handleDownloadPdf} disabled={downloading}>
                <Receipt className="w-4 h-4 mr-1" />
                {downloading ? 'Menyiapkan…' : 'Unduh PDF'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Transfer Outlet metadata */}
      {tx.isTransferOutlet === true && (
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Outlet Tujuan</p>
                <p className="text-sm font-semibold text-foreground">
                  {tx.targetBranch
                    ? [tx.targetBranch.code, tx.targetBranch.name].filter(Boolean).join(' — ')
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Gudang Tujuan</p>
                <p className="text-sm font-semibold text-foreground">
                  {tx.targetWarehouse
                    ? [tx.targetWarehouse.code, tx.targetWarehouse.name].filter(Boolean).join(' — ')
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Uang Muka (DP)</p>
                <p className="text-sm font-semibold text-foreground tabular-nums">
                  {formatCurrency(Number(tx.downPaymentAmount || 0))}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">PO Pembeli</p>
                {tx.transferPurchaseOrder?.id ? (
                  <Link
                    to={`/purchasing/po/${tx.transferPurchaseOrder.id}`}
                    className="text-sm font-semibold text-primary hover:underline"
                  >
                    {tx.transferPurchaseOrder.poNumber}
                    {tx.transferPurchaseOrder.invoiceNumber
                      ? ` · ${tx.transferPurchaseOrder.invoiceNumber}`
                      : ''}
                  </Link>
                ) : (
                  <p className="text-sm font-semibold text-muted-foreground">-</p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* All returns for this transaction */}
      {returns.length > 0 && (
        <Card className="border-orange-200 dark:border-orange-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg text-orange-700 dark:text-orange-300">
              <RotateCcw className="w-5 h-5" />
              Informasi Retur
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No. Retur</TableHead>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Penyelesaian</TableHead>
                  <TableHead>Metode Refund</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead>Diproses Oleh</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {returns.map((ret: any) => {
                  const meta = SETTLEMENT_META[ret.settlementType] || {
                    label: ret.settlementType || '-',
                    tone: 'off' as const,
                  };
                  return (
                    <TableRow key={ret.id}>
                      <TableCell>
                        <Link
                          to={`/sales/returns/${ret.id}`}
                          className="font-medium text-primary-600 hover:underline dark:text-primary-400"
                        >
                          {ret.returnNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{formatDate(ret.returnDate || ret.createdAt)}</TableCell>
                      <TableCell>
                        <StatusDot tone={meta.tone}>{meta.label}</StatusDot>
                      </TableCell>
                      <TableCell>{ret.refundMethod || '-'}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCurrency(Number(ret.refundAmount ?? 0))}
                      </TableCell>
                      <TableCell>
                        {ret.processedByUser?.fullName ||
                          ret.processedBy?.fullName ||
                          ret.processedByName ||
                          (typeof ret.processedBy === 'string' ? ret.processedBy : '-')}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left Column */}
        <div className="lg:col-span-2 space-y-4">
          {/* Transaction Info */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Receipt className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Informasi Transaksi
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                  <p className="text-xs text-muted-foreground mb-1">Tanggal Transaksi</p>
                  <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-muted-foreground" />
                    {formatDate(tx.createdAt)}
                  </p>
                </div>
                <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                  <p className="text-xs text-muted-foreground mb-1">Jenis Transaksi</p>
                  <p className="text-sm font-semibold text-foreground">
                    {tx.transactionType === 'pos' ? 'POS' : tx.transactionType?.toUpperCase() || 'POS'}
                  </p>
                </div>
                <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                  <p className="text-xs text-muted-foreground mb-1">Cabang</p>
                  <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-muted-foreground" />
                    {branch.name || '--'}
                  </p>
                </div>
                <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                  <p className="text-xs text-muted-foreground mb-1">Kasir</p>
                  <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <User className="w-4 h-4 text-muted-foreground" />
                    {cashier.fullName || '--'}
                  </p>
                </div>
              </div>
              {hasShippingInfo && (
                <div className="mt-4 space-y-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pengiriman</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                      <p className="text-xs text-muted-foreground mb-1">Ekspedisi</p>
                      <p className="text-sm font-semibold text-foreground">{expeditionName || '-'}</p>
                    </div>
                    {tx.trackingNumber && (
                      <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                        <p className="text-xs text-muted-foreground mb-1">No. Resi</p>
                        <p className="text-sm font-semibold text-foreground font-mono">{tx.trackingNumber}</p>
                      </div>
                    )}
                    {tx.shippingAddress && (
                      <div className="md:col-span-2 p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                        <p className="text-xs text-muted-foreground mb-1">Alamat Kirim</p>
                        <p className="text-sm text-foreground whitespace-pre-line">{tx.shippingAddress}</p>
                      </div>
                    )}
                    {shippingBearerLabel ? (
                      <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                        <p className="text-xs text-muted-foreground mb-1">Ongkir</p>
                        <p className="text-sm font-semibold text-foreground">
                          {shippingBearerLabel}{shippingCost > 0 ? ` — ${formatCurrency(shippingCost)}` : ''}
                        </p>
                      </div>
                    ) : shippingCost > 0 ? (
                      <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                        <p className="text-xs text-muted-foreground mb-1">Ongkir</p>
                        <p className="text-sm font-semibold text-foreground">{formatCurrency(shippingCost)}</p>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}
              {tx.receiptNotes && (
                <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-950 rounded-lg border border-blue-200 dark:border-blue-800">
                  <p className="text-xs text-muted-foreground mb-1">Catatan Nota</p>
                  <p className="text-sm text-foreground">{tx.receiptNotes}</p>
                </div>
              )}
              {tx.internalNotes && (
                <div className="mt-4 p-3 bg-purple-50 dark:bg-purple-950 rounded-lg border border-purple-200 dark:border-purple-800">
                  <p className="text-xs text-muted-foreground mb-1">Catatan Internal</p>
                  <p className="text-sm text-foreground">{tx.internalNotes}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Items Table */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShoppingCart className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Daftar Item ({items.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {items.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-muted/50 border-b border-border">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-bold text-muted-foreground uppercase">No</th>
                        <th className="px-4 py-3 text-left text-xs font-bold text-muted-foreground uppercase">Produk</th>
                        <th className="px-4 py-3 text-center text-xs font-bold text-muted-foreground uppercase">Qty</th>
                        <th className="px-4 py-3 text-right text-xs font-bold text-muted-foreground uppercase">Harga</th>
                        <th className="px-4 py-3 text-right text-xs font-bold text-muted-foreground uppercase">Diskon</th>
                        <th className="px-4 py-3 text-right text-xs font-bold text-muted-foreground uppercase">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {items.map((item: any, index: number) => {
                        const itemSubtotal = Number(item.quantity || 0) * Number(item.unitPrice || 0);
                        const itemDiscount = Number(item.discountAmount || 0);
                        const itemTotal = itemSubtotal - itemDiscount;
                        return (
                          <tr key={item.id} className="hover:bg-muted/50">
                            <td className="px-4 py-3 text-sm text-foreground">{index + 1}</td>
                            <td className="px-4 py-3">
                              <p className="text-sm font-semibold text-foreground">
                                {item.product?.name || item.productName || 'N/A'}
                              </p>
                              {item.product?.sku && (
                                <p className="text-xs text-muted-foreground font-mono">{item.product.sku}</p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-sm text-center text-foreground">{item.quantity}</td>
                            <td className="px-4 py-3 text-sm text-right text-foreground">
                              {formatCurrency(Number(item.unitPrice || 0))}
                            </td>
                            <td className="px-4 py-3 text-sm text-right text-foreground">
                              {itemDiscount > 0 ? formatCurrency(itemDiscount) : '-'}
                            </td>
                            <td className="px-4 py-3 text-sm text-right font-semibold text-foreground">
                              {formatCurrency(itemTotal)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-muted-foreground text-center py-8">Tidak ada item</p>
              )}
            </CardContent>
          </Card>

          {/* Payment Summary */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <DollarSign className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Ringkasan Pembayaran
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <div className="flex justify-between items-center py-2 border-b border-border">
                  <span className="text-sm text-muted-foreground">Subtotal</span>
                  <span className="text-sm font-semibold text-foreground">{formatCurrency(subtotal)}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-border">
                    <span className="text-sm text-muted-foreground">Diskon</span>
                    <span className="text-sm font-semibold text-red-600 dark:text-red-400">- {formatCurrency(discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center py-2 border-b border-border">
                  <span className="text-sm text-muted-foreground">Pajak ({Number(tx.taxPercentage || 11)}%)</span>
                  <span className="text-sm font-semibold text-foreground">{formatCurrency(taxAmount)}</span>
                </div>
                {shippingCost > 0 && (
                  <div className="flex justify-between items-center py-2 border-b border-border">
                    <span className="text-sm text-muted-foreground">Ongkir</span>
                    <span className="text-sm font-semibold text-foreground">{formatCurrency(shippingCost)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center py-3 bg-primary-50 dark:bg-primary-950 rounded-lg px-4 mt-4">
                  <span className="text-base font-bold text-foreground">Total</span>
                  <span className="text-lg font-bold text-primary-600 dark:text-primary-400">{formatCurrency(total)}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column */}
        <div className="space-y-4">
          {/* Customer Info */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <User className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Customer
              </CardTitle>
            </CardHeader>
            <CardContent>
              {customer?.id ? (
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Nama</p>
                    <p className="text-sm font-semibold text-foreground">{customer.name || '--'}</p>
                  </div>
                  {customer.phone && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Telepon</p>
                      <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <Phone className="w-4 h-4 text-muted-foreground" />
                        {customer.phone}
                      </p>
                    </div>
                  )}
                  {customer.email && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Email</p>
                      <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <Mail className="w-4 h-4 text-muted-foreground" />
                        {customer.email}
                      </p>
                    </div>
                  )}
                  <Link
                    to={`/customers/${customer.id}`}
                    className="block mt-4 text-center px-4 py-2 bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400 rounded-lg hover:bg-primary-100 dark:hover:bg-primary-950 transition-colors text-sm font-medium"
                  >
                    Lihat Detail Customer
                  </Link>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Walk-in Customer</p>
              )}
            </CardContent>
          </Card>

          {/* Payment Info */}
          {payments.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <CreditCard className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                  Pembayaran
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {payments.map((payment: any, index: number) => (
                    <div key={payment.id || index} className="p-3 bg-muted/50 rounded-lg border border-border">
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-xs text-muted-foreground">Metode</span>
                        <span className="text-sm font-semibold text-foreground">
                          {payment.paymentMethod?.toUpperCase() || 'CASH'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-xs text-muted-foreground">Jumlah</span>
                        <span className="text-sm font-bold text-primary-600 dark:text-primary-400">
                          {formatCurrency(Number(payment.amount || 0))}
                        </span>
                      </div>
                      {payment.paidAt && (
                        <div className="flex justify-between items-center">
                          <span className="text-xs text-muted-foreground">Tanggal Bayar</span>
                          <span className="text-xs text-muted-foreground">{formatDate(payment.paidAt)}</span>
                        </div>
                      )}
                      {payment.status && (
                        <div className="mt-2">
                          <Badge variant={paymentStatusVariant(payment.status)}>
                            {payment.status === 'paid' ? 'Lunas' : payment.status === 'pending' ? 'Belum Bayar' : payment.status}
                          </Badge>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Pembatalan (void/cancelled transaction) — distinct from retur */}
          {(tx.status === 'void' || tx.status === 'cancelled') && (
            <Card className="border-red-200 dark:border-red-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg text-red-600 dark:text-red-400">
                  <RotateCcw className="w-5 h-5" />
                  Detail Pembatalan (Void)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="p-3 bg-red-50 dark:bg-red-950 rounded-lg border border-red-200 dark:border-red-800">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs text-muted-foreground">Status</span>
                      <span className="text-sm font-semibold text-red-600 dark:text-red-400">
                        {tx.status === 'void' ? 'Dibatalkan (Void)' : 'Dibatalkan'}
                      </span>
                    </div>
                    {tx.voidReason && (
                      <div>
                        <span className="text-xs text-muted-foreground">Alasan</span>
                        <p className="text-sm text-foreground mt-1">{tx.voidReason}</p>
                      </div>
                    )}
                    {tx.voidedAt && (
                      <div className="mt-2">
                        <span className="text-xs text-muted-foreground">Tanggal Pembatalan</span>
                        <p className="text-sm text-foreground mt-1">{formatDate(tx.voidedAt)}</p>
                      </div>
                    )}
                  </div>
                  {payments.some((p: any) => p.paymentMethod === 'deposit') && (
                    <div className="p-3 bg-blue-50 dark:bg-blue-950 rounded-lg border border-blue-200 dark:border-blue-800">
                      <p className="text-xs text-muted-foreground mb-1">Metode Refund</p>
                      <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                        Deposit (Saldo) — {formatCurrency(
                          payments
                            .filter((p: any) => p.paymentMethod === 'deposit')
                            .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0)
                        )}
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Void confirmation dialog */}
      <Dialog
        open={voidDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setVoidDialogOpen(false);
            setVoidReason('');
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Batalkan Transaksi</DialogTitle>
            <DialogDescription>
              Apakah Anda yakin ingin membatalkan transaksi{' '}
              <strong>{tx.transactionNumber}</strong>?
              {tx.isTransferOutlet === true &&
                ' Pembatalan ini juga akan membatalkan PO pembeli terkait (Transfer Outlet).'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-semibold mb-2">
                Alasan Pembatalan *
              </label>
              <Textarea
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Alasan pembatalan (wajib)..."
                rows={3}
                required
              />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setVoidDialogOpen(false);
                  setVoidReason('');
                }}
              >
                Batal
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (!voidReason.trim()) {
                    toast.error('Alasan pembatalan harus diisi');
                    return;
                  }
                  voidMutation.mutate(voidReason.trim());
                }}
                disabled={voidMutation.isPending || !voidReason.trim()}
              >
                {voidMutation.isPending ? 'Membatalkan...' : 'Ya, Batalkan'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
