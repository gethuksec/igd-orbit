/**
 * IGDERP-329/330 — Mandatory Rules field catalog.
 * Single source of truth for menu -> fields (key + full-meaning Indonesian
 * label). Locked mock 2026-12-01: labels carry the full meaning, no helper
 * text, no pills. The switch only flips isRequired; overrides live in the
 * mandatory_rules table.
 */
export interface MandatoryField {
  key: string;
  label: string;
}

export const MANDATORY_MENUS = [
  { key: 'pos', label: 'Penjualan (POS)' },
  { key: 'service', label: 'Service & Smart Repair' },
  { key: 'product', label: 'Produk' },
] as const;

export type MandatoryMenuKey = (typeof MANDATORY_MENUS)[number]['key'];

export const POS_MANDATORY_FIELDS: MandatoryField[] = [
  { key: 'outlet', label: 'Outlet transaksi berjalan terisi otomatis' },
  { key: 'gudang', label: 'Gudang asal stok' },
  { key: 'termin', label: 'Termin wajib diisi' },
  { key: 'termin_non_tunai', label: 'Boleh pilih termin selain Tunai' },
  { key: 'tanggal_faktur', label: 'Tanggal faktur terkunci hari ini' },
  { key: 'tanggal_jatuh_tempo', label: 'Tanggal jatuh tempo diisi jika termin selain tunai' },
  { key: 'pelanggan', label: 'Pelanggan wajib diisi' },
  { key: 'transfer_outlet', label: 'Transfer outlet antar cabang terkunci' },
  { key: 'pengiriman', label: 'Pengiriman barang via ekspedisi beserta ongkir dan alamat opsional' },
  { key: 'sales', label: 'Sales penjual terisi otomatis' },
  { key: 'tipe_pelanggan', label: 'Tipe pelanggan dan tipe penjualan wajib diisi' },
  { key: 'daftar_barang', label: 'Daftar barang di nota wajib diisi' },
  { key: 'jumlah', label: 'Jumlah qty per baris terisi otomatis' },
  { key: 'harga', label: 'Harga per baris terisi otomatis' },
  { key: 'diskon', label: 'Diskon potongan per baris terkunci' },
  { key: 'info_bahan', label: 'Info bahan produk terkunci' },
  { key: 'isi_excel', label: 'Isi barang via excel opsional' },
  { key: 'tambah_baris', label: 'Tambah baris manual opsional' },
  { key: 'catatan_internal', label: 'Catatan internal nota opsional' },
  { key: 'catatan_struk', label: 'Keterangan di struk' },
  { key: 'metode_bayar', label: 'Metode pembayaran wajib diisi' },
  { key: 'simpan_cetak', label: 'Simpan dan cetak struk' },
  { key: 'shortcut_f2', label: 'Shortcut F2 opsional' },
  { key: 'shortcut_f3', label: 'Shortcut F3' },
  { key: 'shortcut_f5', label: 'Shortcut F5' },
  { key: 'faktur_manual', label: 'Nomor faktur manual terkunci' },
  { key: 'duplikasi', label: 'Duplikasi transaksi penjualan opsional' },
  { key: 'draf', label: 'Simpan sebagai draf penjualan' },
  { key: 'tukar_tambah', label: 'Terima barang tukar tambah' },
];

/** Fields known to the system per menu (currently only POS has rules). */
export const SERVICE_MANDATORY_FIELDS: MandatoryField[] = [
  { key: 'termin', label: 'Termin wajib diisi saat pembayaran' },
  { key: 'termin_non_tunai', label: 'Boleh pilih termin selain Tunai saat pembayaran' },
];

export const MANDATORY_FIELDS_BY_MENU: Record<string, MandatoryField[]> = {
  pos: POS_MANDATORY_FIELDS,
  service: SERVICE_MANDATORY_FIELDS,
  product: [],
};

/** Seed defaults: the 4 wajib fields for the Cashier (CR) POS setup. */
export const POS_REQUIRED_DEFAULTS = [
  'pelanggan',
  'tipe_pelanggan',
  'daftar_barang',
  'metode_bayar',
];
