import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Loader2, LocateFixed, MapPin, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface LocationMapPickerProps {
  latitude: string;
  longitude: string;
  radiusM: string;
  label?: string;
  onChange: (next: { latitude: string; longitude: string }) => void;
  heightClass?: string;
}

const DEFAULT_CENTER: [number, number] = [-8.1724, 113.7007];
const DEFAULT_ZOOM = 13;
const COORD_ZOOM = 16;
const DEFAULT_RADIUS_M = 100;
const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; OpenStreetMap contributors';

const NUMBER_PATTERN = '[-+]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const PLAIN_PAIR_RE = new RegExp(`^(${NUMBER_PATTERN})\\s*(?:,|\\s)\\s*(${NUMBER_PATTERN})$`);
const DATA_COORD_RE = new RegExp(`!3d(${NUMBER_PATTERN})!4d(${NUMBER_PATTERN})`);
const AT_COORD_RE = new RegExp(`@(${NUMBER_PATTERN}),(${NUMBER_PATTERN})`);
const QUERY_COORD_RE = new RegExp(
  `[?&](?:q|ll|query)=(?:loc:)?(${NUMBER_PATTERN})(?:,|\\s)(${NUMBER_PATTERN})`,
  'i',
);

interface PlaceResult {
  displayName: string;
  lat: number;
  lon: number;
}

function validateCoords(lat: number, lng: number): { lat: number; lng: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90) return null;
  if (lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function parsePropCoords(latitude: string, longitude: string): { lat: number; lng: number } | null {
  const latRaw = (latitude ?? '').trim();
  const lngRaw = (longitude ?? '').trim();
  if (!latRaw || !lngRaw) return null;
  return validateCoords(Number(latRaw), Number(lngRaw));
}

function parseRadiusMeters(radiusM: string): number {
  const raw = (radiusM ?? '').trim();
  if (!raw) return DEFAULT_RADIUS_M;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_RADIUS_M;
}

function parseNominatimResults(data: unknown): PlaceResult[] {
  if (!Array.isArray(data)) return [];
  const places: PlaceResult[] = [];
  for (const item of data) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const lat = typeof record.lat === 'string' ? Number(record.lat) : Number.NaN;
    const lon = typeof record.lon === 'string' ? Number(record.lon) : Number.NaN;
    const displayName = typeof record.display_name === 'string' ? record.display_name : '';
    const coords = validateCoords(lat, lon);
    if (!coords || !displayName) continue;
    places.push({ displayName, lat: coords.lat, lon: coords.lng });
  }
  return places;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function createPinIcon(label?: string): L.DivIcon {
  const labelText = label?.trim() ?? '';
  const labelHtml = labelText
    ? `<span style="position:absolute;top:calc(100% + 2px);left:50%;transform:translateX(-50%);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:9999px;background:#111827;color:#ffffff;padding:2px 8px;font-size:11px;line-height:1.35;font-weight:600;box-shadow:0 2px 6px rgba(0,0,0,0.25);pointer-events:none;">${escapeHtml(labelText)}</span>`
    : '';

  return L.divIcon({
    className: 'location-map-pin',
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    html: `<div style="position:relative;display:flex;width:40px;height:40px;align-items:center;justify-content:center;user-select:none;">
      <span style="display:flex;width:34px;height:34px;box-sizing:border-box;align-items:center;justify-content:center;border-radius:9999px;border:2px solid #ffffff;background:#dc2626;box-shadow:0 2px 8px rgba(0,0,0,0.3);">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      </span>
      ${labelHtml}
    </div>`,
  });
}

export function parseCoordInput(raw: string): { lat: number; lng: number } | null {
  if (typeof raw !== 'string') return null;
  const input = raw.trim();
  if (!input) return null;

  const plainMatch = input.match(PLAIN_PAIR_RE);
  if (plainMatch) {
    const result = validateCoords(Number(plainMatch[1]), Number(plainMatch[2]));
    if (result) return result;
  }

  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    decoded = input;
  }

  for (const pattern of [DATA_COORD_RE, AT_COORD_RE, QUERY_COORD_RE]) {
    const match = decoded.match(pattern);
    if (!match) continue;
    const result = validateCoords(Number(match[1]), Number(match[2]));
    if (result) return result;
  }

  return null;
}

