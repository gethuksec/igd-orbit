import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, ArrowLeft, KeyRound } from 'lucide-react';
import { api } from '../../services/api';

/** IGDERP-276d: mockup-faithful login — centered IGD Group logo, IGD Employee,
 *  EMAIL/PASSWORD labels, full-width Masuk, "Lupa password? Hubungi HRD".
 *  Email-first: step 1 checks first-login status, step 2a sets the
 *  employee's own password (auto-login), 2b is the normal password step. */
type Step = 'email' | 'password' | 'setup';

export default function MLogin() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const expired = params.get('expired') === '1';

  const storeSessionAndGo = (data: any) => {
    const token = data.accessToken || data.access_token;
    if (token) {
      localStorage.setItem('access_token', token);
      if (data.refreshToken || data.refresh_token) {
        localStorage.setItem('refresh_token', data.refreshToken || data.refresh_token);
      }
      if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
    }
    // Safety net — set-first-password clears the flag, so mustChange
    // normally never survives. Kept for accounts predating the flow.
    const mustChange = (data.user as any)?.mustChangePassword === true;
    navigate(mustChange ? '/m/profile' : params.get('next') || '/m', { replace: true });
  };

  const handleEmailNext = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.post('/auth/first-login-status', { email });
      const data = res.data?.data ?? res.data;
      setStep(data.isFirstLogin ? 'setup' : 'password');
    } catch (err: any) {
      setError(
        err.response?.status === 404 ? 'Email tidak terdaftar' : err.response?.data?.message || 'Email tidak valid',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.post('/auth/login', { email, password });
      const data = res.data?.data ?? res.data;
      storeSessionAndGo(data);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Email atau kata sandi salah');
    } finally {
      setBusy(false);
    }
  };

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi tidak sama');
      return;
    }
    if (newPassword.length < 8) {
      setError('Kata sandi minimal 8 karakter');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post('/auth/set-first-password', { email, newPassword });
      const data = res.data?.data ?? res.data;
      storeSessionAndGo(data);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Gagal membuat kata sandi');
    } finally {
      setBusy(false);
    }
  };

  const backToEmail = () => {
    setStep('email');
    setError('');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="min-h-dvh bg-[#FAFAFA] flex flex-col items-center px-9 pt-14 pb-8">
      <img
        src="/logo/igd-group.png"
        alt="IGD Group Logo"
        className="h-24 w-auto object-contain"
      />
      <h1 className="mt-5 font-ess-display text-[27px] font-bold text-ess-ink">IGD Employee</h1>
      <p className="mt-1 text-sm text-gray-500">Masuk dengan akun IGD-ERP kamu</p>

      {step === 'email' && (
        <form onSubmit={handleEmailNext} className="w-full mt-8">
          {expired && (
            <p className="text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mb-3">
              Sesi berakhir — masuk kembali
            </p>
          )}
          {error && (
            <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>
          )}
          <div>
            <label className="block text-xs font-semibold tracking-wider text-gray-500 mb-1.5">
              EMAIL
            </label>
            <input
              type="email"
              data-caps='off'
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-gray-200 rounded-[10px] text-base text-gray-900"
              required
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full mt-6 py-3 bg-ess-primary text-white rounded-[10px] font-semibold text-base disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-5 h-5 animate-spin" />}
            Lanjut
          </button>
          <p className="mt-5 text-sm text-gray-500 text-center">Lupa password? Hubungi HRD</p>
        </form>
      )}

      {step === 'password' && (
        <form onSubmit={handleLogin} className="w-full mt-8">
          {error && (
            <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>
          )}
          <button
            type="button"
            onClick={backToEmail}
            className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-500"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="truncate max-w-[260px]">{email}</span>
          </button>
          <div>
            <label className="block text-xs font-semibold tracking-wider text-gray-500 mb-1.5">
              PASSWORD
            </label>
            <input
              type="password"
              data-caps='off'
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-gray-200 rounded-[10px] text-base text-gray-900"
              required
              autoFocus
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full mt-6 py-3 bg-ess-primary text-white rounded-[10px] font-semibold text-base disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-5 h-5 animate-spin" />}
            Masuk
          </button>
          <p className="mt-5 text-sm text-gray-500 text-center">Lupa password? Hubungi HRD</p>
        </form>
      )}

      {step === 'setup' && (
        <form onSubmit={handleSetup} className="w-full mt-8">
          {error && (
            <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>
          )}
          <button
            type="button"
            onClick={backToEmail}
            className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-500"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="truncate max-w-[260px]">{email}</span>
          </button>
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-[10px] px-4 py-3 mb-4 flex items-start gap-2">
            <KeyRound className="w-4 h-4 mt-0.5 shrink-0 text-ess-primary" />
            Akun baru — buat kata sandi kamu untuk login pertama kali.
          </p>
          <div>
            <label className="block text-xs font-semibold tracking-wider text-gray-500 mb-1.5">
              PASSWORD BARU
            </label>
            <input
              type="password"
              data-caps='off'
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-gray-200 rounded-[10px] text-base text-gray-900"
              required
              minLength={8}
              autoFocus
            />
            <p className="mt-1.5 text-xs text-gray-400">
              Min. 8 karakter: huruf besar + kecil + angka + karakter khusus.
            </p>
          </div>
          <div className="mt-4">
            <label className="block text-xs font-semibold tracking-wider text-gray-500 mb-1.5">
              KONFIRMASI PASSWORD
            </label>
            <input
              type="password"
              data-caps='off'
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-gray-200 rounded-[10px] text-base text-gray-900"
              required
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full mt-6 py-3 bg-ess-primary text-white rounded-[10px] font-semibold text-base disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-5 h-5 animate-spin" />}
            Buat password & masuk
          </button>
        </form>
      )}
    </div>
  );
}
