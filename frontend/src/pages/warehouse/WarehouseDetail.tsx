import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Edit,
  Warehouse as WarehouseIcon,
  Building2,
  MapPin,
  Phone,
  Mail,
  User,
  Smartphone,
  Loader2,
} from "lucide-react";
import { warehousesService } from "../../services/warehouses.service";
import { BreadcrumbHeader } from "@/components/shared";
import RackTab from "./RackTab";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function WarehouseDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<"info" | "rak">("info");

  const { data: warehouse, isLoading, error } = useQuery({
    queryKey: ["warehouse", id],
    queryFn: () => warehousesService.getById(id!),
  });

  if (isLoading) {
    return (
      <div className="w-full flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  if (error || !warehouse) {
    return (
      <div className="w-full space-y-3">
        <BreadcrumbHeader title="Detail Gudang" subtitle="Gudang tidak ditemukan" />
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error)?.message || "Gudang tidak ditemukan"}
          </p>
        </div>
      </div>
    );
  }

  const wh = warehouse;
  // IGDERP-325: Info | Rak Penyimpanan tabs — Rak tab exists on Central
  // (SYSTEM) warehouses only; outlets keep the info layout with no tabs.
  const isCentral = wh.scope === "SYSTEM";
  const activeView = isCentral ? view : "info";

  const infoRow = (icon: React.ReactNode, label: string, value: React.ReactNode) => (
    <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700 flex items-start gap-3">
      <div className="flex-shrink-0 p-1.5 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 text-primary-600 dark:text-primary-400">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{label}</p>
        <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 break-words">{value}</div>
      </div>
    </div>
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title={wh.name} subtitle={`Kode: ${wh.code || "-"}`}>
        <Button
          onClick={() => navigate(`/warehouses/${wh.id}/edit`)}
          className="flex items-center gap-2"
        >
          <Edit className="w-4 h-4" />
          <span>Edit</span>
        </Button>
      </BreadcrumbHeader>

      {isCentral && (
        <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700">
          {(["info", "rak"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setView(tab)}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px ${
                activeView === tab
                  ? "text-primary-600 dark:text-primary-400 border-primary-600 dark:border-primary-400"
                  : "text-gray-500 dark:text-gray-400 border-transparent hover:text-gray-700 dark:hover:text-gray-300"
              }`}
            >
              {tab === "info" ? "Info" : "Rak Penyimpanan"}
            </button>
          ))}
        </div>
      )}

      {activeView === "rak" && isCentral ? (
        <RackTab warehouse={wh} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Informasi Gudang */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <WarehouseIcon className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Informasi Gudang
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {infoRow(<WarehouseIcon className="w-4 h-4" />, "Nama Gudang", wh.name)}
            {infoRow(<WarehouseIcon className="w-4 h-4" />, "Kode", <span className="font-mono">{wh.code || "-"}</span>)}
            {infoRow(
              <WarehouseIcon className="w-4 h-4" />,
              "Jenis",
              wh.type === "BAD" ? "BAD — Central Bad Stock" : "GOOD — Stok normal",
            )}
            {(wh as any).isMarketplace === true &&
              infoRow(
                <WarehouseIcon className="w-4 h-4" />,
                "Marketplace",
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300">
                  Gudang marketplace khusus (RAK-M / ACCA-…-M)
                </span>,
              )}
            {infoRow(
              <WarehouseIcon className="w-4 h-4" />,
              "Scope",
              wh.scope === "SYSTEM" ? "System-wide" : "Outlet",
            )}
            {infoRow(
              <Building2 className="w-4 h-4" />,
              "Outlet",
              wh.scope === "SYSTEM" ? (
                "Tidak ada — system warehouse"
              ) : (
                <Link to={`/branches/${wh.outlet?.id || ""}`} className="text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300">
                  {wh.outlet?.name || "-"}
                  {wh.outlet?.code ? ` (${wh.outlet.code})` : ""}
                </Link>
              ),
            )}
            {infoRow(<MapPin className="w-4 h-4" />, "Kota", wh.city || "-")}
            {infoRow(<MapPin className="w-4 h-4" />, "Alamat", wh.address || "-")}
            <div className="p-3 bg-gray-50 dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-gray-700 flex items-start gap-3">
              <div className="flex-shrink-0 p-1.5 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 text-primary-600 dark:text-primary-400">
                <WarehouseIcon className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-0.5">Status</p>
                <span
                  className={`inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    wh.isActive
                      ? "bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800"
                      : "bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700"
                  }`}
                >
                  {wh.isActive ? "Aktif" : "Tidak Aktif"}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Kontak & Informasi Tambahan */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Phone className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Kontak
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {infoRow(<Phone className="w-4 h-4" />, "Telepon", wh.phone || "-")}
              {infoRow(<Mail className="w-4 h-4" />, "Email", wh.email || "-")}
              {infoRow(<User className="w-4 h-4" />, "Contact Person", wh.contactPerson || "-")}
              {infoRow(<Smartphone className="w-4 h-4" />, "No. HP", wh.mobilePhone || "-")}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <WarehouseIcon className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Informasi Tambahan
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {infoRow(
                <WarehouseIcon className="w-4 h-4" />,
                "Dibuat",
                new Date(wh.createdAt).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })
              )}
              {infoRow(
                <WarehouseIcon className="w-4 h-4" />,
                "Diupdate",
                new Date(wh.updatedAt).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })
              )}
            </CardContent>
          </Card>
        </div>
        </div>
      )}
    </div>
  );
}
