import { useState, useEffect } from 'react';
import { BreadcrumbHeader } from '@/components/shared';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { User, Mail, Phone, Calendar, Edit, Save, Loader2, Shield, Lock, CheckCircle } from 'lucide-react';
import { usersService, authService } from '../../services/users.service';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';

export default function Profile() {
  const queryClient = useQueryClient();
  
  // Get current user from localStorage
  const getUser = () => {
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) return JSON.parse(userStr);
    } catch {
      // Ignore
    }
    return null;
  };

  const currentUser = getUser();
  const userId = currentUser?.id;

  const { data: user, isLoading } = useQuery({
    queryKey: ['user', userId],
    queryFn: () => usersService.getById(userId!),
    enabled: !!userId,
  });

  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    email: '',
  });

  // Update form data when user loads
  useEffect(() => {
    if (user) {
      setFormData({
        fullName: user.fullName || '',
        phone: user.phone || '',
        email: user.email || '',
      });
    }
  }, [user]);

  const updateMutation = useMutation({
    mutationFn: (data: { fullName?: string; phone?: string }) => 
      usersService.update(userId!, data),
    onSuccess: () => {
      toast.success('Profile berhasil diupdate');
      queryClient.invalidateQueries({ queryKey: ['user', userId] });
      setIsEditing(false);
      // Update localStorage
      if (user) {
        const updatedUser = { ...currentUser, ...formData };
        localStorage.setItem('user', JSON.stringify(updatedUser));
      }
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal mengupdate profile');
    },
  });

  const handleSave = () => {
    updateMutation.mutate({
      fullName: formData.fullName,
      phone: formData.phone || undefined,
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 text-red-600 dark:text-red-400 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500 dark:text-gray-400">User tidak ditemukan</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <BreadcrumbHeader title="Profile Saya" subtitle="Kelola informasi profile Anda" />

      {/* IGDERP-298: generated-password accounts must rotate at first login. */}
      {(user?.mustChangePassword ?? currentUser?.mustChangePassword) === true && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 p-4 text-sm text-amber-900 dark:text-amber-200">
          <p className="font-semibold">Akun Anda memakai password sementara — wajib diganti sekarang.</p>
          <p className="mt-1">Isi form Ubah Password di bawah. Sampai diganti, Anda akan diarahkan kembali ke halaman ini setiap login.</p>
        </div>
      )}

      {/* Profile Card */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <User className="w-5 h-5" />
            Informasi Pribadi
          </h2>
          {!isEditing && (
            <button
              onClick={() => setIsEditing(true)}
              className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
            >
              <Edit className="w-4 h-4" />
              Edit
            </button>
          )}
        </div>

        <div className="space-y-4">
          {/* Email (Read-only) */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-2">
              <Mail className="w-4 h-4" />
              Email
            </label>
            <input
              type="email"
              data-caps='off'
              value={formData.email}
              disabled
              className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-950 text-gray-600 dark:text-gray-400 cursor-not-allowed"
            />
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Email tidak dapat diubah</p>
          </div>

          {/* Full Name */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
              Nama Lengkap <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            {isEditing ? (
              <Input
                type="text"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                required
                className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all"
                placeholder="Masukkan nama lengkap"
              />
            ) : (
              <div className="px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-950">
                {user.fullName || '-'}
              </div>
            )}
          </div>

          {/* Phone */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-2">
              <Phone className="w-4 h-4" />
              Nomor Telepon
            </label>
            {isEditing ? (
              <input
                type="tel"
                data-caps='off'
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all"
                placeholder="081234567890"
              />
            ) : (
              <div className="px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-950">
                {user.phone || '-'}
              </div>
            )}
          </div>

          {/* Roles */}
          {user.roles && user.roles.length > 0 && (
            <div>
              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-2">
                <Shield className="w-4 h-4" />
                Roles
              </label>
              <div className="flex flex-wrap gap-2">
                {Array.isArray(user.roles) && user.roles.length > 0 && 
                  user.roles.map((userRoleOrCode: any) => {
                    // Handle both formats: UserRole object or string (role code)
                    const roleCode = typeof userRoleOrCode === 'string' 
                      ? userRoleOrCode 
                      : userRoleOrCode?.role?.code || userRoleOrCode?.code;
                    const roleName = typeof userRoleOrCode === 'string'
                      ? userRoleOrCode
                      : userRoleOrCode?.role?.name || userRoleOrCode?.name || roleCode;
                    
                    return (
                      <span
                        key={roleCode || userRoleOrCode}
                        className="px-3 py-1 bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 rounded-full text-sm font-medium"
                      >
                        {roleName}
                      </span>
                    );
                  })
                }
                {(!user.roles || (Array.isArray(user.roles) && user.roles.length === 0)) && (
                  <span className="text-sm text-gray-500 dark:text-gray-400 italic">Tidak ada role</span>
                )}
              </div>
            </div>
          )}

          {/* Created At */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-2">
              <Calendar className="w-4 h-4" />
              Tanggal Bergabung
            </label>
            <div className="px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-950">
              {new Date(user.createdAt).toLocaleDateString('id-ID', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </div>
          </div>
        </div>

        {/* Save/Cancel Buttons */}
        {isEditing && (
          <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <button
              onClick={() => {
                setIsEditing(false);
                setFormData({
                  fullName: user.fullName || '',
                  phone: user.phone || '',
                  email: user.email || '',
                });
              }}
              className="px-6 py-3 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-semibold"
            >
              Batal
            </button>
            <button
              onClick={handleSave}
              disabled={updateMutation.isPending}
              className="px-6 py-3 bg-gradient-to-r from-red-600 to-red-500 text-white rounded-lg hover:from-red-700 hover:to-red-600 transition-all font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save className="w-5 h-5" />
                  Simpan Perubahan
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Password Change Card */}
      <PasswordChangeSection user={user} onPasswordChanged={() => queryClient.invalidateQueries({ queryKey: ['user', userId] })} />
    </div>
  );
}

function PasswordChangeSection({ user, onPasswordChanged }: { user: any; onPasswordChanged: () => void }) {
  const canChange = user?.canChangePassword !== false;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const changeMutation = useMutation({
    mutationFn: (data: { currentPassword: string; newPassword: string }) =>
      authService.changePassword(data),
    onSuccess: (result) => {
      if (result.status === 'approved') {
        toast.success('Password berhasil diubah!');
        // IGDERP-298: clear the rotation flag locally (BE already cleared it).
        try {
          const raw = localStorage.getItem('user');
          if (raw) {
            const stored = JSON.parse(raw);
            if (stored?.mustChangePassword) {
              localStorage.setItem('user', JSON.stringify({ ...stored, mustChangePassword: false }));
            }
          }
        } catch {
          // Ignore
        }
      } else if (result.status === 'pending') {
        toast.success('Permintaan perubahan password telah dikirim dan menunggu persetujuan');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onPasswordChanged();
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal mengubah password');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Konfirmasi password tidak cocok');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('Password minimal 8 karakter');
      return;
    }
    changeMutation.mutate({ currentPassword, newPassword });
  };

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6 space-y-6">
      <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
        <Lock className="w-5 h-5" />
        {canChange ? 'Ubah Password' : 'Permintaan Ubah Password'}
      </h2>
      {canChange ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">Anda dapat mengubah password sendiri. Password akan langsung diterapkan.</p>
      ) : (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Anda tidak diizinkan mengubah password sendiri. Isi form di bawah untuk mengirim permintaan ke atasan Anda.
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Password Saat Ini</label>
          <input
            type="password"
            data-caps='off'
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all"
            placeholder="Masukkan password saat ini"
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Password Baru</label>
            <input
              type="password"
              data-caps='off'
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all"
              placeholder="Minimal 8 karakter"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Konfirmasi Password Baru</label>
            <input
              type="password"
              data-caps='off'
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all"
              placeholder="Ulangi password baru"
            />
          </div>
        </div>
        <div className="text-xs text-gray-500 dark:text-gray-400 space-y-1">
          <p>Password harus mengandung: minimal 8 karakter, huruf besar, huruf kecil, angka, dan karakter spesial</p>
        </div>
        <button
          type="submit"
          disabled={changeMutation.isPending}
          className="px-6 py-3 bg-gradient-to-r from-red-600 to-red-500 text-white rounded-lg hover:from-red-700 hover:to-red-600 transition-all font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {changeMutation.isPending ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              {canChange ? 'Mengubah...' : 'Mengirim...'}
            </>
          ) : (
            <>
              <CheckCircle className="w-5 h-5" />
              {canChange ? 'Ubah Password' : 'Kirim Permintaan'}
            </>
          )}
        </button>
      </form>
    </div>
  );
}