export function formatCoordPair(latitude: string, longitude: string): string {
  const latRaw = (latitude ?? '').trim();
  const lngRaw = (longitude ?? '').trim();
  if (!latRaw || !lngRaw) return '';
  const coords = validateCoords(Number(latRaw), Number(lngRaw));
  if (!coords) return '';
  return `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`;
}

export default function LocationMapPicker({
  latitude,
  longitude,
  radiusM,
  label,
  onChange,
  heightClass = 'h-56',
}: LocationMapPickerProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);
  const labelRef = useRef(label);
  const radiusRef = useRef(radiusM);
  const lastEmittedRef = useRef<{ latitude: string; longitude: string } | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);

  const hasCoords = parsePropCoords(latitude, longitude) !== null;

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const pickPoint = useCallback((lat: number, lng: number) => {
    const next = { latitude: lat.toFixed(6), longitude: lng.toFixed(6) };
    lastEmittedRef.current = next;
    onChangeRef.current(next);
  }, []);

  const applyCoords = useCallback((lat: number, lng: number) => {
    const next = { latitude: lat.toFixed(6), longitude: lng.toFixed(6) };
    lastEmittedRef.current = next;
    mapRef.current?.setView([lat, lng], COORD_ZOOM);
    onChangeRef.current(next);
  }, []);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
    });

    L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      setResults([]);
      pickPoint(event.latlng.lat, event.latlng.lng);
    });

    mapRef.current = map;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current === map) {
          map.invalidateSize();
        }
      });
      resizeObserver.observe(container);
    }

    return () => {
      resizeObserver?.disconnect();
      map.off();
      map.remove();
      if (mapRef.current === map) mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
  }, [pickPoint]);

  useEffect(() => {
    labelRef.current = label;
    if (markerRef.current) {
      markerRef.current.setIcon(createPinIcon(label));
    }
  }, [label]);

  useEffect(() => {
    radiusRef.current = radiusM;
    if (circleRef.current) {
      circleRef.current.setRadius(parseRadiusMeters(radiusM));
    }
  }, [radiusM]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const parsed = parsePropCoords(latitude, longitude);
    if (!parsed) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (circleRef.current) {
        circleRef.current.remove();
        circleRef.current = null;
      }
      lastEmittedRef.current = null;
      return;
    }

    if (!markerRef.current) {
      const marker = L.marker([parsed.lat, parsed.lng], {
        icon: createPinIcon(labelRef.current),
        draggable: true,
      });
      marker.on('dragend', () => {
        const position = marker.getLatLng();
        pickPoint(position.lat, position.lng);
      });
      marker.addTo(map);
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([parsed.lat, parsed.lng]);
    }

    if (!circleRef.current) {
      const circle = L.circle([parsed.lat, parsed.lng], {
        radius: parseRadiusMeters(radiusRef.current),
        color: '#dc2626',
        fillColor: '#dc2626',
        fillOpacity: 0.14,
        weight: 2,
      });
      circle.addTo(map);
      circleRef.current = circle;
    } else {
      circleRef.current.setLatLng([parsed.lat, parsed.lng]);
    }

    const last = lastEmittedRef.current;
    const fromMapInteraction =
      last !== null &&
      Math.abs(Number(last.latitude) - parsed.lat) < 1e-9 &&
      Math.abs(Number(last.longitude) - parsed.lng) < 1e-9;

    if (fromMapInteraction) {
      lastEmittedRef.current = null;
    } else {
      map.setView([parsed.lat, parsed.lng], COORD_ZOOM);
    }
  }, [latitude, longitude, pickPoint]);

  useEffect(() => {
    return () => {
      const controller = searchAbortRef.current;
      searchAbortRef.current = null;
      controller?.abort();
    };
  }, []);

  const handleSearch = useCallback(async () => {
    const q = query.trim();
    if (!q) return;

    const parsed = parseCoordInput(q);
    if (parsed) {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearching(false);
      setResults([]);
      applyCoords(parsed.lat, parsed.lng);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearching(true);

    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=id&q=${encodeURIComponent(q)}`,
        { signal: controller.signal },
      );
      if (!response.ok) {
        throw new Error(`Nominatim request failed with status ${response.status}`);
      }
      const data: unknown = await response.json();
      if (controller.signal.aborted) return;
      const places = parseNominatimResults(data);
      setResults(places);
      if (places.length === 0) {
        toast.error('Lokasi tidak ditemukan');
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast.error('Gagal mencari lokasi. Coba lagi.');
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setSearching(false);
      }
    }
  }, [applyCoords, query]);

  const handleSelectPlace = (place: PlaceResult) => {
    setResults([]);
    setQuery(place.displayName);
    applyCoords(place.lat, place.lon);
  };

  const handleLocate = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      toast.error('Lokasi tidak tersedia di perangkat ini');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        setResults([]);
        applyCoords(position.coords.latitude, position.coords.longitude);
      },
      (error) => {
        setLocating(false);
        if (error.code === 1) {
          toast.error('Akses lokasi ditolak. Izinkan lokasi di browser untuk menggunakan fitur ini.');
        } else if (error.code === 2) {
          toast.error('Lokasi tidak tersedia saat ini.');
        } else if (error.code === 3) {
          toast.error('Waktu pencarian lokasi habis.');
        } else {
          toast.error('Gagal menentukan lokasi.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  }, [applyCoords]);

  const handleClear = useCallback(() => {
    setResults([]);
    lastEmittedRef.current = null;
    onChangeRef.current({ latitude: '', longitude: '' });
  }, []);

  return (
    <div className="relative isolate z-0 overflow-visible rounded-lg border border-input bg-background text-foreground dark:border-gray-800 dark:bg-gray-900">
      <div className="relative z-10 flex flex-wrap items-center gap-1.5 border-b border-input bg-background p-2 dark:border-gray-800 dark:bg-gray-900">
        <div className="relative min-w-[12rem] flex-1">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleSearch();
              } else if (event.key === 'Escape') {
                setResults([]);
              }
            }}
            placeholder="Cari alamat atau tempel link Google Maps / koordinat..."
            aria-label="Cari alamat atau koordinat"
            className="h-8 pr-8 text-xs"
            data-caps="off"
          />
          {searching && (
            <Loader2 className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs"
          onClick={() => void handleSearch()}
          disabled={searching || !query.trim()}
        >
          {searching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Search className="h-3.5 w-3.5" />
          )}
          <span>Cari</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs"
          onClick={handleLocate}
          disabled={locating}
        >
          {locating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5" />
          )}
          <span>Lokasi Saya</span>
        </Button>

        {hasCoords && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
            onClick={handleClear}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Hapus Pin</span>
          </Button>
        )}

        {results.length > 0 && (
          <div className="absolute left-2 right-2 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-md border border-input bg-popover text-popover-foreground shadow-lg dark:border-gray-700 dark:bg-gray-900">
            {results.map((place, index) => (
              <button
                key={`${place.lat}-${place.lon}-${index}`}
                type="button"
                onClick={() => handleSelectPlace(place)}
                className="flex w-full items-start gap-2 px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                <span className="line-clamp-2">{place.displayName}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        ref={mapContainerRef}
        className={`relative z-0 w-full overflow-hidden rounded-b-lg bg-muted dark:bg-gray-900 ${heightClass}`}
      />
    </div>
  );
}
