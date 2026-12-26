import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Loader2, Lock } from 'lucide-react';
import { hrService, type Payroll } from '../../services/hr.service';
import { formatCurrency } from '../../utils/format';

type Comp = { name?: string; componentName?: string; componentType?: string; type?: string; amount: number };

const MONTHS = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function periodLabel(p: Payroll) {
  return `${MONTHS[p.periodMonth] || p.periodMonth} ${p.periodYear}`;
}

/** IGDERP-373: Stitch Slip Gaji — password gate, period list, take-home + Pendapatan/Potongan detail. */
export default function MSlip() {
  const [password, setPassword] = useState('');
  const [unlocked, setUnlocked] = useState<Payroll[] | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [error, setError] = useState('');

  const gate = useMutation({
    mutationFn: () => hrService.getMySlips({ password }),
    onSuccess: (res: any) => {
      setError('');
      setUnlocked(res?.data ?? res ?? []);
    },
    onError: (e: any) => setError(e?.response?.data?.message || 'Kata sandi salah'),
  });

  const open = useMutation({
    mutationFn: (id: string) => hrService.unlockSlip(id, { password }),
    onSuccess: (res: any) => {
      setError('');
      setDetail(res?.data ?? res);
    },
    onError: (e: any) => setError(e?.response?.data?.message || 'Gagal membuka slip'),
  });

  if (detail) {
    const comps: Comp[] = detail.components ?? [];
    const earnings = comps.filter((c) => (c.componentType ?? c.type) !== 'deduction');
    const deductions = comps.filter((c) => (c.componentType ?? c.type) === 'deduction');
    const compName = (c: Comp) => c.name ?? c.componentName ?? 'Komponen';
    return (
      <div className="-mx-4 -mt-3">
        <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line flex items-center gap-3">
          <button onClick={() => setDetail(null)} aria-label="Kembali" className="p-1 -ml-1">
            <ArrowLeft className="w-5 h-5 text-ess-ink" />
          </button>
          <h1 className="font-ess-display text-xl font-bold text-ess-ink">Detail Slip Gaji</h1>
        </div>
        <div className="px-4 mt-3 space-y-3 pb-4">
          <div className="bg-ess-primary rounded-2xl p-5 text-white">
            <p className="text-xs text-white/80">{periodLabel(detail)} · {detail.payrollNumber}</p>
            <p className="text-xs text-white/80 mt-2">Gaji Bersih (Take Home Pay)</p>
            <p className="font-ess-mono text-2xl font-semibold">{formatCurrency(detail.nettSalary)}</p>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-ess-line">
            <h2 className="font-bold text-ess-ink mb-1">Pendapatan (+)</h2>
            {earnings.length === 0 && <p className="text-sm text-gray-400">Tidak ada rincian</p>}
            {earnings.map((c, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-dashed border-ess-line last:border-0">
                <span className="text-sm text-gray-600">{compName(c)}</span>
                <span className="text-sm font-semibold text-ess-ink font-ess-mono">{formatCurrency(c.amount)}</span>
              </div>
            ))}
          </div>
          <div className="bg-white rounded-2xl p-4 border border-ess-line">
            <h2 className="font-bold text-ess-ink mb-1">Potongan (-)</h2>
            {deductions.length === 0 && <p className="text-sm text-gray-400">Tidak ada potongan</p>}
            {deductions.map((c, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-dashed border-ess-line last:border-0">
                <span className="text-sm text-gray-600">{compName(c)}</span>
                <span className="text-sm font-semibold text-ess-error font-ess-mono">-{formatCurrency(c.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="-mx-4 -mt-3">
        <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
          <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Slip Gaji</h1>
        </div>
        <div className="px-4 mt-3 space-y-3">
          <div className="bg-white rounded-2xl p-5 border border-ess-line text-center">
            <span className="w-12 h-12 rounded-full bg-ess-canvas flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-ess-primary" />
            </span>
            <h2 className="font-bold text-ess-ink mt-3">Verifikasi Kata Sandi</h2>
            <p className="text-sm text-gray-500 mt-1">Masukkan kata sandi akun Anda untuk membuka data slip gaji.</p>
            <label className="block text-left text-xs font-semibold text-gray-500 mt-4 mb-1">KATA SANDI</label>
            <input
              type="password"
              data-caps='off'
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan kata sandi"
              onKeyDown={(e) => e.key === 'Enter' && password && gate.mutate()}
              className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
            />
            {error && <p className="text-sm text-ess-error mt-2">{error}</p>}
            <button
              onClick={() => gate.mutate()}
              disabled={!password || gate.isPending}
              className="w-full mt-3 py-3 bg-ess-primary text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {gate.isPending && <Loader2 className="w-5 h-5 animate-spin" />}
              Lihat Slip Gaji
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="-mx-4 -mt-3">
      <div className="bg-white px-5 pt-12 pb-3 border-b border-ess-line">
        <h1 className="font-ess-display text-2xl font-bold text-ess-ink">Slip Gaji</h1>
        <p className="text-sm text-gray-500 mt-0.5">{unlocked.length} periode</p>
      </div>
      <div className="px-4 mt-3 space-y-2 pb-4">
        {unlocked.length === 0 && (
          <p className="text-center text-sm text-gray-400 py-8">Belum ada slip gaji</p>
        )}
        {unlocked.map((s) => (
          <button
            key={s.id}
            onClick={() => open.mutate(s.id)}
            className="w-full bg-white rounded-2xl p-4 border border-ess-line flex items-center gap-3 text-left"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ess-ink">{periodLabel(s)}</p>
              <p className="text-xs text-gray-500 font-ess-mono">{s.payrollNumber}</p>
              <p className="text-sm font-bold text-ess-primary font-ess-mono mt-0.5">{formatCurrency(s.nettSalary)}</p>
            </div>
            {open.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin text-gray-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
            )}
          </button>
        ))}
        {error && <p className="text-sm text-ess-error">{error}</p>}
      </div>
    </div>
  );
}
