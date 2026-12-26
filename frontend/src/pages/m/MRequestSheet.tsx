import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, Loader2, Paperclip, X } from 'lucide-react';
import { hrService } from '../../services/hr.service';
import { liburService } from '../../services/libur.service';
import { leaveTypesService } from '../../services/leave-types.service';
import { shiftsService } from '../../services/shifts.service';
import { authService, usersService } from '../../services/users.service';
import { todayWib } from '../../utils/format';
import { useMe } from './MobileShell';
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';

export type SheetActivity = 'shift' | 'lembur' | 'cuti' | 'libur' | 'presensi' | 'password';

const ACT_LABEL: Record<SheetActivity, string> = {
  shift: 'Tukar Shift',
  lembur: 'Lembur',
  cuti: 'Cuti',
  libur: 'Libur',
  presensi: 'Presensi',
  password: 'Ganti Password',
};

const inputCls =
  'w-full px-3 py-2.5 bg-white border border-gray-300 rounded-xl text-sm text-ess-ink';

function Field({ label, required, children }: { label: string; required?: boolean; children: any }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-gray-600 mb-1">
        {label} {required && <span className="text-ess-error">*</span>}
      </span>
      {children}
    </label>
  );
}

/** IGDERP-373: Stitch Buat Pengajuan bottom sheet — dynamic form per activity. */
export default function MRequestSheet({
  activity: initial,
  onClose,
}: {
  activity: SheetActivity;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const [act, setAct] = useState<SheetActivity>(initial);
  const [date, setDate] = useState(() => todayWib());
  const [dateEnd, setDateEnd] = useState(() => todayWib());
  const [timeStart, setTimeStart] = useState('18:00');
  const [timeEnd, setTimeEnd] = useState('20:00');
  const [leaveType, setLeaveType] = useState('');
  const [shiftFrom, setShiftFrom] = useState('');
  const [shiftTo, setShiftTo] = useState('');
  const [buddy, setBuddy] = useState('');
  const [note, setNote] = useState('');
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [newPwd2, setNewPwd2] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');

  const { data: leaveTypes } = useQuery({
    queryKey: ['m-leave-types'],
    queryFn: () => leaveTypesService.getActiveOptions(),
    enabled: act === 'cuti',
    staleTime: 300_000,
    retry: false,
  });
  const { data: shifts } = useQuery({
    queryKey: ['m-shifts'],
    queryFn: () => shiftsService.getAll({ limit: 50 }),
    enabled: act === 'shift',
    staleTime: 300_000,
    retry: false,
  });
  const { data: users } = useQuery({
    queryKey: ['m-users-100'],
    queryFn: () => usersService.getAll({ limit: 100 }),
    enabled: act === 'shift',
    staleTime: 300_000,
    retry: false,
  });

  const shiftOpts: any[] = useMemo(() => {
    const d: any = shifts;
    return d?.data ?? (Array.isArray(d) ? d : []);
  }, [shifts]);
  const typeOpts: any[] = useMemo(() => {
    const d: any = leaveTypes;
    return d?.data ?? (Array.isArray(d) ? d : []);
  }, [leaveTypes]);
  const userOpts: any[] = useMemo(() => {
    const d: any = users;
    const arr = d?.data ?? (Array.isArray(d) ? d : []);
    return arr.filter((u: any) => u.id !== me?.id);
  }, [users, me]);

  const submit = useMutation({
    mutationFn: async () => {
      if (act === 'cuti') {
        if (!leaveType || !date || !dateEnd || !note.trim()) throw new Error('Lengkapi jenis, tanggal, dan keterangan');
        let attachment_url: string | undefined;
        if (file) {
          const up = await hrService.uploadLeaveAttachment(file);
          attachment_url = up.url;
        }
        return hrService.requestLeave({ leave_type: leaveType, start_date: date, end_date: dateEnd, reason: note.trim(), attachment_url });
      }
      if (act === 'lembur') {
        if (!date || !note.trim()) throw new Error('Lengkapi tanggal dan alasan');
        const [sh, sm] = timeStart.split(':').map(Number);
        const [eh, em] = timeEnd.split(':').map(Number);
        const hours = (eh * 60 + em - (sh * 60 + sm)) / 60;
        if (!(hours > 0)) throw new Error('Jam selesai harus setelah jam mulai');
        const empId = me?.employee?.id;
        if (!empId) throw new Error('Akun belum terhubung ke data karyawan');
        const att = await hrService.getAttendances({ employeeId: empId, startDate: date, endDate: date });
        const rec = (att as any)?.data?.[0];
        if (!rec?.id) throw new Error('Belum ada absensi pada tanggal ini');
        return hrService.requestOvertime({ attendance_id: rec.id, requested_hours: Math.round(hours * 100) / 100, reason: note.trim(), requested_date: date });
      }
      if (act === 'shift') {
        if (!date || !shiftFrom || !shiftTo || !buddy) throw new Error('Lengkapi tanggal, shift, dan rekan pengganti');
        return hrService.requestShiftSwap({ target_employee_id: buddy, date, from_shift_id: shiftFrom, to_shift_id: shiftTo, reason: note.trim() || undefined });
      }
      if (act === 'libur') {
        if (!date) throw new Error('Pilih tanggal libur');
        const empId = (me as any)?.employee?.id;
        if (!empId) throw new Error('Akun belum terhubung ke data karyawan');
        return liburService.createRequest({ employeeId: empId, date });
      }
      if (act === 'presensi') {
        if (!date || (!timeStart && !timeEnd) || !note.trim()) throw new Error('Lengkapi tanggal, koreksi jam, dan keterangan');
        let photoUrl: string | undefined;
        if (file) {
          const up = await hrService.uploadSelfie(file);
          photoUrl = up.url;
        }
        const iso = (t: string) => (t ? `${date}T${t}:00+07:00` : undefined);
        return hrService.createCorrection({ date, correctClockIn: iso(timeStart), correctClockOut: iso(timeEnd), reason: note.trim(), photoUrl });
      }
      // password
      if (!curPwd || !newPwd) throw new Error('Isi password lama dan baru');
      if (newPwd !== newPwd2) throw new Error('Konfirmasi password tidak sama');
      if (newPwd.length < 8) throw new Error('Password baru minimal 8 karakter');
      return authService.changePassword({ currentPassword: curPwd, newPassword: newPwd });
    },
    onSuccess: () => {
      setErr('');
      setDone(true);
      queryClient.invalidateQueries({ queryKey: ['m-my-leaves'] });
      queryClient.invalidateQueries({ queryKey: ['m-my-libur-list'] });
    },
    onError: (e: any) => {
      setErr(e?.response?.data?.message || e?.message || 'Gagal mengirim pengajuan');
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-[480px] max-h-[92dvh] bg-white rounded-t-[20px] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-lg font-bold text-ess-ink">Buat Pengajuan</h2>
          <button onClick={onClose} aria-label="Tutup" className="w-9 h-9 grid place-items-center rounded-full bg-gray-100">
            <X className="w-5 h-5 text-gray-700" />
          </button>
        </div>
        {done ? (
          <div className="px-5 py-10 flex flex-col items-center text-center">
            <CheckCircle2 className="w-16 h-16 text-ess-success" />
            <p className="mt-3 text-lg font-bold text-ess-ink">Pengajuan Terkirim</p>
            <p className="mt-1 text-sm text-gray-500">Pengajuan Anda menunggu persetujuan atasan.</p>
            <button onClick={onClose} className="mt-6 w-full py-3 bg-ess-primary text-white rounded-xl font-bold">
              Selesai
            </button>
          </div>
        ) : (
          <>
            <div className="px-5 pb-4 space-y-4 overflow-y-auto flex-1">
              <Field label="Aktivitas" required>
                <div className="relative">
                  <FormSelect value={act} onChange={(e) => { setAct(e.target.value as SheetActivity); setErr(''); }}>
                    {(Object.keys(ACT_LABEL) as SheetActivity[]).map((a) => (
                      <option key={a} value={a}>{ACT_LABEL[a]}</option>
                    ))}
                  </FormSelect>
                  <ChevronDown className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </Field>

              {act === 'shift' && (
                <>
                  <Field label="Tanggal Shift" required>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Shift Awal">
                      <FormSelect value={shiftFrom} onChange={(e) => setShiftFrom(e.target.value)}>
                        <option value="">Pilih</option>
                        {shiftOpts.map((s: any) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.clockIn}–{s.clockOut})</option>
                        ))}
                      </FormSelect>
                    </Field>
                    <Field label="Shift Tujuan">
                      <FormSelect value={shiftTo} onChange={(e) => setShiftTo(e.target.value)}>
                        <option value="">Pilih</option>
                        {shiftOpts.map((s: any) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.clockIn}–{s.clockOut})</option>
                        ))}
                      </FormSelect>
                    </Field>
                  </div>
                  <Field label="Rekan Pengganti" required>
                    <FormSelect value={buddy} onChange={(e) => setBuddy(e.target.value)}>
                      <option value="">Pilih karyawan</option>
                      {userOpts.map((u: any) => (
                        <option key={u.id} value={u.employee?.id ?? u.id}>{u.employee?.fullName || u.name || u.email}</option>
                      ))}
                    </FormSelect>
                  </Field>
                </>
              )}

              {act === 'lembur' && (
                <>
                  <Field label="Tanggal Lembur" required>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Jam Mulai">
                      <input type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="Jam Selesai">
                      <input type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} className={inputCls} />
                    </Field>
                  </div>
                </>
              )}

              {act === 'cuti' && (
                <>
                  <Field label="Jenis Cuti" required>
                    <FormSelect value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
                      <option value="">Pilih jenis cuti</option>
                      {typeOpts.map((t: any) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </FormSelect>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Tanggal Mulai" required>
                      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="Tanggal Selesai" required>
                      <input type="date" value={dateEnd} min={date} onChange={(e) => setDateEnd(e.target.value)} className={inputCls} />
                    </Field>
                  </div>
                </>
              )}

              {act === 'libur' && (
                <Field label="Tanggal Libur" required>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                </Field>
              )}

              {act === 'presensi' && (
                <>
                  <Field label="Tanggal Presensi" required>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Koreksi Clock In">
                      <input type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="Koreksi Clock Out">
                      <input type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} className={inputCls} />
                    </Field>
                  </div>
                </>
              )}

              {act === 'password' && (
                <>
                  <Field label="Password Lama" required>
                    <input type="password" data-caps='off' value={curPwd} onChange={(e) => setCurPwd(e.target.value)} className={inputCls} autoComplete="current-password" />
                  </Field>
                  <Field label="Password Baru" required>
                    <input type="password" data-caps='off' value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className={inputCls} autoComplete="new-password" />
                  </Field>
                  <Field label="Konfirmasi Password Baru" required>
                    <input type="password" data-caps='off' value={newPwd2} onChange={(e) => setNewPwd2(e.target.value)} className={inputCls} autoComplete="new-password" />
                  </Field>
                </>
              )}

              {act !== 'password' && (
                <Field label="Keterangan" required={act !== 'libur'}>
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Alasan singkat..." className={`${inputCls} resize-none`} />
                </Field>
              )}

              {(act === 'cuti' || act === 'presensi') && (
                <div>
                  <span className="block text-xs font-semibold text-gray-600 mb-1">Lampiran</span>
                  <label className="flex items-center gap-3 border-[1.5px] border-dashed border-gray-300 rounded-xl px-4 py-4 bg-gray-50 cursor-pointer">
                    <Paperclip className="w-5 h-5 text-ess-primary shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ess-ink truncate">{file ? file.name : 'Unggah lampiran'}</span>
                      <span className="block text-xs text-gray-400">JPG, PNG, atau PDF (maks. 5 MB)</span>
                    </span>
                    <input type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </label>
                </div>
              )}

              {!!err && <p className="text-sm text-ess-error bg-red-50 rounded-xl px-3 py-2">{err}</p>}
            </div>
            <div className="px-5 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-ess-line grid grid-cols-2 gap-3 bg-white">
              <button onClick={onClose} className="py-3 border border-gray-300 rounded-xl font-semibold text-ess-ink">
                Batal
              </button>
              <button
                onClick={() => submit.mutate()}
                disabled={submit.isPending}
                className="py-3 bg-ess-primary text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {submit.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                {act === 'password' ? 'Simpan' : 'Kirim Pengajuan'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
