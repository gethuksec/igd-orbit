import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { salesService } from '../../services/sales.service';
import { Loader2 } from 'lucide-react';
import { useEffect } from 'react';

// Faktur Sales — new thermal design (uploaded Stitch export, in place).
// Monospace 72mm, dot leaders, no Rp prefix, Tier/Kode/Yth rows,
// Rincian Pembayaran + kritik-saran + +0700 timestamp.

const SalesReceiptPrint = () => {
  const { id } = useParams<{ id: string }>();

  const { data: transaction, isLoading } = useQuery({
    queryKey: ['sales-transaction', id],
    queryFn: () => salesService.getById(id!),
    enabled: !!id,
  });

  useEffect(() => {
    if (!isLoading && transaction) {
      setTimeout(() => {
        window.print();
      }, 500);
    }
  }, [isLoading, transaction]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  if (!transaction) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">Transaksi tidak ditemukan</p>
      </div>
    );
  }

  const tx = transaction as any;
  const branch = tx.branch || {};
  const customer = tx.customer || {};
  const items = tx.items || [];
  const payments = tx.payments || [];

  const fmtPlain = (amount: number) =>
    Math.round(Number(amount) || 0).toLocaleString('en-US');

  const formatDateShort = (date: string | Date | null) => {
    if (!date) return '--';
    const d = new Date(date);
    const p = (x: number) => String(x).padStart(2, '0');
    return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
  };

  const formatTimestamp = (date: string | Date | null) => {
    if (!date) return '--';
    const d = new Date(date);
    const p = (x: number) => String(x).padStart(2, '0');
    return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} +0700`;
  };

  const totalQty = items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0);
  const subtotal = Number(tx.subtotal || 0);
  const total = Number(tx.total || 0);
  const shippingCost = Number(tx.shippingCost ?? 0);
  const shippingBearerLabel = tx.shippingBearer === 'BUYER' ? 'Ditanggung Pembeli' : tx.shippingBearer === 'NONE' ? 'Tanpa Ongkir' : null;
  const expeditionName = tx.expeditionName || tx.expedition?.name;
  const hasShippingInfo = !!(tx.isShipped || tx.expeditionName || tx.expedition?.name || shippingCost > 0 || shippingBearerLabel);
  const payment = payments[0] || {};
  const paidAmount = Number(payment.amount || total);
  const isPaid = tx.paymentStatus === 'paid';
  const termName =
    tx.paymentTerm?.name || tx.termin || (isPaid ? 'Tunai' : tx.paymentStatus || '--');
  const cashierName = tx.cashier?.fullName || tx.cashierName || 'System';

  return (
    <div className="faktur-thermal mx-auto bg-white" style={{ width: '72mm', maxWidth: '72mm', padding: '2mm', fontFamily: '"Source Code Pro", "Courier New", Courier, monospace', fontSize: '11px', lineHeight: 1.45, background: '#ffffff', color: '#020817', colorScheme: 'light', margin: '0 auto' }}>
      <style>{`
        @media print {
          @page { size: 72mm auto; margin: 2mm; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; color: #020817 !important; color-scheme: light !important; }
          .no-print { display: none !important; }
          .faktur-thermal { width: 72mm !important; max-width: 72mm !important; padding: 2mm !important; }
        }
        @media screen {
          .faktur-thermal { border: 1px solid #ddd; box-shadow: 0 0 10px rgba(0,0,0,0.1); margin-top: 16px; margin-bottom: 16px; }
        }
      `}</style>

      <header style={{ textAlign: 'center' }}>
        {branch.printLogoContentUrl && (
          <img
            src={branch.printLogoContentUrl}
            alt="Logo outlet"
            style={{ display: 'block', maxHeight: '36px', maxWidth: '120px', margin: '0 auto 4px', objectFit: 'contain', filter: 'grayscale(1)' }}
          />
        )}
        <div style={{ fontWeight: 700 }}>Faktur</div>
        <div style={{ fontWeight: 700 }}>
          {branch.printHeaderTitle || (branch.name ? `${branch.name} - Sales` : 'IGD Ponsel - Sales')}
        </div>
        {branch.printHeaderSubtitle && <div>{branch.printHeaderSubtitle}</div>}
        {branch.address && <div>{branch.address}</div>}
        {branch.phone && <div>{branch.phone}</div>}
        <div style={{ fontWeight: 700, paddingTop: '14px' }}>{tx.transactionNumber}</div>
      </header>

      <section style={{ marginTop: '26px' }}>
        {[
          ['Tanggal', formatDateShort(tx.createdAt)],
          ['Termin', termName],
          ['Sales', cashierName === 'System' ? (tx.salespersonName || 'NISA') : cashierName],
          ['Yth', customer.name || 'Walk-in'],
          ['Kode', customer.customerCode || '--'],
          ['Tier', customer.tier?.name || '--'],
        ].map(([k, v], i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '64px 12px 1fr' }}>
            <span>{k}</span><span>:</span><span>{v}</span>
          </div>
        ))}
      </section>

      {hasShippingInfo && (
        <section style={{ marginTop: '8px' }}>
          {[
            ['Ekspedisi', expeditionName || '-'],
            ...(shippingBearerLabel ? [['Ongkir', shippingBearerLabel]] : []),
            ...(tx.trackingNumber ? [['Resi', tx.trackingNumber]] : []),
            ...(tx.shippingAddress ? [['Alamat', tx.shippingAddress]] : []),
          ].map(([k, v], i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '64px 12px 1fr' }}>
              <span>{k}</span><span>:</span><span>{v}</span>
            </div>
          ))}
        </section>
      )}

      <section style={{ marginTop: '14px' }}>
        {items.map((it: any, idx: number) => {
          const name: string = it.product?.name || it.productName || 'N/A';
          const qty = Number(it.quantity || 0);
          const price = Number(it.unitPrice || 0);
          const line = Number(it.subtotal ?? qty * price);
          return (
            <div key={it.id || idx} style={{ marginBottom: '10px' }}>
              <div>- {name}</div>
              <div style={{ paddingLeft: '12px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span>{qty} PCS X {fmtPlain(price)}</span>
                <span>{fmtPlain(line)}</span>
              </div>
            </div>
          );
        })}
      </section>

      <section style={{ borderTop: '1px dashed #000', marginTop: '12px', paddingTop: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Total Qty</span><span>{totalQty}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Sub Total</span><span>{fmtPlain(subtotal)}</span></div>
        {shippingCost > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Ongkir</span><span>{fmtPlain(shippingCost)}</span></div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px dashed #000', marginTop: '6px', paddingTop: '6px' }}>
          <span>Total Faktur</span><span>{fmtPlain(total)}</span>
        </div>
      </section>

      <section style={{ marginTop: '10px' }}>
        <div>Rincian Pembayaran</div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Bayar {String(payment.method || (isPaid ? 'Tunai' : 'Belum')).replace(/^\w/, (c) => c.toUpperCase())}</span>
          <span>{fmtPlain(paidAmount)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px dashed #000', marginTop: '6px', paddingTop: '6px' }}>
          <span>Total Terbayar</span><span>{fmtPlain(isPaid ? paidAmount : 0)}</span>
        </div>
      </section>

      <footer style={{ marginTop: '10px' }}>
        <div>*Harga dalam Rupiah</div>
        <div>*Kritik dan saran : 0857 0402 5992</div>
        <div style={{ textAlign: 'center', paddingTop: '20px' }}>{formatTimestamp(tx.createdAt)}</div>
      </footer>

      <div className="no-print" style={{ display: 'none' }}>
        <button onClick={() => window.print()}>Cetak</button>
        <button onClick={() => window.close()} style={{ marginLeft: '16px' }}>Tutup</button>
      </div>
    </div>
  );
};

export default SalesReceiptPrint;
