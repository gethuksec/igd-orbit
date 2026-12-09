import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Loader2, X } from 'lucide-react';
import { hrService } from '../../services/hr.service';
import { usersService } from '../../services/users.service';
import { useMe } from './MobileShell';

function compressImage(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas tidak didukung'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Kompresi gagal'))), 'image/jpeg', 0.85);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => reject(new Error('Foto tidak terbaca'));
    img.src = url;
  });
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('GPS tidak tersedia'));
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000 });
  });
}

/** IGDERP-373: Stitch Clock In/Out bottom sheet — selfie wajib + catatan. */
export default function MClockSheet({
  mode,
  schedule,
  onClose,
}: {
  mode: 'in' | 'out';
  schedule: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  // IGDERP-373 parity: clock-in validates against employee.branch_id, not the
  // role branch — resolve the outlet from the employee record like desktop.
  const { data: myUser } = useQuery({
    queryKey: ['m-my-employee', me?.id],
    queryFn: () => usersService.getById(me!.id),
    enabled: !!me?.id,
    staleTime: 300_000,
    retry: false,
  });
  const myEmp: any = (myUser as any)?.data ?? myUser;
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [doneAt, setDoneAt] = useState('');
  const [err, setErr] = useState('');

  const title = mode === 'in' ? 'Clock In' : 'Clock Out';
  const dateLine = `${new Date().toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} • Jadwal ${schedule}`;

  const submit = useMutation({
    mutationFn: async () => {
      if (!photo) throw new Error('Foto selfie wajib diisi');
      const branchId =
        myEmp?.employee?.branch?.id || me?.userBranches?.[0]?.branchId;
      if (!branchId) throw new Error('Akun belum terhubung ke outlet');
      const pos = await getPosition().catch(() => null);
      const blob = await compressImage(photo);
      const { url } = await hrService.uploadSelfie(new File([blob], 'selfie.jpg', { type: 'image/jpeg' }));
      const base = {
        branch_id: branchId,
        method: 'mobile' as const,
        photoUrl: url,
        ...(note.trim() ? { notes: note.trim() } : {}),
        ...(pos ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude } : {}),
      };
      if (mode === 'in') return hrService.clockIn({ ...base, clock_in_location: 'mobile' });
      return hrService.clockOut({ ...base, clock_out_location: 'mobile' });
    },
    onSuccess: () => {
      setErr('');
      setDoneAt(new Date().toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
      queryClient.invalidateQueries({ queryKey: ['m-today'] });
      queryClient.invalidateQueries({ queryKey: ['m-month-att'] });
    },
    onError: (e: any) => {
      setErr(e?.response?.data?.message || e?.message || `Gagal ${title}`);
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/55" onClick={onClose} />
      <div className="relative w-full max-w-[480px] max-h-[92dvh] bg-white rounded-t-2xl flex flex-col overflow-hidden">
        <div className="flex items-start justify-between px-5 pt-4">
          <div>
            <h2 className="text-lg font-bold text-ess-ink">{title}</h2>
            <p className="text-xs text-gray-500 mt-0.5">{dateLine}</p>
          </div>
          <button onClick={onClose} aria-label="Tutup" className="w-10 h-10 grid place-items-center rounded-full bg-gray-100">
            <X className="w-5 h-5 text-gray-700" />
          </button>
        </div>
        {doneAt ? (
          <div className="px-5 py-10 flex flex-col items-center text-center">
            <CheckCircle2 className="w-16 h-16 text-ess-success" />
            <p className="mt-3 text-lg font-bold text-ess-ink">{title} Berhasil</p>
            <p className="mt-1 text-sm text-gray-500">{doneAt} WIB</p>
            <button onClick={onClose} className="mt-6 w-full py-3 bg-ess-primary text-white rounded-xl font-bold">
              Selesai
            </button>
          </div>
        ) : (
          <>
            <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">
              <div>
                <span className="block text-xs font-semibold text-gray-600 mb-1">
                  Foto Selfie <span className="text-ess-error">*</span>
                </span>
                {preview ? (
                  <div className="relative rounded-xl overflow-hidden border border-ess-line">
                    <img src={preview} alt="Selfie" className="w-full max-h-56 object-cover" />
                    <button
                      onClick={() => { setPhoto(null); setPreview(null); }}
                      className="absolute top-2 right-2 px-3 py-1.5 bg-black/60 text-white text-xs font-bold rounded-full"
                    >
                      Ulangi
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="w-full rounded-xl border-[1.5px] border-dashed border-ess-primary/60 py-6 flex flex-col items-center gap-1 bg-white"
                  >
                    <Camera className="w-7 h-7 text-ess-primary" />
                    <span className="text-sm font-semibold text-ess-ink">Ketuk untuk foto selfie</span>
                    <span className="text-xs text-gray-400">Kamera depan terbuka otomatis</span>
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setPhoto(f);
                      setPreview(URL.createObjectURL(f));
                    }
                  }}
                />
              </div>
              <label className="block">
                <span className="block text-xs font-semibold text-gray-600 mb-1">Catatan / Alasan</span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder="Catatan tambahan (opsional)"
                  className="w-full px-3 py-2.5 bg-white border border-gray-300 rounded-xl text-sm resize-none"
                />
              </label>
              {!!err && <p className="text-sm text-ess-error bg-red-50 rounded-xl px-3 py-2">{err}</p>}
            </div>
            <div className="px-5 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-ess-line grid grid-cols-[1fr_1.4fr] gap-3 bg-white">
              <button onClick={onClose} className="py-3 border border-gray-300 rounded-xl font-semibold text-ess-ink">
                Batal
              </button>
              <button
                onClick={() => submit.mutate()}
                disabled={submit.isPending}
                className="py-3 bg-ess-primary text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {submit.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                {title}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
