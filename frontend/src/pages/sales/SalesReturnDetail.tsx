import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Loader2, Printer } from 'lucide-react';
import { BreadcrumbHeader, StatusDot } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { salesService } from '@/services/sales.service';
import { formatCurrency, formatDate } from '@/utils/format';

const SETTLEMENT: Record<string, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' | 'info' }> = {
  cash: { label: 'Tunai / Refund', tone: 'ok' },
  deposit: { label: 'Deposit Pelanggan', tone: 'info' },
  exchange: { label: 'Tukar Barang', tone: 'warn' },
  credit: { label: 'Kredit / AR', tone: 'off' },
};

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID').format(n);

export default function SalesReturnDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data: ret, isLoading, error } = useQuery({
    queryKey: ['sales-return', id],
    queryFn: () => salesService.getReturnById(id!),
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400 dark:text-gray-500" />
      </div>
    );
  }

  if (error || !ret) {
    return (
      <div className="space-y-6">
        <BreadcrumbHeader title="Detail Retur Penjualan" />
        <Card>
          <CardContent className="py-12 text-center text-gray-500 dark:text-gray-400">
            Retur tidak ditemukan.
            <div className="mt-4">
              <Button variant="outline" onClick={() => navigate('/sales/returns')}>
                Kembali ke daftar
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const retAny = ret as any;
  const items = ret.items || [];
  const settlement = SETTLEMENT[ret.settlementType] || {
    label: ret.settlementType || '-',
    tone: 'off' as const,
  };
  const isManual = ret.mode === 'manual' || (!ret.mode && !ret.transactionId);
  const transactionId = ret.transactionId || ret.transaction?.id;
  const transactionNumber = ret.transaction?.transactionNumber;

  const subtotal = Number(ret.subtotal ?? 0);
  const shippingRefund = Number(ret.shippingRefund ?? 0);
  const discountAdjustment = Number(ret.discountAdjustment ?? 0);
  const roundingAdjustment = Number(ret.roundingAdjustment ?? 0);
  const computedTotal = subtotal + shippingRefund - discountAdjustment + roundingAdjustment;
  const totalReturn = Number(ret.refundAmount ?? computedTotal);
  const creditReturn = Number(ret.creditReturnAmount ?? 0);
  const cashReturn = Number(ret.cashReturnAmount ?? 0);
  const coaLabel = ret.coa ? `${ret.coa.code} — ${ret.coa.name}` : '-';
  const salesName = ret.salesPerson?.fullName || retAny.salesPersonName || '-';
  const processedBy =
    ret.processedByUser?.fullName ||
    ret.processedBy?.fullName ||
    retAny.processedByName ||
    (typeof ret.processedBy === 'string' ? ret.processedBy : '-');
  const reasonTitle = ret.reasonCategory || ret.reason || '-';
  const proofPath =
    retAny.paymentProofUrl || retAny.paymentProofContentUrl || ret.paymentProofPath || '';
  const proofIsImage = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(proofPath);

  const journalEntries: any[] = [
    ...(Array.isArray(retAny.journalEntries) ? retAny.journalEntries : []),
    ...(retAny.journalEntry ? [retAny.journalEntry] : []),
  ];
  const journalLines = journalEntries.flatMap((entry: any, entryIndex: number) => {
    const entryLines = Array.isArray(entry?.lines)
      ? entry.lines
      : Array.isArray(entry?.journalEntryLines)
        ? entry.journalEntryLines
        : [];
    return entryLines.map((line: any, lineIndex: number) => {
      const account = line.account ?? line.chartOfAccount ?? line.coa;
      const accountLabel = account
        ? `${account.code || ''}${account.code && account.name ? ' — ' : ''}${account.name || ''}`
        : line.accountCode
          ? `${line.accountCode}${line.accountName ? ` — ${line.accountName}` : ''}`
          : '-';
      return {
        key: `${entry?.id || entryIndex}-${line?.id || lineIndex}`,
        entryNumber: entry?.entryNumber || entry?.number || '-',
        entryDate: entry?.entryDate || entry?.createdAt,
        account: accountLabel,
        description: line.lineDescription || line.description || entry?.description || '',
        debit: Number(line.debitAmount ?? line.debit ?? 0),
        credit: Number(line.creditAmount ?? line.credit ?? 0),
      };
    });
  });

  const stockMovements: any[] = Array.isArray(ret.stockMovements)
    ? ret.stockMovements
    : Array.isArray(retAny.movements)
      ? retAny.movements
      : retAny.stockMovement
        ? [retAny.stockMovement]
        : [];
  const depositRows: any[] = Array.isArray(ret.customerDeposits)
    ? ret.customerDeposits
    : Array.isArray(retAny.deposits)
      ? retAny.deposits
      : Array.isArray(retAny.customerDeposit)
        ? retAny.customerDeposit
        : [];
  const itemByProduct = new Map(items.map((item) => [item.productId, item]));

  return (
    <div className="space-y-4">
      <BreadcrumbHeader title={ret.returnNumber}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{isManual ? 'Tanpa Faktur' : 'Dari Faktur'}</Badge>
          <StatusDot tone={settlement.tone}>{settlement.label}</StatusDot>
          {transactionId && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/sales/transactions/${transactionId}`}>
                Faktur {transactionNumber || ''}
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Cetak
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/sales/returns')}>
            <ArrowLeft className="h-4 w-4" />
            Kembali
          </Button>
        </div>
      </BreadcrumbHeader>

      <Tabs defaultValue="data-transaksi" className="space-y-3">
        <TabsList>
          <TabsTrigger value="data-transaksi">Data Transaksi</TabsTrigger>
          <TabsTrigger value="rincian-transaksi">Rincian Transaksi</TabsTrigger>
        </TabsList>

        <TabsContent value="data-transaksi" className="space-y-4">
          <Card>
            <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Pelanggan
                </div>
                <div className="mt-1 font-semibold">{ret.customer?.name || '-'}</div>
                {ret.customer?.customerCode && (
                  <div className="text-xs text-muted-foreground">{ret.customer.customerCode}</div>
                )}
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Outlet &amp; Gudang
                </div>
                <div className="mt-1 font-semibold">{ret.branch?.name || '-'}</div>
                <div className="text-xs text-muted-foreground">
                  Tujuan: {ret.warehouse?.name || '-'}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Alasan &amp; Tanggal
                </div>
                <div className="mt-1 font-semibold">{reasonTitle}</div>
                {ret.reasonCategory && ret.reason && ret.reason !== ret.reasonCategory && (
                  <div className="text-xs text-muted-foreground">{ret.reason}</div>
                )}
                <div className="text-xs text-muted-foreground">
                  {formatDate(ret.returnDate || ret.createdAt || new Date())}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Pelaksana &amp; Sales
                </div>
                <div className="mt-1 font-semibold">{processedBy}</div>
                <div className="text-xs text-muted-foreground">Sales: {salesName}</div>
                {ret.isConsignment && (
                  <Badge variant="secondary" className="mt-1">
                    Konsinyasi
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Daftar Barang</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Harga</TableHead>
                    <TableHead className="text-right">Diskon</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                        Tidak ada barang.
                      </TableCell>
                    </TableRow>
                  ) : (
                    items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">
                            {item.productName || item.product?.name || item.productId}
                          </div>
                          {(item.productSku || item.product?.sku) && (
                            <div className="text-xs text-muted-foreground">
                              {item.productSku || item.product?.sku}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtQty(Number(item.quantity || 0))}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrency(Number(item.unitPrice || 0))}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrency(Number(item.discount || 0))}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {formatCurrency(Number(item.subtotal || 0))}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Ringkasan Nilai</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums">{formatCurrency(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Beban Angkut</span>
                  <span className="tabular-nums">{formatCurrency(shippingRefund)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Potongan</span>
                  <span className="tabular-nums">{formatCurrency(discountAdjustment)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pembulatan</span>
                  <span className="tabular-nums">{formatCurrency(roundingAdjustment)}</span>
                </div>
                <div className="flex justify-between border-t pt-2 text-base font-bold">
                  <span>Total Retur</span>
                  <span className="tabular-nums">{formatCurrency(totalReturn)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Retur Kredit</span>
                  <span className="tabular-nums">{formatCurrency(creditReturn)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Retur Tunai</span>
                  <span className="tabular-nums">{formatCurrency(cashReturn)}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Penyelesaian</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Penyelesaian</span>
                  <span>{settlement.label}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Akun CoA</span>
                  <span className="text-right">{coaLabel}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Metode Refund</span>
                  <span>{ret.refundMethod || '-'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">No. Transaksi</span>
                  <span>{ret.referenceNumber || '-'}</span>
                </div>
                {ret.notes && (
                  <div>
                    <div className="text-muted-foreground">Keterangan</div>
                    <div className="mt-0.5">{ret.notes}</div>
                  </div>
                )}
                {proofPath && (
                  <div className="border-t pt-2">
                    <div className="mb-1.5 text-muted-foreground">Bukti Pembayaran</div>
                    <a
                      href={proofPath}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Lihat Bukti Pembayaran
                    </a>
                    {proofIsImage && (
                      <a href={proofPath} target="_blank" rel="noreferrer" className="mt-2 block">
                        <img
                          src={proofPath}
                          alt="Bukti Pembayaran"
                          className="max-h-48 rounded-md border"
                        />
                      </a>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="rincian-transaksi" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Jurnal Terkait</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No. Jurnal</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Akun</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead className="text-right">Debit</TableHead>
                    <TableHead className="text-right">Kredit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {journalLines.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                        Belum ada jurnal terkait.
                      </TableCell>
                    </TableRow>
                  ) : (
                    journalLines.map((line) => (
                      <TableRow key={line.key}>
                        <TableCell className="font-medium">{line.entryNumber}</TableCell>
                        <TableCell>
                          {line.entryDate ? formatDate(line.entryDate) : '-'}
                        </TableCell>
                        <TableCell>{line.account}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {line.description || '-'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {line.debit > 0 ? formatCurrency(line.debit) : '-'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {line.credit > 0 ? formatCurrency(line.credit) : '-'}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Pergerakan Stok</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead>Gudang</TableHead>
                    <TableHead className="text-right">Perubahan Qty</TableHead>
                    <TableHead className="text-right">Unit Cost</TableHead>
                    <TableHead>Tanggal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockMovements.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                        Belum ada pergerakan stok.
                      </TableCell>
                    </TableRow>
                  ) : (
                    stockMovements.map((movement: any, index: number) => {
                      const productName =
                        movement.productName ||
                        movement.product?.name ||
                        itemByProduct.get(movement.productId)?.productName ||
                        movement.productId ||
                        '-';
                      const warehouseName =
                        movement.warehouse?.name ||
                        movement.warehouseName ||
                        ret.warehouse?.name ||
                        '-';
                      const qtyChange = Number(movement.quantityChange ?? 0);
                      const unitCost = Number(movement.unitCost ?? 0);
                      return (
                        <TableRow key={movement.id || index}>
                          <TableCell className="font-medium">{productName}</TableCell>
                          <TableCell>{warehouseName}</TableCell>
                          <TableCell
                            className={`text-right tabular-nums ${
                              qtyChange < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-green-600 dark:text-green-400'
                            }`}
                          >
                            {qtyChange > 0 ? '+' : ''}
                            {fmtQty(qtyChange)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {unitCost > 0 ? formatCurrency(unitCost) : '-'}
                          </TableCell>
                          <TableCell>
                            {movement.createdAt ? formatDate(movement.createdAt) : '-'}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {depositRows.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Deposit Pelanggan</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tanggal</TableHead>
                      <TableHead>Tipe</TableHead>
                      <TableHead className="text-right">Jumlah</TableHead>
                      <TableHead>Keterangan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {depositRows.map((deposit: any, index: number) => (
                      <TableRow key={deposit.id || index}>
                        <TableCell>
                          {deposit.createdAt ? formatDate(deposit.createdAt) : '-'}
                        </TableCell>
                        <TableCell>{deposit.type || '-'}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrency(Number(deposit.amount ?? 0))}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {deposit.notes || '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
