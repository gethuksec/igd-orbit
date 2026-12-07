import { useQuery } from '@tanstack/react-query';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { wilayahService } from '../services/wilayah.service';

export interface WilayahValue {
  province: string;
  city: string;
  subdistrict: string;
}

interface WilayahCascadeProps {
  value: WilayahValue;
  onChange: (next: WilayahValue) => void;
  required?: boolean;
}

const labelCls = 'block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2.5';

/**
 * Shared province → regency → district cascade (product-style Label + Select).
 * Used by the customer full-page form and the detail Profil tab so both stay
 * identical. Legacy stored names render as `(tersimpan)` extras — selecting a
 * real parent always clears incompatible children.
 */
export default function WilayahCascade({ value, onChange, required }: WilayahCascadeProps) {
  const { data: provinces = [] } = useQuery({
    queryKey: ['wilayah-provinces'],
    queryFn: () => wilayahService.getProvinces(),
    staleTime: Infinity,
  });
  const provCode = provinces.find((p) => p.name === value.province)?.code || '';
  const { data: regencies = [] } = useQuery({
    queryKey: ['wilayah-regencies', provCode],
    queryFn: () => wilayahService.getRegencies(provCode),
    enabled: !!provCode,
    staleTime: Infinity,
  });
  const regCode = regencies.find((r) => r.name === value.city)?.code || '';
  const { data: districts = [] } = useQuery({
    queryKey: ['wilayah-districts', regCode],
    queryFn: () => wilayahService.getDistricts(regCode),
    enabled: !!regCode,
    staleTime: Infinity,
  });
  const distCode = districts.find((d) => d.name === value.subdistrict)?.code || '';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
      <div>
        <Label className={labelCls}>Provinsi</Label>
        <Select
          value={provCode || (value.province ? '__legacy' : '')}
          onChange={(e) => {
            if (e.target.value === '__legacy') return;
            const name = provinces.find((p) => p.code === e.target.value)?.name || '';
            onChange({ ...value, province: name, city: '', subdistrict: '' });
          }}
        >
          <option value="">Pilih Provinsi</option>
          {provinces.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
          {value.province && !provCode && (
            <option value="__legacy">{value.province} (tersimpan)</option>
          )}
        </Select>
      </div>
      <div>
        <Label className={labelCls}>Kabupaten/Kota</Label>
        <Select
          value={regCode || (value.city && !provCode ? '__legacy' : '')}
          onChange={(e) => {
            if (e.target.value === '__legacy') return;
            if (e.target.value === regCode) return;
            const name = regencies.find((r) => r.code === e.target.value)?.name || '';
            onChange({ ...value, city: name, subdistrict: '' });
          }}
          disabled={!provCode}
        >
          <option value="">{provCode ? 'Pilih Kabupaten / Kota' : 'Pilih provinsi dulu'}</option>
          {regencies.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
          {value.city && !regCode && (
            <option value="__legacy">{value.city} (tersimpan)</option>
          )}
        </Select>
      </div>
      <div>
        <Label className={labelCls}>
          Kecamatan {required && <span className="text-red-500 dark:text-red-400">*</span>}
        </Label>
        <Select
          value={distCode || (value.subdistrict ? '__legacy' : '')}
          onChange={(e) => {
            if (e.target.value === '__legacy') return;
            const d = districts.find((x) => x.code === e.target.value);
            if (!d) return;
            onChange({ ...value, subdistrict: d.name });
          }}
          disabled={!regCode}
        >
          <option value="">{regCode ? 'Pilih Kecamatan' : 'Pilih kabupaten dulu'}</option>
          {districts.map((d) => (
            <option key={d.code} value={d.code}>
              {d.name} ({value.city})
            </option>
          ))}
          {value.subdistrict && !distCode && (
            <option value="__legacy">{value.subdistrict} (tersimpan)</option>
          )}
        </Select>
      </div>
    </div>
  );
}
