import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import { serviceOrdersService } from '../../services/service-orders.service';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

// Faktur Tanda Terima Service — new design (uploaded Stitch export, in place).
// Header + terms from branch/outlet settings (defaults = IGD Ponsel fallbacks).
// QR = raw short tracking link /s/:serviceNumber (token gate = IGDERP-226 follow-up).

// Design-exact terms text (verbatim incl. source quirks: MENGGUBAH, PEMAKI).
const SERVICE_TERMS = [
  'PELANGGAN TELAH MELAKUKAN PENGECEKAN FUNGSI UNIT DENGAN SEKSAMA DAN MENYETUJUI KONDISI UNIT YANG DITERIMA',
  'KERUSAKAN DI LUAR PERBAIKAN YANG TELAH DISEPAKATI TIDAK DAPAT DI KLAIM',
  'SYARAT DAN KETENTUAN GARANSI DAN PENGAMBILAN SESUAI YANG TELAH TERCANTUM DIBAWAH',
];
const SR_PROGRESS_MILESTONES: Array<{ status: string; label: string }> = [
  { status: 'pending', label: 'Receive' },
  { status: 'diagnosed', label: 'Diagnose' },
  { status: 'in-progress', label: 'In Progress' },
  { status: 'qc', label: 'QC' },
  { status: 'ready', label: 'Ready' },
  { status: 'done', label: 'Done' },
];

const WARRANTY_TERMS: Array<string | { tail: string; sub: string[] }> = [
  'NOTA INI WAJIB DIBAWA SAAT PENGAMBILAN BARANG YANG DIPERBAIKI, PENGAMBILAN TANPA NOTA TIDAK DAPAT KAMI LAYANI',
  'PEMBAYARAN BIAYA SERVICE HARUS TUNAI (CASH, TRANSFER BANK, QRIS)',
  'BARANG YANG DI-SERVICE BILA TERNYATA BERTAMBAH JENIS KERUSAKAN DILUAR KESEPAKATAN AWAL AKAN DIKENAKAN BIAYA TAMBAHAN',
  'KAMI TIDAK BERTANGGUNGJAWAB ATAS KEHILANGAN DATA CUSTOMER UNTUK SEMUA KERUSAKAN SOFTWARE',
  'BARANG YANG SUDAH DIKONFIRMASI DAN TIDAK DIAMBIL SELAMA 1 BULAN (30 HARI), DILUAR TANGGUNGJAWAB KAMI',
  'KAMI TIDAK MELAYANI SERVICE ATAS BARANG DARI HASIL TINDAK PIDANA',
  {
    tail: 'GARANSI TIDAK BERLAKU JIKA:',
    sub: [
      'MENGGUBAH ISI NOTA',
      'SEGEL GARANSI HILANG ATAU RUSAK',
      'JATUH ATAU TERBENTUR BENDA KERAS',
      'KESALAHAN PEMAKAI YANG TIDAK SEMESTINYA',
      'KENA AIR ATAU TERBAKAR',
      'GARANSI PERGANTIAN LCD ATAU TOUCHSCREEN TIDAK BERLAKU APABILA: JATUH, PECAH, RETAK, KENA AIR, KORSLETING (KESALAHAN PENGGUNA)',
    ],
  },
];

