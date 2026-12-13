import { Link, useNavigate } from 'react-router-dom';
import { Users, Eye, Edit, Trash2, Phone } from 'lucide-react';
import { StatusDot } from '@/components/shared';
import { formatSapaan } from '@/components/GreetingSelect';

interface CustomerMobileCardsProps {
  customers: any[];
  isLoading: boolean;
  onDelete: (id: string, name: string) => void;
  emptyMessage?: string;
}

function formatDateTimeShort(dateStr: string) {
  if (!dateStr) return '-';
  const date = new Date(dateStr);
  const d = date.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
  const t = date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  return `${d} • ${t}`;
}

/**
 * Phase A (mobile list cards): card rendering of the customer list for
 * viewports below lg. Mirrors the Stitch "Manajemen Pelanggan" mobile design —
 * initial avatar + name/code, status badge, phone row + update timestamp,
 * and the same view/edit/delete icon actions as the desktop DataTable.
 * Desktop table is untouched; this component only renders on <lg.
 */
export function CustomerMobileCards({
  customers,
  isLoading,
  onDelete,
  emptyMessage = 'Tidak ada pelanggan ditemukan',
}: CustomerMobileCardsProps) {
  const navigate = useNavigate();

  if (isLoading) {
    return (
      <div className="space-y-3 lg:hidden" aria-label="Memuat pelanggan">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="animate-pulse rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900"
          >
            <div className="mb-2 h-4 w-2/3 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="mt-3 h-4 w-1/4 rounded bg-gray-200 dark:bg-gray-700" />
          </div>
        ))}
      </div>
    );
  }

  if (customers.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-10 text-center dark:border-gray-700 dark:bg-gray-900 lg:hidden">
        <Users className="h-12 w-12 text-gray-300 dark:text-gray-600" />
        <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 lg:hidden">
      {customers.map((customer: any) => {
        const greeting = formatSapaan(customer.greeting);
        const displayName = greeting ? `${greeting}, ${customer.name}` : customer.name;
        const area = [customer.city, customer.province].filter(Boolean).join(', ');
        return (
          <article
            key={customer.id}
            className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-900"
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border bg-muted text-sm font-medium text-muted-foreground"
                onClick={() => navigate(`/customers/${customer.id}`)}
                aria-hidden
              >
                {customer.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <Link
                  to={`/customers/${customer.id}`}
                  className="block truncate text-[15px] font-medium text-foreground"
                >
                  {displayName}
                </Link>
                <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                  {customer.customerCode}
                  {area ? ` • ${area}` : ''}
                </div>
              </div>
              <StatusDot tone={customer.isActive ? 'ok' : 'off'}>
                {customer.isActive ? 'Aktif' : 'Tidak Aktif'}
              </StatusDot>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                <Phone className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
                <span className="truncate">{customer.phone || '-'}</span>
              </div>
              <div className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {formatDateTimeShort(customer.updatedAt)}
              </div>
            </div>
            {customer.email && (
              <div className="mt-1 truncate text-xs text-muted-foreground">{customer.email}</div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <Link
                to={`/customers/${customer.id}`}
                title="Lihat Detail"
                aria-label={`Lihat ${customer.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => navigate(`/customers/${customer.id}/edit`)}
                title="Edit"
                aria-label={`Edit ${customer.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Edit className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(customer.id, customer.name)}
                title="Hapus"
                aria-label={`Hapus ${customer.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
