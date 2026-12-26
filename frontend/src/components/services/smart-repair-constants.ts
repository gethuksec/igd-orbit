import { createElement, type ReactElement } from 'react';
import { CheckCircle2, Circle, Clock } from 'lucide-react';
import { formatCurrency } from '@/utils/format';

// ─── Status vocabulary (IGDERP-168: proposal B + Cancel) ────────────────────
export const STATUS_LABELS: Record<string, string> = {
  pending: 'Receive',
  diagnosed: 'Diagnose',
  'in-progress': 'In Progress',
  qc: 'QC',
  ready: 'Ready',
  done: 'Done',
  cancelled: 'Cancel',
  'ready-cancel': 'Ready Cancel',
};

export const STATUS_PILL: Record<string, string> = {
  pending: 'bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-200 border-yellow-200 dark:border-yellow-800',
  diagnosed: 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800',
  'in-progress': 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800',
  qc: 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800',
  ready: 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800',
  done: 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800',
  cancelled: 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800',
  'ready-cancel': 'bg-orange-100 dark:bg-orange-950 text-orange-800 dark:text-orange-200 border-orange-200 dark:border-orange-800',
};

// Kelengkapan (#6): quick-pick preset for issue conditionNote
export const KELENGKAPAN_ISSUE_PRESETS = ['BELUM CEK'] as const;

export const SR_FLOW = ['pending', 'diagnosed', 'in-progress', 'qc', 'ready', 'done'] as const;
export const SR_NEXT_LABEL: Record<string, string> = {
  diagnosed: 'Tandai Diagnose',
  'in-progress': 'Mulai Pengerjaan',
  qc: 'Mulai QC',
};

export const formatDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
export const formatTime = (d?: string | null) =>
  d ? new Date(d).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';
export const formatSLA = (hours: number) => `${Number(hours)}h`;

export const compact = (v?: string | number | null) =>
  v !== undefined && v !== null && v !== '' ? Number(v).toLocaleString('id-ID') : '—';

export function StatusIcon({ done, current }: { done: boolean; current: boolean }): ReactElement {
  if (done) return createElement(CheckCircle2, { className: 'w-6 h-6 text-green-500 dark:text-green-400' });
  if (current) return createElement(Clock, { className: 'w-6 h-6 text-blue-500 dark:text-blue-400 animate-pulse' });
  return createElement(Circle, { className: 'w-6 h-6 text-gray-300 dark:text-gray-600' });
}

// IGDERP-136 detail round: JANGAN collapse per status — semua entri tampil (Tambah Waktu ×2 dsb.)
export function buildHistoryByStage(history: any[]): Map<string, any[]> {
  const historyByStage = new Map<string, any[]>();
  history.forEach((h) => {
    const k = String(h.status).toLowerCase();
    if (!historyByStage.has(k)) historyByStage.set(k, []);
    historyByStage.get(k)!.push(h);
  });
  return historyByStage;
}

// IGDERP-136 detail round: estimasi antrian per baris (received + ΣSLA s.d. baris itu)
export function getLayananEta(order: any): string[] {
  const receivedBase = order?.receivedDate || order?.createdAt;
  const layanan: any[] = Array.isArray(order?.layanan) ? order.layanan : [];
  if (!receivedBase || !layanan.length) return [];
  let acc = new Date(receivedBase).getTime();
  return layanan.map((l) => {
    acc += Number(l.slaHours || 0) * 3600 * 1000;
    const d = new Date(acc);
    return `${formatDateTime(d.toISOString())} ${formatTime(d.toISOString())}`;
  });
}

// IGDERP-184: remaining/active warranty display (checkbox removed from intake)
export function getWarrantyInfo(order: any): { label: string; sub: string } {
  const days = Number(order?.warrantyDays ?? 0);
  const expiry = order?.warrantyExpiryDate ? new Date(order.warrantyExpiryDate).getTime() : 0;
  if (expiry) {
    const left = Math.ceil((expiry - Date.now()) / 86400000);
    return left > 0
      ? { label: `Sisa ${left} hari`, sub: 'masa garansi berjalan' }
      : { label: 'Kadaluarsa', sub: 'masa garansi habis' };
  }
  return days > 0
    ? { label: `${days} hari`, sub: 'aktif sejak serah terima' }
    : { label: '—', sub: '' };
}

export function getWaNumber(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  return digits;
}

// Short public tracking link (same page as /track/:serviceNumber) for WA share / nota
export function getTrackingUrl(serviceNumber?: string | null): string {
  if (!serviceNumber) return '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/s/${serviceNumber}`;
}

export function getWhatsAppLink(order: any, status: string): string {
  const waNumber = getWaNumber(order?.customerPhone);
  if (!waNumber) return '';
  const s = String(status || '').toLowerCase();
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(`Halo ${order?.customerName || ''}, info service ${order?.serviceNumber || ''} (${STATUS_LABELS[s] || s})`)}`;
}

// IGDERP-171: digital faktur via click-to-open WA (never auto-send)
export function getWhatsAppFakturLink(order: any, totalFee: number): string {
  const waNumber = getWaNumber(order?.customerPhone);
  if (!waNumber) return '';
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(`Faktur Service ${order?.serviceNumber || ''} — Total ${formatCurrency(totalFee)} — LUNAS. Terima kasih!`)}`;
}
