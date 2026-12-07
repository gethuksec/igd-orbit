import { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Edit,
  ArrowLeft,
  Users,
  Phone,
  Mail,
  MapPin,
  Loader2,
  Award,
  Crown,
  Building2,
  FileText,
  ShoppingCart,
  Wrench,
  Plus,
  MessageCircle,
  TrendingUp,
  Package,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import { customersService } from '../../services/customers.service';
import { salesService } from '../../services/sales.service';
import { api } from '../../services/api';

export default function CustomerDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  const { data: customer, isLoading, error } = useQuery({
    queryKey: ['customer', id],
    queryFn: () => customersService.getById(id!),
    enabled: !!id,
    retry: 1,
  });

  const { data: transactions } = useQuery({
    queryKey: ['customer-transactions', id],
    queryFn: async () => {
      try {
        const response = await api.get(`/customers/${id}/transactions?page=1&limit=10`);
        return response.data;
      } catch {
        return { data: [], meta: { total: 0, page: 1, limit: 10, totalPages: 0 } };
      }
    },
    enabled: !!id,
  });

  // Deposit ledger + balance
  const { data: depositHistory } = useQuery({
    queryKey: ['customer-deposits', id],
    queryFn: async () => {
      try {
        const res = await salesService.getDepositHistory(id!);
        return res;
      } catch {
        return { data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } };
      }
    },
    enabled: !!id,
  });
  const depositEntries = depositHistory?.data || [];
  const [depositFilter, setDepositFilter] = useState<'all' | 'in' | 'out'>('all');
  const filteredDeposits = depositEntries.filter((d: any) =>
    depositFilter === 'all' ? true : d.amount > 0 ? depositFilter === 'in' : depositFilter === 'out',
  );
  const depositBalance = Number((customer as any)?.depositBalance || 0);

  const getTierColor = (tier: { code: string; name: string } | null | string) => {
    if (!tier) return 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600';
    const tierCode = typeof tier === 'string' ? tier : tier.code?.toUpperCase();
    switch (tierCode) {
      case 'PLATINUM':
        return 'bg-gradient-to-r from-purple-500 to-purple-600 text-white border-purple-600';
      case 'GOLD':
        return 'bg-gradient-to-r from-yellow-400 to-yellow-500 text-white border-yellow-500';
      case 'SILVER':
        return 'bg-gradient-to-r from-gray-300 to-gray-400 text-white border-gray-400';
      default:
        return 'bg-gradient-to-r from-blue-400 to-blue-500 text-white border-blue-500';
    }
  };

  const getTierIcon = (tier: { code: string; name: string } | null | string) => {
    if (!tier) return null;
    const tierCode = typeof tier === 'string' ? tier : tier.code?.toUpperCase();
    switch (tierCode) {
      case 'PLATINUM':
        return <Crown className="w-4 h-4" />;
      case 'GOLD':
        return <Award className="w-4 h-4" />;
      case 'SILVER':
        return <Award className="w-4 h-4" />;
      default:
        return null;
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full text-center py-12">
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm max-w-md mx-auto">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || 'Terjadi kesalahan saat memuat data pelanggan'}
          </p>
        </div>
        <button
          onClick={() => navigate('/customers')}
          className="mt-4 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium"
        >
          Kembali ke daftar pelanggan
        </button>
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="w-full text-center py-12">
        <p className="text-gray-600 dark:text-gray-400 text-lg">Pelanggan tidak ditemukan</p>
        <button
          onClick={() => navigate('/customers')}
          className="mt-4 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium"
        >
          Kembali ke daftar pelanggan
        </button>
      </div>
    );
  }

  const customerData = customer as any;

  return (
    <div className="w-full space-y-4">
      {/* Compact Header */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/customers')}
              className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 bg-gradient-to-br from-primary-500 to-primary-600 rounded-xl flex items-center justify-center text-white font-bold text-xl shadow-md">
                {customer.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{(customer as any).greeting ? `${(customer as any).greeting}, ${customer.name}` : customer.name}</h1>
                <div className="flex items-center gap-3 mt-1">
                  <span className="text-sm text-gray-500 dark:text-gray-400 font-mono">{customer.customerCode}</span>
                  <span className="text-xs px-2 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded">
                    {customer.customerType === 'retail' ? 'Retail' : customer.customerType === 'wholesale' ? 'Wholesale' : 'Corporate'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold border ${getTierColor(
                      customer.tier,
                    )}`}
                  >
                    {getTierIcon(customer.tier)}
                    {typeof customer.tier === 'object' && customer.tier !== null
                      ? customer.tier.name
                      : customer.tier || 'No Tier'}
                  </span>
                </div>
              </div>
            </div>
          </div>
          <Link to={`/customers/${id}/edit`}>
            <button className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 transition-all shadow-sm">
              <Edit className="w-4 h-4" />
              <span>Edit</span>
            </button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Main Content - Compact Cards */}
        <div className="lg:col-span-2 space-y-4">
          {/* Statistics Cards - Estetik */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Pembelian */}
            <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl shadow-lg p-5 text-white">
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 bg-white/20 rounded-lg">
                  <ShoppingCart className="w-5 h-5" />
                </div>
              </div>
              <p className="text-xs text-blue-100 mb-1">Pembelian</p>
              <p className="text-2xl font-bold">
                {transactions?.data?.filter((t: any) => t.type === 'sales').length || 0}
              </p>
              <p className="text-xs text-blue-100 mt-1">
                {(() => {
                  const salesTotal = transactions?.data
                    ?.filter((t: any) => t.type === 'sales')
                    .reduce((sum: number, t: any) => sum + (t.totalAmount || 0), 0) || 0;
                  return `Rp ${salesTotal.toLocaleString('id-ID')}`;
                })()}
              </p>
            </div>

            {/* Service */}
            <div className="bg-gradient-to-br from-green-500 to-green-600 rounded-xl shadow-lg p-5 text-white">
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 bg-white/20 rounded-lg">
                  <Wrench className="w-5 h-5" />
                </div>
              </div>
              <p className="text-xs text-green-100 mb-1">Service</p>
              <p className="text-2xl font-bold">
                {transactions?.data?.filter((t: any) => t.type === 'service').length || 0}
              </p>
              <p className="text-xs text-green-100 mt-1">
                {(() => {
                  const serviceTotal = transactions?.data
                    ?.filter((t: any) => t.type === 'service')
                    .reduce((sum: number, t: any) => sum + (t.totalAmount || 0), 0) || 0;
                  return `Rp ${serviceTotal.toLocaleString('id-ID')}`;
                })()}
              </p>
            </div>

            {/* Riwayat Transaksi */}
            <div className="bg-gradient-to-br from-purple-500 to-purple-600 rounded-xl shadow-lg p-5 text-white">
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 bg-white/20 rounded-lg">
                  <Package className="w-5 h-5" />
                </div>
              </div>
              <p className="text-xs text-purple-100 mb-1">Riwayat Transaksi</p>
              <p className="text-2xl font-bold">
                {transactions?.meta?.total || 0}
              </p>
              <p className="text-xs text-purple-100 mt-1">
                {transactions?.data?.filter((t: any) => t.type === 'sales').length || 0} penjualan,{' '}
                {transactions?.data?.filter((t: any) => t.type === 'service').length || 0} service
              </p>
            </div>

            {/* Total Transaksi */}
            <div className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-xl shadow-lg p-5 text-white">
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 bg-white/20 rounded-lg">
                  <TrendingUp className="w-5 h-5" />
                </div>
              </div>
              <p className="text-xs text-orange-100 mb-1">Total Transaksi</p>
              <p className="text-2xl font-bold">
                {transactions?.meta?.total || customerData.statistics?.totalOrders || 0}
              </p>
              <p className="text-xs text-orange-100 mt-1">
                {(() => {
                  const totalAmount = transactions?.data?.reduce((sum: number, t: any) => sum + (t.totalAmount || 0), 0) || 0;
                  return `Rp ${totalAmount.toLocaleString('id-ID')}`;
                })()}
              </p>
            </div>
          </div>

          {/* Deposit — Saldo & Riwayat */}
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
              <Wallet className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Saldo Deposit
              <span className="ml-auto text-xs font-medium text-gray-400 dark:text-gray-500">Pencatatan kredit customer — bukan wallet</span>
            </h2>

            <div className="border border-red-100 bg-gradient-to-br from-white dark:from-gray-900 to-red-50 dark:to-red-950 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-red-700 dark:text-red-300">Saldo tersedia</p>
                <p className="text-3xl font-extrabold text-red-800 dark:text-red-200 tracking-tight mt-1">
                  {depositBalance.toLocaleString('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 })}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Terakhir diperbarui: {depositEntries.length > 0 ? new Date(depositEntries[0].createdAt).toLocaleString('id-ID') : '-'}</p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-green-800 dark:text-green-200 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-full px-3 py-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500" /> Tersedia untuk POS
                </span>
                <p className="text-[11px] text-red-700 dark:text-red-300 mt-1.5">Dicatat di sistem · uang riil tidak ditampung</p>
              </div>
            </div>

            {/* Deposit ledger */}
            <div className="mt-5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-bold text-gray-900 dark:text-gray-100">Riwayat Deposit</p>
                <div className="flex items-center gap-1.5">
                  {(['all', 'in', 'out'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setDepositFilter(f)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                        depositFilter === f
                          ? 'text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-950 border-red-200 dark:border-red-800'
                          : 'text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800'
                      }`}
                    >
                      {f === 'all' ? 'Semua' : f === 'in' ? 'Masuk' : 'Keluar'}
                    </button>
                  ))}
                </div>
              </div>

              {filteredDeposits.length === 0 ? (
                <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                  <Wallet className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm font-medium">Belum ada riwayat deposit</p>
                </div>
              ) : (
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-gray-700 text-left text-[11px] uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        <th className="py-2 pr-3 font-bold">Tanggal</th>
                        <th className="py-2 pr-3 font-bold">Jenis</th>
                        <th className="py-2 pr-3 font-bold">Referensi</th>
                        <th className="py-2 pr-3 font-bold">Keterangan</th>
                        <th className="py-2 pr-3 font-bold text-right">Jumlah</th>
                        <th className="py-2 font-bold text-right">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDeposits.slice(0, 5).map((d: any) => (
                        <tr key={d.id} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                          <td className="py-2.5 pr-3 text-gray-500 dark:text-gray-400 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              {d.amount > 0 ? (
                                <ArrowDownLeft className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5 text-orange-500 dark:text-orange-400" />
                              )}
                              {new Date(d.createdAt).toLocaleDateString('id-ID')}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className={`text-xs font-semibold ${d.amount > 0 ? 'text-green-700 dark:text-green-300' : 'text-orange-700 dark:text-orange-300'}`}>
                              {d.type === 'return_credit' ? 'Kredit retur' : d.type === 'payment_used' ? 'Dipakai' : d.type === 'refund' ? 'Refund' : d.type}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-blue-600 dark:text-blue-400 font-mono text-xs whitespace-nowrap">{d.referenceId ? d.referenceId.slice(0, 8) : '-'}</td>
                          <td className="py-2.5 pr-3 text-gray-600 dark:text-gray-400">{d.notes || '-'}</td>
                          <td className={`py-2.5 pr-3 text-right font-bold whitespace-nowrap ${d.amount > 0 ? 'text-green-700 dark:text-green-300' : 'text-orange-700 dark:text-orange-300'}`}>
                            {d.amount > 0 ? '+' : '−'} {Math.abs(d.amount).toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 text-right font-semibold whitespace-nowrap">
                            {d.runningBalance?.toLocaleString('id-ID')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex items-center justify-between pt-3 text-xs text-gray-500 dark:text-gray-400">
                    <span>Saldo dihitung dari seluruh ledger, bukan hanya baris yang ditampilkan.</span>
                    {(depositHistory?.meta?.total ?? 0) > 5 && (
                      <span className="font-semibold text-primary-600 dark:text-primary-400">{(depositHistory?.meta?.total ?? 0)} entri · riwayat lengkap menyusul</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Contact Info - Compact with Quick Actions */}
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Kontak
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                <Phone className="w-4 h-4 text-gray-500 dark:text-gray-400 mt-0.5 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Telepon</p>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customer.phone}</p>
                    <button
                      onClick={() => {
                        const phoneNumber = customer.phone.replace(/[^0-9]/g, '');
                        const message = encodeURIComponent(`Halo ${customer.name}, ada yang bisa kami bantu?`);
                        window.open(`https://wa.me/${phoneNumber}?text=${message}`, '_blank');
                      }}
                      className="p-1.5 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors"
                      title="Kirim WhatsApp"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {customerData.alternatePhone && (
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Alt: {customerData.alternatePhone}</p>
                  )}
                </div>
              </div>
              {customer.email && (
                <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                  <Mail className="w-4 h-4 text-gray-500 dark:text-gray-400 mt-0.5 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Email</p>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 break-all">{customer.email}</p>
                      <a
                        href={`mailto:${customer.email}?subject=Halo ${customer.name}`}
                        className="p-1.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
                        title="Kirim Email"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              )}
              {customer.address && (
                <div className="md:col-span-2 flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                  <MapPin className="w-4 h-4 text-gray-500 dark:text-gray-400 mt-0.5 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Alamat</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customer.address}</p>
                    {(customerData.city || customerData.province) && (
                      <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                        {[customerData.city, customerData.province, customerData.postalCode].filter(Boolean).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Actions */}
            <div className="border-t pt-4 mt-4">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-3 uppercase tracking-wide">Quick Actions</p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => navigate(`/services/smart-repair?customerId=${id}`)}
                  className="flex items-center gap-2 px-3 py-2 bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 rounded-lg font-medium hover:bg-green-100 dark:hover:bg-green-950 transition-all border border-green-200 dark:border-green-800 text-sm"
                  title="Buat Service Order dengan data customer ini"
                >
                  <Wrench className="w-4 h-4" />
                  <span>Service Order</span>
                </button>
                <button
                  onClick={() => navigate(`/pos?customerId=${id}`)}
                  className="flex items-center gap-2 px-3 py-2 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded-lg font-medium hover:bg-blue-100 dark:hover:bg-blue-950 transition-all border border-blue-200 dark:border-blue-800 text-sm"
                  title="Buat Penjualan dengan data customer ini"
                >
                  <Plus className="w-4 h-4" />
                  <span>Penjualan</span>
                </button>
              </div>
            </div>
          </div>

          {/* Personal & Identity - Compact */}
          {(customerData.dateOfBirth || customerData.gender || customerData.religion || customerData.idType || customerData.idNumber) && (
            <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
              <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
                <FileText className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Data Pribadi & Identitas
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {customerData.dateOfBirth && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Tanggal Lahir</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {new Date(customerData.dateOfBirth).toLocaleDateString('id-ID', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                  </div>
                )}
                {customerData.gender && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Jenis Kelamin</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.gender === 'L' ? 'Laki-laki' : 'Perempuan'}</p>
                  </div>
                )}
                {customerData.religion && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Agama</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.religion}</p>
                  </div>
                )}
                {customerData.idType && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Jenis Identitas</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.idType}</p>
                    {customerData.idNumber && (
                      <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 font-mono">{customerData.idNumber}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tax Info - Compact */}
          {(customerData.taxId || customerData.taxName || customerData.taxIdType) && (
            <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
              <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Data Pajak
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {customerData.taxName && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Nama (Pajak)</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.taxName}</p>
                  </div>
                )}
                {customerData.taxIdType && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Jenis Identitas Pajak</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.taxIdType}</p>
                  </div>
                )}
                {customerData.taxId && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">No NPWP/KTP</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 font-mono">{customerData.taxId}</p>
                  </div>
                )}
                {customerData.idTKU && (
                  <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">IDTKU</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.idTKU}</p>
                  </div>
                )}
                {customerData.taxAddress && (
                  <div className="md:col-span-2 p-3 bg-gray-50 dark:bg-gray-950 rounded-lg">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Alamat (Pajak)</p>
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{customerData.taxAddress}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Transaction History - Compact */}
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Riwayat Transaksi
            </h2>
            {transactions?.data && transactions.data.length > 0 ? (
              <div className="space-y-2">
                {transactions.data.map((transaction: any) => (
                  <div key={transaction.id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        {transaction.type === 'sales' ? (
                          <Link
                            to={`/sales/transactions/${transaction.id}`}
                            className="text-sm font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 hover:underline transition-colors"
                            title="Lihat detail transaksi penjualan"
                          >
                            {transaction.referenceNumber || '-'}
                          </Link>
                        ) : (
                          <Link
                            to={`/service-orders/${transaction.id}`}
                            className="text-sm font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 hover:underline transition-colors"
                            title="Lihat detail service order"
                          >
                            {transaction.referenceNumber || '-'}
                          </Link>
                        )}
                        <span className={`px-2 py-0.5 text-xs rounded-full ${
                          transaction.type === 'sales' 
                            ? 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300' 
                            : 'bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300'
                        }`}>
                          {transaction.type === 'sales' ? 'Penjualan' : 'Service'}
                        </span>
                        {(transaction.status === 'void' || transaction.status === 'cancelled') && (
                          <span className="px-2 py-0.5 text-xs rounded-full bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">
                            Retur
                          </span>
                        )}
                        {transaction.branch && (
                          <span className="text-xs text-gray-500 dark:text-gray-400">({transaction.branch.name})</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {transaction.createdAt ? new Date(transaction.createdAt).toLocaleDateString('id-ID', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }) : '-'}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={`text-xs px-2 py-0.5 rounded ${
                          transaction.paymentStatus === 'paid' 
                            ? 'bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300' 
                            : transaction.paymentStatus === 'partial'
                            ? 'bg-yellow-100 dark:bg-yellow-950 text-yellow-700 dark:text-yellow-300'
                            : transaction.paymentStatus === 'refunded'
                            ? 'bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                        }`}>
                          {transaction.paymentStatus === 'paid' ? 'Lunas' : transaction.paymentStatus === 'partial' ? 'Cicilan' : transaction.paymentStatus === 'refunded' ? 'Refund' : 'Belum Bayar'}
                        </span>
                        <span className={`text-xs px-2 py-0.5 rounded ${
                          transaction.status === 'void' || transaction.status === 'cancelled'
                            ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                            : transaction.status === 'completed'
                            ? 'bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                        }`}>
                          {transaction.status === 'void' ? 'Void' : transaction.status === 'cancelled' ? 'Dibatalkan' : transaction.status === 'completed' ? 'Selesai' : transaction.status}
                        </span>
                      </div>
                    </div>
                    <div className="text-right ml-4">
                      <p className="text-sm font-bold text-primary-600 dark:text-primary-400">
                        Rp {transaction.totalAmount ? transaction.totalAmount.toLocaleString('id-ID') : '0'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                <ShoppingCart className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-medium">Belum ada transaksi</p>
              </div>
            )}
          </div>
        </div>

        {/* Sidebar - Compact */}
        <div className="space-y-4">
          {/* Customer Stats - More Interesting */}
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Informasi
            </h2>
            <div className="space-y-3">
              <div className="p-3 bg-gradient-to-br from-primary-50 dark:from-primary-950 to-primary-100 dark:to-primary-950 rounded-lg border border-primary-200 dark:border-primary-800">
                <p className="text-xs text-primary-600 dark:text-primary-400 mb-1">Kode Pelanggan</p>
                <p className="text-base font-bold text-primary-900 dark:text-primary-100 font-mono">
                  {customer.customerCode || '-'}
                </p>
              </div>
              <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Jenis Pelanggan</p>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {customer.customerType === 'retail' ? 'Retail' : customer.customerType === 'wholesale' ? 'Wholesale' : 'Corporate'}
                </p>
              </div>
              {customerData.preferredBranch && (
                <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Cabang Preferensi</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {customerData.preferredBranch.name || '-'}
                  </p>
                </div>
              )}
              {customerData.createdAt && (
                <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Terdaftar Sejak</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {new Date(customerData.createdAt).toLocaleDateString('id-ID', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Notes - Compact */}
          {customerData.notes && (
            <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-5">
              <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
                <FileText className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Keterangan
              </h2>
              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap bg-gray-50 dark:bg-gray-950 p-3 rounded-lg border border-gray-200 dark:border-gray-700">
                {customerData.notes}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
