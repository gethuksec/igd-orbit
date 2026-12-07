import { useEffect, useMemo, useRef, useState } from 'react';
import wilayahJatim from '@/data/wilayah-jatim.json';

export interface WilayahRow {
  kode: string;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
}

/** Luar-Jember sentinel (IGDERP-361). */
export const LAIN_LAIN = 'Lain-lain';

const ROWS = wilayahJatim as WilayahRow[];

const shortKab = (kab: string) =>
  kab.replace(/^Kabupaten\s+/i, 'Kab. ').replace(/^Kota\s+/i, 'Kota ');

export const formatKecamatanLabel = (r: WilayahRow) =>
  `${r.kecamatan} (${shortKab(r.kabupaten)})`;

interface KecamatanSearchProps {
  value: string;
  onChange: (v: string) => void;
  /** jember = outlet territory (PoS / Smart Repair / intake); jatim = master full chain */
  scope?: 'jember' | 'jatim';
  placeholder?: string;
  required?: boolean;
  className?: string;
}

/**
 * Kecamatan search-dropdown (IGDERP-361).
 * Type a few letters, pick from the list showing kecamatan + kabupaten.
 * Cannot add new data — blur with no exact match reverts. Luar-Jember
 * path is the Lain-lain sentinel.
 */
export default function KecamatanSearch({
  value,
  onChange,
  scope = 'jatim',
  placeholder = 'Ketik kecamatan…',
  required,
  className,
}: KecamatanSearchProps) {
  const [q, setQ] = useState(value || '');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQ(value || '');
  }, [value]);

  const options = useMemo(() => {
    const base =
      scope === 'jember'
        ? ROWS.filter((r) => r.kabupaten === 'Kabupaten Jember')
        : ROWS;
    const t = q.trim().toLowerCase();
    const lain = { kode: '', kecamatan: LAIN_LAIN, kabupaten: '', provinsi: '' } as WilayahRow;
    if (!t) return [lain, ...base.slice(0, 50)];
    const hits = base.filter((r) => r.kecamatan.toLowerCase().includes(t));
    const list = hits.slice(0, 50);
    if (LAIN_LAIN.toLowerCase().includes(t) && !list.some((r) => r.kecamatan === LAIN_LAIN)) {
      list.unshift(lain);
    }
    return list;
  }, [q, scope]);

  const commit = (v: string) => {
    onChange(v);
    setQ(v);
    setOpen(false);
  };

  const onBlur = () => {
    // Delay to let option click land first.
    setTimeout(() => {
      setOpen(false);
      const t = q.trim().toLowerCase();
      if (!t) {
        if (value) commit('');
        return;
      }
      const base =
        scope === 'jember'
          ? ROWS.filter((r) => r.kabupaten === 'Kabupaten Jember')
          : ROWS;
      if (t === LAIN_LAIN.toLowerCase()) {
        if (value !== LAIN_LAIN) commit(LAIN_LAIN);
        else setQ(value);
        return;
      }
      const exact = base.find((r) => r.kecamatan.toLowerCase() === t);
      if (exact) {
        if (value !== exact.kecamatan) commit(exact.kecamatan);
        else setQ(value);
      } else {
        setQ(value || ''); // cannot add new data — revert
      }
    }, 150);
  };

  return (
    <div ref={wrapRef} className="relative">
      <input
        type="text"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={onBlur}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
        className={
          className ||
          'block w-full px-4 py-3.5 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-base transition-all'
        }
      />
      {open && options.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg">
          {options.map((r) => (
            <button
              key={r.kode || r.kecamatan}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(r.kecamatan)}
              className="block w-full px-4 py-2.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800 last:border-0"
            >
              {r.kecamatan === LAIN_LAIN ? (
                <span className="font-medium">{LAIN_LAIN}</span>
              ) : scope === 'jatim' ? (
                <span>
                  {r.kecamatan}{' '}
                  <span className="text-gray-500 dark:text-gray-400">
                    ({shortKab(r.kabupaten)})
                  </span>
                </span>
              ) : (
                <span>{r.kecamatan}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
