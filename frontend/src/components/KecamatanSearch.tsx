import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import wilayahJatim from '@/data/wilayah-jatim.json';
import SearchableSelect, { type SearchOption } from '@/components/shared/SearchableSelect';
import { wilayahService, type DistrictSearchHit } from '../services/wilayah.service';
import { formatWilayahLabel, normalizeWilayahPart } from '@/utils/uppercase-input';

export interface WilayahRow {
  kode: string;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
}

/** Luar-Jember sentinel (IGDERP-361). */
export const LAIN_LAIN = 'LAIN-LAIN';

export const isLainLain = (v?: string | null) =>
  (v ?? '').trim().toUpperCase() === 'LAIN-LAIN';

const ROWS = wilayahJatim as WilayahRow[];

export const formatKecamatanLabel = (r: WilayahRow) =>
  `${normalizeWilayahPart(r.kecamatan, 'district')} (${normalizeWilayahPart(r.kabupaten, 'city')})`;

export interface KecamatanSearchProps {
  value: string;
  onChange: (v: string) => void;
  /** City/province of a pre-populated value before a hit is picked in the popover. */
  city?: string;
  province?: string;
  /**
   * jember = outlet territory (PoS / Smart Repair / intake); jatim = master
   * full chain (bundled); nasional = DB-backed, all Indonesia, keyed by unique
   * district code and rendered as `Kecamatan (Kabupaten - Provinsi)` — used by
   * quick add/edit customer.
   */
  scope?: 'jember' | 'jatim' | 'nasional';
  /** nasional only: sync city/province from the picked hit. */
  onPick?: (hit: { kecamatan: string; kabupaten: string; provinsi: string }) => void;
  /** Optional token-gated/custom national district fetcher (defaults to wilayahService). */
  searchFn?: (q: string) => Promise<DistrictSearchHit[]>;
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
 * searches the DB-backed wilayah API through `onSearch` / `searchFn`. The value
 * always comes from a picked row — free text never lands in the field.
 * Luar-Jember path is the Lain-lain sentinel.
 */
export default function KecamatanSearch({
  value,
  onChange,
  city,
  province,
  scope = 'nasional',
  onPick,
  searchFn,
  placeholder = 'Pilih kecamatan',
  required,
  className,
}: KecamatanSearchProps) {
  const isNasional = scope === 'nasional';

  // unique district code -> hit (duplicate names across Indonesia must not collide)
  const hitsByCode = useRef(new Map<string, DistrictSearchHit>());
  const [selectedHit, setSelectedHit] = useState<DistrictSearchHit | null>(null);

  useEffect(() => {
    if (!value) setSelectedHit(null);
  }, [value]);

  const normalizedValue = normalizeWilayahPart(value, 'district');

  const staticOptions = useMemo<SearchOption[]>(() => {
    if (isNasional) return [];
    const base =
      scope === 'jember' ? ROWS.filter((r) => r.kabupaten === 'Kabupaten Jember') : ROWS;
    const options: SearchOption[] = [
      { value: LAIN_LAIN, label: LAIN_LAIN },
      ...base.map((r) => ({
        value: normalizeWilayahPart(r.kecamatan, 'district'),
        label: normalizeWilayahPart(r.kecamatan, 'district'),
        sub: scope === 'jatim' ? normalizeWilayahPart(r.kabupaten, 'city') : undefined,
      })),
    ];
    // keep a stored-but-unknown value visible instead of silently blanking it
    if (normalizedValue && !options.some((o) => o.value === normalizedValue)) {
      options.unshift({ value: normalizedValue, label: normalizedValue });
    }
    return options;
  }, [isNasional, scope, normalizedValue]);

  const nasionalOptions = useMemo<SearchOption[]>(() => {
    if (!isNasional) return [];
    const options: SearchOption[] = [{ value: LAIN_LAIN, label: LAIN_LAIN }];
    const activeHit =
      selectedHit &&
      (normalizeWilayahPart(selectedHit.name, 'district') === normalizedValue ||
        selectedHit.code === value) &&
      ((!city && !province) ||
        (normalizeWilayahPart(selectedHit.regencyName, 'city') === normalizeWilayahPart(city, 'city') &&
          normalizeWilayahPart(selectedHit.provinceName, 'province') ===
            normalizeWilayahPart(province, 'province')))
        ? selectedHit
        : null;
    if (activeHit) {
      options.unshift({
        value: normalizedValue,
        label: formatWilayahLabel(activeHit.name, activeHit.regencyName, activeHit.provinceName),
      });
    } else if (normalizedValue && !isLainLain(value)) {
      // preserve unknown legacy stored values (e.g. old subdistrict names)
      options.unshift({
        value: normalizedValue,
        label: formatWilayahLabel(value, city, province),
      });
    }
    return options;
  }, [isNasional, normalizedValue, value, selectedHit, city, province]);

  const search = useCallback(
    async (q: string): Promise<SearchOption[]> => {
      const fetcher = searchFn ?? wilayahService.searchDistricts;
      const hits = await fetcher(q);
      const map = new Map<string, DistrictSearchHit>();
      hits.forEach((h) => map.set(h.code, h));
      hitsByCode.current = map;
      return hits.map((h) => ({
        value: h.code,
        label: formatWilayahLabel(h.name, h.regencyName, h.provinceName),
      }));
    },
    [searchFn],
  );

  const handleChange = (v: string) => {
    if (isNasional) {
      const hit = hitsByCode.current.get(v);
      if (hit) {
        setSelectedHit(hit);
        onPick?.({
          kecamatan: normalizeWilayahPart(hit.name, 'district'),
          kabupaten: normalizeWilayahPart(hit.regencyName, 'city'),
          provinsi: normalizeWilayahPart(hit.provinceName, 'province'),
        });
        onChange(normalizeWilayahPart(hit.name, 'district'));
        return;
      }
      if (!v) {
        setSelectedHit(null);
        onChange('');
        return;
      }
      if (isLainLain(v)) {
        setSelectedHit(null);
        onChange(LAIN_LAIN);
        return;
      }
      onChange(normalizeWilayahPart(v, 'district'));
      return;
    }
    onChange(normalizeWilayahPart(v, 'district'));
  };

  return (
    <div className="relative">
      <SearchableSelect
        value={normalizedValue}
        onChange={handleChange}
        options={isNasional ? nasionalOptions : staticOptions}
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
          data-caps="off"
          className="pointer-events-none absolute bottom-0 left-3 h-px w-px opacity-0"
        />
      )}
    </div>
  );
}
