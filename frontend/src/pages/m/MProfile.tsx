import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Loader2 } from 'lucide-react';
import { authService, usersService } from '../../services/users.service';
import { useMe } from './MobileShell';

/** IGDERP-373: Stitch Profil — ESS banner, Data kepegawaian (BE1), Kontak + atasan. */
export default function MProfile() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me, isLoading } = useMe();
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState({ cur: '', next: '' });
  const [msg, setMsg] = useState('');
  const [showPw, setShowPw] = useState(false);

  const name = me?.employee?.fullName || me?.fullName || me?.email || '-';
  const outlet = me?.employee?.branch || me?.userBranches?.[0]?.branch?.name || '';
  const nip = me?.employee?.nip || '';
  const emp = me?.employee;
  const hireDate = emp?.hireDate
    ? new Date(emp.hireDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
    : '-';

  const savePhone = useMutation({
    mutationFn: () => usersService.update(me!.id, { phone }),
    onSuccess: () => {
      setEditing(false);
      setMsg('Nomor telepon tersimpan');
      qc.invalidateQueries({ queryKey: ['m-me'] });
    },
    onError: (e: any) => setMsg(e?.response?.data?.message || 'Gagal menyimpan'),
  });

  const changePw = useMutation({
    mutationFn: () =>
      authService.changePassword({ currentPassword: pw.cur, newPassword: pw.next }),
    onSuccess: () => {
      setPw({ cur: '', next: '' });
      setShowPw(false);
      // IGDERP-298: rotation clears the flag (BE cleared it too).
      qc.setQueryData(['m-me'], (old: any) =>
        old ? { ...old, mustChangePassword: false } : old,
      );
      setMsg('Password berhasil diganti');
    },
    onError: (e: any) => setMsg(e?.response?.data?.message || 'Gagal ganti password'),
  });

  const logout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    navigate('/m/login', { replace: true });
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="-mx-4 -mt-3">
      {/* IGDERP-373: ESS banner */}
      <div className="mx-4 mt-3 bg-ess-primary rounded-2xl p-5 text-white">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-ess-display text-xl font-bold leading-tight">{name}</h1>
            <p className="text-xs text-white/85 mt-1">
              {[emp?.position, outlet].filter(Boolean).join(' · ') || me?.email}
            </p>
            {!!nip && <p className="text-xs text-white/70 mt-0.5 font-ess-mono">NIP: {nip}</p>}
          </div>
          <div className="w-12 h-12 rounded-full bg-white/25 text-white font-ess-display font-bold flex items-center justify-center shrink-0">
            {name[0].toUpperCase()}
          </div>
        </div>
      </div>

      <div className="px-4 mt-3 space-y-3">
        {!!msg && (
          <p className="text-sm text-gray-700 bg-gray-100 rounded-xl px-3 py-2">{msg}</p>
        )}

        {/* IGDERP-298: generated-password accounts must rotate at first login. */}
        {(me as any)?.mustChangePassword === true && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
            <p className="text-sm font-bold text-amber-900">Akun memakai password sementara — wajib diganti sekarang.</p>
            <p className="text-xs text-amber-800 mt-1">Isi Ganti password di bawah — form sudah terbuka.</p>
          </div>
        )}

        {/* Data kepegawaian */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line">
          <h2 className="font-bold text-ess-ink">Data kepegawaian</h2>
          {[
            ['Divisi', emp?.division || '-'],
            ['Departemen', emp?.department || '-'],
            ['Lokasi Kerja', outlet || '-'],
            ['Tanggal Bergabung', hireDate],
            ['Status', emp?.employmentType === 'full-time' ? 'Karyawan Tetap' : emp?.employmentType || '-'],
          ].map(([k, v]) => (
            <div
              key={k}
              className="flex items-center justify-between py-2.5 border-b border-dashed border-ess-line last:border-0"
            >
              <span className="text-sm text-gray-500">{k}</span>
              <span className="text-sm font-semibold text-ess-ink text-right">{v}</span>
            </div>
          ))}
        </div>

        {/* Kontak */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line">
          <h2 className="font-bold text-ess-ink">Kontak</h2>
          {[
            ['Email', me?.email || '-'],
            ['Telepon', me?.employee?.phone || '-'],
            ['Atasan Langsung', emp?.manager || '-'],
          ].map(([k, v]) => (
            <div
              key={k}
              className="flex items-center justify-between py-2.5 border-b border-dashed border-ess-line last:border-0"
            >
              <span className="text-sm text-gray-500">{k}</span>
              <span className="text-sm font-semibold text-ess-ink text-right">{v}</span>
            </div>
          ))}
          <div className="pt-2 flex items-center justify-between">
            <button
              onClick={() => {
                setPhone(me?.employee?.phone || '');
                setEditing(!editing);
              }}
              className="text-xs font-bold text-gray-700 border border-gray-300 rounded-full px-3 py-1"
            >
              Ubah
            </button>
          </div>
          {editing && (
            <div className="pt-2 flex gap-2">
              <input
                data-caps='off'
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Nomor telepon baru"
                inputMode="tel"
                className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm"
              />
              <button
                onClick={() => savePhone.mutate()}
                disabled={savePhone.isPending}
                className="px-4 py-2 bg-ess-primary text-white rounded-xl text-sm font-bold disabled:opacity-50"
              >
                Simpan
              </button>
            </div>
          )}
        </div>

        {/* Ganti password */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-ess-line">
          <button
            onClick={() => setShowPw(!showPw)}
            className="w-full flex items-center justify-between"
          >
            <h2 className="font-bold text-ess-ink">Ganti password</h2>
            <ChevronRight className={`w-5 h-5 text-gray-400 transition ${showPw ? 'rotate-90' : ''}`} />
          </button>
          {(showPw || (me as any)?.mustChangePassword === true) && (
            <div className="pt-3 space-y-2">
              <input
                type="password"
                data-caps='off'
                value={pw.cur}
                onChange={(e) => setPw({ ...pw, cur: e.target.value })}
                placeholder="Password lama"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm"
              />
              <input
                type="password"
                data-caps='off'
                value={pw.next}
                onChange={(e) => setPw({ ...pw, next: e.target.value })}
                placeholder="Password baru (min. 6 karakter)"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm"
              />
              <button
                onClick={() => changePw.mutate()}
                disabled={changePw.isPending || pw.next.length < 6}
                className="w-full py-2.5 border border-gray-300 rounded-xl text-sm font-bold text-gray-800 disabled:opacity-50"
              >
                Ganti password
              </button>
            </div>
          )}
        </div>

        {/* Keluar */}
        <button
          onClick={logout}
          className="w-full bg-white rounded-2xl p-4 shadow-sm border border-ess-line text-red-600 font-bold text-center"
        >
          Keluar
        </button>
      </div>
    </div>
  );
}
