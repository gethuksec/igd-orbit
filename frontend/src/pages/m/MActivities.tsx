import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightLeft,
  CalendarCheck,
  ChevronRight,
  Clock3,
  Fingerprint,
  Package,
  KeyRound,
  ReceiptText,
  ShoppingCart,
  Sun,
} from 'lucide-react';
import MRequestSheet, { type SheetActivity } from './MRequestSheet';

interface Row {
  id: string;
  label: string;
  icon: any;
  badge: string;
}

/** IGDERP-373: Stitch Pengajuan — Pilih Aktivitas (9 rows, Stitch order). */
const ROWS: Row[] = [
  { id: 'shift', label: 'Tukar Shift', icon: ArrowRightLeft, badge: 'bg-pink-100 text-ess-primary' },
  { id: 'lembur', label: 'Lembur', icon: Clock3, badge: 'bg-pink-100 text-ess-primary' },
  { id: 'cuti', label: 'Cuti', icon: CalendarCheck, badge: 'bg-pink-100 text-ess-primary' },
  { id: 'libur', label: 'Libur', icon: Sun, badge: 'bg-pink-100 text-ess-primary' },
  { id: 'presensi', label: 'Presensi', icon: Fingerprint, badge: 'bg-pink-100 text-ess-primary' },
  { id: 'gr', label: 'Good Receipt', icon: ReceiptText, badge: 'bg-blue-100 text-blue-600' },
  { id: 'po', label: 'Purchase Order', icon: ShoppingCart, badge: 'bg-blue-100 text-blue-600' },
  { id: 'password', label: 'Ganti Password', icon: KeyRound, badge: 'bg-amber-100 text-amber-600' },
  { id: 'stock', label: 'Stock', icon: Package, badge: 'bg-blue-100 text-blue-600' },
];

const FORM_ACTS = new Set(['shift', 'lembur', 'cuti', 'libur', 'presensi', 'password']);

export default function MActivities() {
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<SheetActivity | null>(null);

  const tap = (id: string) => {
    if (FORM_ACTS.has(id)) {
      setSheet(id as SheetActivity);
      return;
    }
    navigate(`/m/approvals?chip=${id}`);
  };

  return (
    <div className="-mx-4 -mt-3">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
        <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Pengajuan</h1>
      </div>
      <div className="px-4 mt-3">
        <p className="text-sm text-gray-500 mb-2">Pilih Aktivitas</p>
        <div className="bg-white rounded-2xl border border-ess-line overflow-hidden">
          {ROWS.map((r, i) => (
            <button
              key={r.id}
              onClick={() => tap(r.id)}
              className={`w-full flex items-center gap-3 px-4 py-4 text-left active:bg-gray-50 ${
                i < ROWS.length - 1 ? 'border-b border-ess-line' : ''
              }`}
            >
              <span className={`w-10 h-10 rounded-full grid place-items-center shrink-0 ${r.badge}`}>
                <r.icon className="w-5 h-5" />
              </span>
              <span className="flex-1 text-[15px] font-medium text-ess-ink">{r.label}</span>
              <ChevronRight className="w-5 h-5 text-gray-400 shrink-0" />
            </button>
          ))}
        </div>
      </div>
      {!!sheet && (
        <MRequestSheet activity={sheet} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}