const ServiceOrderPrint = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const type = searchParams.get('type') || 'quotation'; // 'quotation' or 'invoice'

  const { data: serviceOrder, isLoading } = useQuery({
    queryKey: ['service-order', id],
    queryFn: () => serviceOrdersService.getById(id!),
    enabled: !!id,
  });

  const posId = searchParams.get('pos');
  const { data: posTxn = null } = useQuery({
    queryKey: ['service-order-print-pos', posId, id],
    queryFn: async () => {
      if (!posId) return null;
      const res = await fetch(`/api/v1/sales/transactions/${posId}`, {
        headers: { Authorization: 'Bearer ' + localStorage.getItem('access_token') },
      });
      if (!res.ok) return null;
      const json = await res.json();
      return Array.isArray(json) ? json[0] || null : json.data || json;
    },
    enabled: !!posId,
  });

  useEffect(() => {
    if (!isLoading && serviceOrder) {
      setTimeout(() => {
        window.print();
      }, 500);
    }
  }, [isLoading, serviceOrder]);

  const trackUrl = (serviceOrder as any)?.serviceNumber
    ? `${window.location.origin}/s/${(serviceOrder as any).serviceNumber}`
    : '';
  const [trackQrSvg, setTrackQrSvg] = useState('');
  useEffect(() => {
    if (!trackUrl) {
      setTrackQrSvg('');
      return;
    }
    QRCode.toString(trackUrl, { type: 'svg', margin: 1, width: 120 })
      .then(setTrackQrSvg)
      .catch(() => setTrackQrSvg(''));
  }, [trackUrl]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  if (!serviceOrder) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">Service order tidak ditemukan</p>
      </div>
    );
  }

  const order = serviceOrder as any;
  const branch = order.branch || {};
  const customer = order.customer || {};
  const storeName = branch.printHeaderTitle || branch.name || 'IGD PONSEL';
  const storeSubtitle = branch.printHeaderSubtitle || 'by: IGD Service Center';
  const storeLogo = branch.printLogoContentUrl || '/logo/igd-group.png';
  const storeAddress = branch.address || '';
  const storePhone = branch.phone || '0853 66688 345';
  const posBranch = (posTxn as any)?.branch || branch;
  const posStoreName = posBranch.printHeaderTitle || posBranch.name || storeName;
  const posStoreSubtitle = posBranch.printHeaderSubtitle || '';
  const posStoreLogo = posBranch.printLogoContentUrl || '';
  const posStoreAddress = posBranch.address || storeAddress;

  const parentOrder = order.parentServiceOrder || null;
  const sourceReturn = Array.isArray(order.reServiceOrders)
    ? order.reServiceOrders[0] || null
    : order.reServiceOrders || null;
  const isFollowUpComplaint = Boolean(
    order.parentServiceOrderId || parentOrder || sourceReturn,
  );

  const formatDateShort = (date: string | Date | null) => {
    if (!date) return '--';
    const d = new Date(date);
    const p = (x: number) => String(x).padStart(2, '0');
    return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
  };

  const getPreviousMilestoneDate = (status: string): string => {
    const history = Array.isArray(parentOrder?.statusHistory)
      ? parentOrder.statusHistory.filter(
          (entry: any) => String(entry?.status || '').toLowerCase() === status,
        )
      : [];
    if (history.length > 0) {
      const sorted = [...history].sort(
        (a: any, b: any) =>
          new Date(a?.createdAt || 0).getTime() -
          new Date(b?.createdAt || 0).getTime(),
      );
      if (sorted[0]?.createdAt) return formatDateShort(sorted[0].createdAt);
    }
    if (status === 'done' && parentOrder?.completedAt) {
      return formatDateShort(parentOrder.completedAt);
    }
    return '--';
  };

  // New-format financials (no Pajak): Jasa / Spare Part / Ongkir / Potongan / Faktur / UM / QRIS / Terbayar.
  const fmtNum = (n: number) =>
    Math.round(Number(n) || 0).toLocaleString('en-US');
  const laborCost = Number(order.laborCost ?? order.quotedPrice ?? 0);
  const partsCost = Number(order.partsCost || 0);
  const shippingCost = 0; // no source field yet — stays 0 until mapped
  const discountAmount = Number(order.discountAmount || 0);
  const totalFaktur = laborCost + partsCost + shippingCost - discountAmount;
  const uangMuka = Number(order.downPayment || 0);
  const qrisPaid = 0; // split from payments comes with the payment-method mapping
  const totalTerbayar =
    order.paymentStatus === 'paid' ? totalFaktur : uangMuka + qrisPaid;

  // Data Servis rows: layanan rows, fallback to single legacy row.
  const layananRows: any[] = Array.isArray(order.layanan) ? order.layanan : [];
  const unitWithColor = order.deviceColor
    ? `${order.deviceUnit || '--'} (${order.deviceColor})`
    : order.deviceUnit || '--';
  const servisRows =
    layananRows.length > 0
      ? layananRows.map((r: any) => ({
          unit: unitWithColor,
          sn: order.deviceSerial || order.deviceSerialNumber || '--',
          kerusakan: r.notes || order.complaint || '--',
          tindakan: r.name || '--',
          garansi: `${Number(r.warrantyDays ?? order.warrantyDays ?? 30)} Hari`,
          biaya: Number(r.estimatedCost || 0),
        }))
      : [
          {
            unit: unitWithColor,
            sn: order.deviceSerial || order.deviceSerialNumber || '--',
            kerusakan: order.complaint || order.issueDescription || '--',
            tindakan: order.serviceType?.name || '--',
            garansi: `${Number(order.warrantyDays ?? 30)} Hari`,
            biaya: Number(order.estimatedCost ?? laborCost),
          },
        ];
  const servisTotal = servisRows.reduce((s, r) => s + Number(r.biaya || 0), 0);

  // Kelengkapan: completenessItems JSONB [{checkpointId, name, checked, status, conditionNote}].
  // Legacy items without status fall back to checked boolean.
  const compItems: any[] = Array.isArray(order.completenessItems)
    ? order.completenessItems
    : Array.isArray(order.accessoriesIncluded)
      ? order.accessoriesIncluded.map((n: any) => ({
          name: typeof n === 'string' ? n : (n?.name ?? String(n)),
          checked: true,
        }))
      : [];
  const compStatus = (item: any): 'ok' | 'issue' | 'unchecked' => {
    if (item?.status === 'ok' || item?.status === 'issue' || item?.status === 'unchecked') {
      return item.status;
    }
    return item?.checked === true ? 'ok' : 'unchecked';
  };
  const okCount = compItems.filter((c) => compStatus(c) === 'ok').length;
  const issueCount = compItems.filter((c) => compStatus(c) === 'issue').length;
  const compTotal = compItems.length;
  const leftComp = compItems.slice(0, Math.ceil(compItems.length / 2));
  const rightComp = compItems.slice(Math.ceil(compItems.length / 2));

  const keterangan: string =
    order.customerNotes || order.internalNotes || order.deviceCondition || '--';

  return (
    <>
    <div className="faktur-svc mx-auto bg-white" style={{ width: '700px', maxWidth: '100%', padding: '20px 24px 60px', fontFamily: 'Roboto, Arial, Helvetica, sans-serif', color: '#020817', colorScheme: 'light', fontSize: '12px' }}>
      <style>{`
        @media print {
          @page { size: A4; margin: 8mm; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          html, body { margin: 0 !important; padding: 0 !important; background: white !important; color-scheme: light !important; color: #020817 !important; }
          .no-print { display: none !important; }
          .faktur-svc { width: auto !important; max-width: none !important; padding: 0 !important; color-scheme: light !important; color: #020817 !important; }
        }
        @media screen {
          .faktur-svc { border: 1px solid #ddd; box-shadow: 0 0 10px rgba(0,0,0,0.1); color-scheme: light !important; color: #020817 !important; }
        }
        .faktur-terms { font-size: 8px; line-height: 1.35; }
        .faktur-terms h4 { font-size: 9px; }
        .faktur-terms h5 { font-size: 8.5px; }
      `}</style>

      {/* Header: store left, system logo center, title right */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ fontSize: '11px', lineHeight: 1.55 }}>
          <div style={{ fontSize: '12px', fontWeight: 700 }}>{storeName} | {storeSubtitle}</div>
          <div>{storeAddress}</div>
          <div>Telp. {storePhone}</div>
        </div>
        <div style={{ textAlign: 'center', lineHeight: 1 }}>
          <img src={storeLogo} alt="IGD Group" style={{ height: '44px', width: 'auto', objectFit: 'contain' }} />
          <div style={{ fontSize: '10px', color: '#64748B' }}>{storeSubtitle}</div>
        </div>
        <div
          style={{
            textAlign: 'right',
            fontSize: isFollowUpComplaint ? '17px' : '22px',
            fontWeight: 700,
            lineHeight: 1.2,
            maxWidth: '260px',
          }}
        >
          {isFollowUpComplaint ? (
            <>
              FAKTUR SR{' '}
              <br />
              LANJUTAN — KOMPLAIN
            </>
          ) : (
            <>
              Tanda Terima
              <br />
              Service
            </>
          )}
        </div>
      </header>
      <hr style={{ border: 0, borderTop: '1px solid #E2E8F0', margin: '12px 0' }} />

      {/* Transaksi + Pemilik + QR */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div style={{ flex: 1, border: '1px solid #D1D5DB', borderRadius: '2px', padding: '12px 18px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
          <div>
            <h2 style={{ textAlign: 'center', fontSize: '11px', marginBottom: '6px' }}>Data Transaksi</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '88px 12px 1fr', fontSize: '11px', lineHeight: 1.9 }}>
              <span style={{ fontWeight: 600 }}>Kode</span><span>:</span><span>{order.serviceNumber}</span>
              <span style={{ fontWeight: 600 }}>No. Faktur</span><span>:</span><span>{order.invoiceNumber || '--'}</span>
              <span style={{ fontWeight: 600 }}>Tgl. Terima</span><span>:</span><span>{formatDateShort(order.receivedDate || order.createdAt)}</span>
              <span style={{ fontWeight: 600 }}>Est. Selesai</span><span>:</span><span>{formatDateShort(order.promisedDate || order.slaDueDate)}</span>
            </div>
          </div>
          <div>
            <h2 style={{ textAlign: 'center', fontSize: '11px', marginBottom: '6px' }}>Data Pemilik</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '108px 12px 1fr', fontSize: '11px', lineHeight: 1.9 }}>
              <span style={{ fontWeight: 600 }}>Nama</span><span>:</span><span>{order.customerName || customer.name || 'Walk-in'}</span>
              <span style={{ fontWeight: 600 }}>No. Telepon / HP</span><span>:</span><span>{order.customerPhone || customer.phone || '--'}</span>
              <span style={{ fontWeight: 600 }}>Alamat</span><span>:</span><span>{order.customerSubdistrict || customer.address || '--'}</span>
            </div>
          </div>
        </div>
        <div style={{ flexShrink: 0 }}>
          {trackQrSvg ? (
            <div style={{ width: '96px', height: '96px' }} dangerouslySetInnerHTML={{ __html: trackQrSvg }} />
          ) : (
            <div style={{ width: '96px', height: '96px', border: '2px dashed #94a3b8' }} />
          )}
        </div>
      </div>

      {isFollowUpComplaint && (
        <>
          <div
            style={{
              border: '1px solid #D1D5DB',
              borderRadius: '4px',
              padding: '10px 12px',
              marginTop: '12px',
              fontSize: '11px',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '4px 20px',
            }}
          >
            <div>
              <b>SR Sebelumnya:</b>{' '}
              {parentOrder?.serviceNumber || order.parentServiceOrder?.serviceNumber || '--'}
            </div>
            <div>
              <b>Invoice Sebelumnya:</b>{' '}
              {parentOrder?.invoiceNumber || order.parentServiceOrder?.invoiceNumber || '--'}
            </div>
            <div>
              <b>No. Retur:</b> {sourceReturn?.returnNumber || '--'}
            </div>
            <div>
              <b>Tanggal Retur:</b>{' '}
              {formatDateShort(sourceReturn?.resolvedAt || null)}
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <b>Keluhan:</b>{' '}
              {sourceReturn?.customerComplaint || order.complaint || '--'}
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <b>Penyelesaian:</b> {sourceReturn?.resolution || '--'}
            </div>
          </div>

          <div
            style={{
              border: '1px solid #E2E8F0',
              borderRadius: '8px',
              padding: '10px 12px',
              marginTop: '10px',
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '6px' }}>
              Progres SR Sebelumnya
              {parentOrder?.serviceNumber ? ` (${parentOrder.serviceNumber})` : ''}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(6, 1fr)',
                gap: '6px',
                fontSize: '10px',
              }}
            >
              {SR_PROGRESS_MILESTONES.map((milestone) => (
                <div key={milestone.status}>
                  <div style={{ fontWeight: 600 }}>{milestone.label}</div>
                  <div>{getPreviousMilestoneDate(milestone.status)}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Data Servis */}
      <h2 style={{ textAlign: 'center', fontSize: '11px', margin: '14px 0 6px' }}>Data Servis</h2>
      <div style={{ borderTop: '1px solid #D1D5DB', borderBottom: '1px solid #D1D5DB' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
          <thead>
            <tr style={{ background: '#F1F5F9', borderBottom: '1px solid #E2E8F0' }}>
              <th style={{ padding: '7px 10px', textAlign: 'left', width: '36px' }}>No</th>
              <th style={{ padding: '7px 10px', textAlign: 'left' }}>Tipe Unit</th>
              <th style={{ padding: '7px 10px', textAlign: 'left' }}>SN</th>
              <th style={{ padding: '7px 10px', textAlign: 'left' }}>Vonis</th>
              <th style={{ padding: '7px 10px', textAlign: 'left' }}>Tindakan</th>
              <th style={{ padding: '7px 10px', textAlign: 'left' }}>Garansi</th>
              <th style={{ padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>Estimasi Biaya</th>
            </tr>
          </thead>
          <tbody>
            {servisRows.map((r, i) => (
              <tr key={i}>
                <td style={{ padding: '7px 10px' }}>{i + 1}</td>
                <td style={{ padding: '7px 10px' }}>{r.unit}</td>
                <td style={{ padding: '7px 10px' }}>{r.sn}</td>
                <td style={{ padding: '7px 10px' }}>{r.kerusakan}</td>
                <td style={{ padding: '7px 10px' }}>{r.tindakan}</td>
                <td style={{ padding: '7px 10px' }}>{r.garansi}</td>
                <td style={{ padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>Rp {fmtNum(r.biaya)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {type === 'quotation' && servisTotal !== totalFaktur && (
        <div style={{ fontSize: '10px', color: '#64748B', textAlign: 'right', marginTop: '4px' }}>
          Estimasi baris: Rp {fmtNum(servisTotal)}
        </div>
      )}

      {/* Kelengkapan */}
      <div style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '12px 14px', marginTop: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <span style={{ width: '24px', height: '24px', borderRadius: '6px', background: '#0C875E', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', fontWeight: 700 }}>✓</span>
          <b style={{ fontSize: '13px' }}>Kelengkapan</b>
          <span style={{ fontSize: '11px', color: '#64748B' }}>
            ({okCount}/{compTotal} baik{issueCount > 0 ? `, ${issueCount} bermasalah` : ''})
          </span>
        </div>
        {compTotal > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 32px' }}>
            {[leftComp, rightComp].map((col, ci) => (
              <div key={ci}>
                {col.map((c: any, i: number) => {
                  const status = compStatus(c);
                  const itemColor = status === 'unchecked' ? '#64748B' : '#111827';
                  const noteColor = status === 'issue' ? '#DC2626' : '#64748B';
                  return (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', padding: '3px 0', color: itemColor }}>
                      <span style={{
                        width: '14px',
                        height: '14px',
                        borderRadius: '50%',
                        border: `1.5px solid ${status === 'ok' ? '#0C875E' : status === 'issue' ? '#DC2626' : '#CBD5E1'}`,
                        background: status === 'issue' ? '#DC2626' : 'transparent',
                        color: status === 'issue' ? '#fff' : '#0C875E',
                        fontSize: '10px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}>
                        {status === 'ok' ? '✓' : status === 'issue' ? '✗' : ' '}
                      </span>
                      <span>{c.name}{c.conditionNote ? <span style={{ color: noteColor }}> — {c.conditionNote}</span> : null}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: '11px', color: '#64748B' }}>Tidak ada data kelengkapan</div>
        )}
      </div>

      {/* Keterangan */}
      <div style={{ border: '1px solid #D1D5DB', borderRadius: '2px', overflow: 'hidden', marginTop: '14px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
          <thead>
            <tr style={{ background: '#F1F5F9', borderBottom: '1px solid #E2E8F0' }}>
              <th style={{ padding: '7px 10px', textAlign: 'left', width: '36px' }}>No</th>
              <th style={{ padding: '7px 10px', textAlign: 'left' }}>Keterangan</th>
            </tr>
          </thead>
          <tbody>
            <tr><td style={{ padding: '7px 10px' }}>1</td><td style={{ padding: '7px 10px' }}>{keterangan}</td></tr>
          </tbody>
        </table>
      </div>

      {/* Terms + financials */}
      <div style={{ display: 'flex', gap: '24px', marginTop: '14px' }}>
        <div className="faktur-terms" style={{ flex: 1.15, fontSize: '8px', lineHeight: 1.35 }}>
          <h4 style={{ fontSize: '9px', marginBottom: '4px' }}>Syarat Ketentuan Service</h4>
          <ul style={{ margin: '0 0 10px 14px' }}>
            {SERVICE_TERMS.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
          <h5 style={{ fontSize: '8.5px', margin: '8px 0 4px' }}>SYARAT DAN KETENTUAN GARANSI DAN PENGAMBILAN :</h5>
          <ol style={{ marginLeft: '14px' }}>
            {WARRANTY_TERMS.map((t, i) =>
              typeof t === 'string' ? (
                <li key={i} style={i === 4 ? { color: '#DC2626', fontWeight: 700 } : undefined}>{t}</li>
              ) : (
                <li key={i}>GARANSI TIDAK BERLAKU JIKA:
                  <ol style={{ listStyleType: 'lower-alpha', marginLeft: '14px' }}>
                    {t.sub.map((s, j) => (
                      <li key={j} style={j === 5 ? { color: '#DC2626', fontWeight: 700 } : undefined}>{s}</li>
                    ))}
                  </ol>
                </li>
              ),
            )}
          </ol>
        </div>
        <div style={{ flex: 0.85, fontSize: '11px' }}>
          {[
            { l: 'Total Jasa', v: `Rp ${fmtNum(laborCost)}`, b: true },
            { l: 'Total Spare Part', v: `Rp ${fmtNum(partsCost)}`, b: true },
            { l: 'Ongkos Kirim', v: `Rp ${fmtNum(shippingCost)}` },
            { l: 'Potongan', v: `(Rp ${fmtNum(discountAmount)})` },
          ].map((r, i) => (
            <div key={i} style={{ display: 'flex', padding: '2px 0', fontWeight: r.b ? 700 : undefined }}>
              <div style={{ flex: 1 }}>{r.l}</div><div style={{ width: '12px', textAlign: 'center' }}>:</div>
              <div style={{ width: '100px', textAlign: 'right' }}>{r.v}</div>
            </div>
          ))}
          <div style={{ display: 'flex', padding: '2px 0', fontWeight: 700, fontSize: '13px', borderTop: '1px solid #D1D5DB', marginTop: '5px', paddingTop: '5px' }}>
            <div style={{ flex: 1 }}>Total Faktur</div><div style={{ width: '12px', textAlign: 'center' }}>:</div>
            <div style={{ width: '100px', textAlign: 'right' }}>Rp {fmtNum(totalFaktur)}</div>
          </div>
          {[
            { l: 'Uang Muka', v: `Rp ${fmtNum(uangMuka)}` },
            { l: 'QRIS', v: `Rp ${fmtNum(qrisPaid)}` },
            { l: 'Total Terbayar', v: `Rp ${fmtNum(totalTerbayar)}` },
          ].map((r, i) => (
            <div key={i} style={{ display: 'flex', padding: '2px 0' }}>
              <div style={{ flex: 1 }}>{r.l}</div><div style={{ width: '12px', textAlign: 'center' }}>:</div>
              <div style={{ width: '100px', textAlign: 'right' }}>{r.v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Signatures */}
      <div style={{ display: 'flex', marginTop: '48px', fontSize: '11px' }}>
        <div style={{ width: '150px' }}>Customer<div style={{ height: '48px' }} />(                    )</div>
        <div style={{ width: '150px' }}>CS<div style={{ height: '48px' }} />(                    )</div>
        <div style={{ width: '150px', marginLeft: 'auto' }}>TC<div style={{ height: '48px' }} />(                    )</div>
      </div>

      <div className="no-print" style={{ display: 'none' }}>
        <button onClick={() => window.print()}>Cetak</button>
        <button onClick={() => window.close()} style={{ marginLeft: '16px' }}>Tutup</button>
      </div>
    </div>

    {/* ─── POS No Service faktur (IGDERP-138 · same tab, page break) ─── */}
    {posTxn && (
      <div className="faktur-svc mx-auto bg-white" style={{ width: '700px', maxWidth: '100%', padding: '20px 24px', pageBreakBefore: 'always', marginTop: '16px', fontSize: '11px', fontFamily: 'Roboto, Arial, Helvetica, sans-serif', color: '#020817', colorScheme: 'light' }}>
        {posStoreLogo && (
          <img
            src={posStoreLogo}
            alt="Logo outlet"
            style={{ display: 'block', maxHeight: '36px', maxWidth: '120px', margin: '0 auto 4px', objectFit: 'contain', filter: 'grayscale(1)' }}
          />
        )}
        <div style={{ fontSize: '12px', fontWeight: 700, textAlign: 'center' }}>{posStoreName}</div>
        {posStoreSubtitle && (
          <div style={{ textAlign: 'center', fontSize: '10px' }}>{posStoreSubtitle}</div>
        )}
        <div style={{ fontSize: '12px', fontWeight: 700, textAlign: 'center' }}>FAKTUR POS — NO SERVICE</div>
        <div style={{ textAlign: 'center', marginBottom: '6px' }}>{posStoreAddress}</div>
        <div style={{ marginBottom: '6px' }}>
          <div>No: {posTxn.transactionNumber}</div>
          <div>Pelanggan: {customer.name || order.customerName || 'Umum'}</div>
          <div style={{ fontStyle: 'italic' }}>{posTxn.receiptNotes || 'No Service — Smart Repair'}</div>
        </div>
        <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #999' }}>
              <th style={{ textAlign: 'left', padding: 4 }}>Barang</th>
              <th style={{ textAlign: 'center', padding: 4 }}>Qty</th>
              <th style={{ textAlign: 'right', padding: 4 }}>Harga</th>
              <th style={{ textAlign: 'right', padding: 4 }}>Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {(posTxn.items || []).map((it: any, idx: number) => (
              <tr key={idx} style={{ borderBottom: '1px solid #ddd' }}>
                <td style={{ padding: 4 }}>{it.productName}</td>
                <td style={{ textAlign: 'center', padding: 4 }}>{Number(it.quantity)}</td>
                <td style={{ textAlign: 'right', padding: 4 }}>Rp {fmtNum(Number(it.unitPrice))}</td>
                <td style={{ textAlign: 'right', padding: 4, fontWeight: 600 }}>Rp {fmtNum(Number(it.subtotal))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: '2px solid #999' }}>
              <td colSpan={3} style={{ textAlign: 'right', padding: 4, fontWeight: 700 }}>Total:</td>
              <td style={{ textAlign: 'right', padding: 4, fontWeight: 700 }}>Rp {fmtNum(Number(posTxn.total))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    )}
    </>
  );
};

export default ServiceOrderPrint;
