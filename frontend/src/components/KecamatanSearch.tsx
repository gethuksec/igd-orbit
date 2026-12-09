import { useCallback, useMemo, useRef } from 'react';
import wilayahJatim from '@/data/wilayah-jatim.json';
import SearchableSelect, { type SearchOption } from '@/components/shared/SearchableSelect';
import { wilayahService, type DistrictSearchHit } from '../services/wilayah.service';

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
  /**
   * jember = outlet territory (PoS / Smart Repair / intake); jatim = master
   * full chain (bundled); nasional = DB-backed, all Indonesia, each hit shows
   * `Kecamatan (Kabupaten)` — used by quick add/edit customer.
   */
  scope?: 'jember' | 'jatim' | 'nasional';
  /** nasional only: sync city/province from the picked hit. */
  onPick?: (hit: { kecamatan: string; kabupaten: string; provinsi: string }) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
}

/**
 * Kecamatan picker (IGDERP-361) — now a thin adapter over the shared
 * `SearchableSelect` (dropdown standard, 2026-12), so it carries the same
 * trigger geometry and chevron as every other dropdown and search happens
 * inside the popover instead of in a bespoke inline list.
 *
 * Static scopes (jember / jatim) filter the bundled Jawa Timur list; `nasional`
 * searches the DB-backed wilayah API through `onSearch`. The value always
 * comes from a picked row — free text never lands in the field. Luar-Jember
 * path is the Lain-lain sentinel.
 */
export default function KecamatanSearch({
  value,
  onChange,
  scope = 'jatim',
  onPick,
  placeholder = 'Pilih kecamatan',
  required,
  className,
}: KecamatanSearchProps) {
  const isNasional = scope === 'nasional';

  // name -> original hit, so a picked national row can sync kabupaten/provinsi
  const hitsByName = useRef(new Map<string, DistrictSearchHit>());

  const staticOptions = useMemo<SearchOption[]>(() => {
    if (isNasional) return [];
    const base =
      scope === 'jember' ? ROWS.filter((r) => r.kabupaten === 'Kabupaten Jember') : ROWS;
    const options: SearchOption[] = [
      { value: LAIN_LAIN, label: LAIN_LAIN },
      ...base.map((r) => ({
        value: r.kecamatan,
        label: r.kecamatan,
        sub: scope === 'jatim' ? shortKab(r.kabupaten) : undefined,
      })),
    ];
    // keep a stored-but-unknown value visible instead of silently blanking it
    if (value && !options.some((o) => o.value === value)) {
      options.unshift({ value, label: value });
    }
    return options;
  }, [isNasional, scope, value]);

  const search = useCallback(async (q: string): Promise<SearchOption[]> => {
    const hits = await wilayahService.searchDistricts(q);
    const map = new Map<string, DistrictSearchHit>();
    hits.forEach((h) => map.set(h.name, h));
    hitsByName.current = map;
    return hits.map((h) => ({
      value: h.name,
      label: h.name,
      sub: shortKab(h.regencyName),
    }));
  }, []);

  const handleChange = (v: string) => {
    if (isNasional) {
      const hit = hitsByName.current.get(v);
      if (hit) {
        onPick?.({
          kecamatan: hit.name,
          kabupaten: hit.regencyName,
          provinsi: hit.provinceName,
        });
      }
    }
    onChange(v);
  };

  return (
    <div className="relative">
      <SearchableSelect
        value={value}
        onChange={handleChange}
        options={isNasional ? [] : staticOptions}
        onSearch={isNasional ? search : undefined}
        placeholder={placeholder}
        searchPlaceholder="Cari kecamatan…"
        emptyText="Kecamatan tidak ditemukan"
        className={className}
      />
      {/* keeps native form validation working now that there is no visible <input> */}
      {required && (
        <input
          tabIndex={-1}
          required
          value={value}
          onChange={() => undefined}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-3 h-px w-px opacity-0"
        />
      )}
    </div>
  );
}
