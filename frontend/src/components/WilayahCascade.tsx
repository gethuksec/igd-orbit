import { useQuery } from '@tanstack/react-query';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { wilayahService } from '../services/wilayah.service';
import { normalizeWilayahPart } from '@/utils/uppercase-input';

export interface WilayahValue {
  province: string;
  city: string;
  subdistrict: string;
}

interface WilayahCascadeProps {
  value: WilayahValue;
  onChange: (next: WilayahValue) => void;
  required?: boolean;
  /** Optional kode-pos slot — renders beside Kecamatan when provided. */
  postalCode?: string;
  onPostalCodeChange?: (v: string) => void;
}

const labelCls = 'block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5';

/**
 * Shared province → regency → district cascade as searchable dropdowns
 * (IGDERP-376 follow-up). Typing filters each level; district options show
 * plain names — no kabupaten suffix, the city above already says it.
 * Used by the customer full-page form (basic + address tabs) and the
 * detail Profil tab. The quick-create modal intentionally uses the
 * kecamatan-only nasional search instead.
 * Legacy stored names render as `(tersimpan)` extras — selecting a
 * real parent always clears incompatible children.
 */
export default function WilayahCascade({ value, onChange, required, postalCode, onPostalCodeChange }: WilayahCascadeProps) {
  const { data: provinces = [] } = useQuery({
    queryKey: ['wilayah-provinces'],
    queryFn: () => wilayahService.getProvinces(),
    staleTime: Infinity,
  });
  const storedProvince = normalizeWilayahPart(value.province, 'province');
  const provCode = provinces.find((p) => normalizeWilayahPart(p.name, 'province') === storedProvince)?.code || '';
  const { data: regencies = [] } = useQuery({
    queryKey: ['wilayah-regencies', provCode],
    queryFn: () => wilayahService.getRegencies(provCode),
    enabled: !!provCode,
    staleTime: Infinity,
  });
  const storedCity = normalizeWilayahPart(value.city, 'city');
  const regCode = regencies.find((r) => normalizeWilayahPart(r.name, 'city') === storedCity)?.code || '';
  const { data: districts = [] } = useQuery({
    queryKey: ['wilayah-districts', regCode],
    queryFn: () => wilayahService.getDistricts(regCode),
    enabled: !!regCode,
    staleTime: Infinity,
  });
  const storedSubdistrict = normalizeWilayahPart(value.subdistrict, 'district');
  const distCode = districts.find((d) => normalizeWilayahPart(d.name, 'district') === storedSubdistrict)?.code || '';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
      <div>
        <Label className={labelCls}>Provinsi</Label>
        <SearchableSelect
          value={provCode || (storedProvince ? `legacy:${storedProvince}` : '')}
          onChange={(v) => {
            if (v.startsWith('legacy:')) return;
            const name = provinces.find((p) => p.code === v)?.name || '';
            onChange({
              ...value,
              province: normalizeWilayahPart(name, 'province'),
              city: '',
              subdistrict: '',
            });
          }}
          options={[
            ...provinces.map((p) => ({
              value: p.code,
              label: normalizeWilayahPart(p.name, 'province'),
            })),
            ...(storedProvince && !provCode
              ? [{ value: `legacy:${storedProvince}`, label: `${storedProvince} (tersimpan)` }]
              : []),
          ]}
          placeholder="Pilih Provinsi"
          searchPlaceholder="Cari provinsi…"
        />
      </div>
      <div>
        <Label className={labelCls}>Kabupaten/Kota</Label>
        <SearchableSelect
          value={regCode || (storedCity ? `legacy:${storedCity}` : '')}
          onChange={(v) => {
            if (v.startsWith('legacy:')) return;
            if (v === regCode) return;
            const name = regencies.find((r) => r.code === v)?.name || '';
            onChange({
              ...value,
              city: normalizeWilayahPart(name, 'city'),
              subdistrict: '',
            });
          }}
          options={[
            ...regencies.map((r) => ({
              value: r.code,
              label: normalizeWilayahPart(r.name, 'city'),
            })),
            ...(storedCity && !regCode
              ? [{ value: `legacy:${storedCity}`, label: `${storedCity} (tersimpan)` }]
              : []),
          ]}
          placeholder={provCode ? 'Pilih Kabupaten / Kota' : 'Pilih provinsi dulu'}
          searchPlaceholder="Cari kabupaten/kota…"
          disabled={!provCode}
        />
      </div>
      <div>
        <Label className={labelCls}>
          Kecamatan {required && <span className="text-red-500 dark:text-red-400">*</span>}
        </Label>
        <SearchableSelect
          value={distCode || (storedSubdistrict ? `legacy:${storedSubdistrict}` : '')}
          onChange={(v) => {
            if (v.startsWith('legacy:')) return;
            const d = districts.find((x) => x.code === v);
            if (!d) return;
            onChange({ ...value, subdistrict: normalizeWilayahPart(d.name, 'district') });
          }}
          options={[
            ...districts.map((d) => ({
              value: d.code,
              label: normalizeWilayahPart(d.name, 'district'),
            })),
            ...(storedSubdistrict && !distCode
              ? [{ value: `legacy:${storedSubdistrict}`, label: `${storedSubdistrict} (tersimpan)` }]
              : []),
          ]}
          placeholder={regCode ? 'Pilih Kecamatan' : 'Pilih kabupaten dulu'}
          searchPlaceholder="Cari kecamatan…"
          disabled={!regCode}
        />
      </div>
      {onPostalCodeChange && (
        <div>
          <Label className={labelCls}>Kode Pos</Label>
          <Input
            type="text"
            value={postalCode || ''}
            onChange={(e) => onPostalCodeChange(e.target.value)}
            className="font-mono tabular-nums"
            placeholder="Masukkan kode pos"
          />
        </div>
      )}
    </div>
  );
}
