import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import { Toaster } from 'sonner';
import POSTransaksi from './pages/pos/POSTransaksi';
import POSLayout from './layouts/POSLayout';
import LandingPage from './pages/public/LandingPage';
import ServiceTracking from './pages/public/ServiceTracking';
import RequestIntakePage from './pages/request-intake/RequestIntakePage';
import CustomerIntakePage from './pages/customer-intake/CustomerIntakePage';
import StockRequestList from './pages/inventory/StockRequestList';
import Login from './pages/auth/Login';
import DashboardLayout from './layouts/DashboardLayout';
import ProtectedRoute from './components/ProtectedRoute';
import {
  ExecutiveDashboard,
  SalesDashboard,
  InventoryDashboard,
  ServiceDashboard,
} from './pages/dashboard';
import { InstallPrompt } from './components/InstallPrompt';
import { PwaUpdatePrompt } from './components/PwaUpdatePrompt';
import { useThemeStore } from './stores/themeStore';
import { OfflineIndicator } from './components/OfflineIndicator';
import { getHostApp, getSmartRepairLandingPath } from './utils/hostApp';
import { initAnalytics } from './utils/analytics';
// Master Data
import ProductList from './pages/products/ProductList';
import ProductForm from './pages/products/ProductForm';
import ProductDetail from './pages/products/ProductDetail';
import CustomerList from './pages/customers/CustomerList';
import CustomerForm from './pages/customers/CustomerForm';
import CustomerDetail from './pages/customers/CustomerDetail';
// Sales
import SalesHistory from './pages/sales/SalesHistory';
import SalesTransactionDetail from './pages/sales/SalesTransactionDetail';
import ReturnsList from './pages/sales/ReturnsList';
import SalesReturnForm from './pages/sales/SalesReturnForm';
import SalesReturnDetail from './pages/sales/SalesReturnDetail';
import SalesReceiptPrint from './pages/sales/SalesReceiptPrint';
import OfflineReceiptPrint from './pages/pos/OfflineReceiptPrint';
// Service Orders
import ServiceOrderList from './pages/service-orders/ServiceOrderList';
import ServiceOrderForm from './pages/service-orders/ServiceOrderForm';
import ServiceOrderPrint from './pages/service-orders/ServiceOrderPrint';
import ServiceOrderDetailPage from './pages/service-orders/ServiceOrderDetailPage';
// Service Returns
import ServiceReturnsList from './pages/service-returns/ServiceReturnsList';
import ServiceReturnForm from './pages/service-returns/ServiceReturnForm';
import ServiceReturnDetail from './pages/service-returns/ServiceReturnDetail';
// Inventory
import StockList from './pages/inventory/StockList';
import StockTransfer from './pages/inventory/StockTransfer';
import StockTransferList from './pages/inventory/StockTransferList';
import StockTransferDetail from './pages/inventory/StockTransferDetail';
import Mutasi from './pages/inventory/Mutasi';
import MutasiList from './pages/inventory/MutasiList';
import MutasiChecklist from './pages/inventory/MutasiChecklist';
import StockOpnameList from './pages/inventory/StockOpnameList';
import StockOpnameDetail from './pages/inventory/StockOpnameDetail';
import OpnameResultDoc from './pages/inventory/OpnameResultDoc';
import StockOpnameCount from './pages/inventory/StockOpnameCount';
import StockAdjustment from './pages/inventory/StockAdjustment';
import StockIn from './pages/inventory/StockIn';
import StockOut from './pages/inventory/StockOut';
import StockMovementHistory from './pages/inventory/StockMovementHistory';
import LowStockAlerts from './pages/inventory/LowStockAlerts';
// Unauthorized
import Unauthorized from './pages/Unauthorized';
import Profile from './pages/profile/Profile';
import Settings from './pages/settings/Settings';
import PlaceholderPage from './pages/placeholder/PlaceholderPage';
// Master Data - Suppliers, Categories, Brands
import SupplierList from './pages/suppliers/SupplierList';
import SupplierForm from './pages/suppliers/SupplierForm';
import SupplierDetail from './pages/suppliers/SupplierDetail';
import CategoryList from './pages/categories/CategoryList';
import CategoryForm from './pages/categories/CategoryForm';
import CategoryDetail from './pages/categories/CategoryDetail';
import BrandList from './pages/brands/BrandList';
import BrandForm from './pages/brands/BrandForm';
import BrandDetail from './pages/brands/BrandDetail';
// Master Data - New Entities
import ColorList from './pages/colors/ColorList';
import ColorForm from './pages/colors/ColorForm';
import ColorDetail from './pages/colors/ColorDetail';
import UnitList from './pages/units/UnitList';
import UnitForm from './pages/units/UnitForm';
import UnitDetail from './pages/units/UnitDetail';
import SizeList from './pages/sizes/SizeList';
import SizeForm from './pages/sizes/SizeForm';
import SizeDetail from './pages/sizes/SizeDetail';
import ProductGradeList from './pages/product-grades/ProductGradeList';
import ExpeditionList from './pages/expeditions/ExpeditionList';
import ExpeditionForm from './pages/expeditions/ExpeditionForm';
import ExpeditionDetail from './pages/expeditions/ExpeditionDetail';
import PaymentTermList from './pages/payment-terms/PaymentTermList';
import PaymentTermForm from './pages/payment-terms/PaymentTermForm';
import PaymentTermDetail from './pages/payment-terms/PaymentTermDetail';
import PaymentMethodList from './pages/payment-methods/PaymentMethodList';
import CustomerTypeList from './pages/customer-types/CustomerTypeList';
import CustomerTypeForm from './pages/customer-types/CustomerTypeForm';
import CustomerTypeDetail from './pages/customer-types/CustomerTypeDetail';
// Master Data - Staff (HR masters, IGDERP-261)
import LeaveTypeList from './pages/master-data/staff/LeaveTypeList';
import PenaltyTypeList from './pages/master-data/staff/PenaltyTypeList';
import PayrollComponentList from './pages/master-data/staff/PayrollComponentList';
import DivisionList from './pages/master-data/staff/DivisionList';
import GradeList from './pages/master-data/staff/GradeList';
import PositionList from './pages/master-data/staff/PositionList';
// Master Data - Service Types
import CustomerTierList from "./pages/master-data/customer-tiers/CustomerTierList";
import CustomerTierDetail from "./pages/master-data/customer-tiers/CustomerTierDetail";
import ServiceTypeList from './pages/service-types/ServiceTypeList';
import ServiceTypeForm from './pages/service-types/ServiceTypeForm';
import ServiceTypeDetail from './pages/service-types/ServiceTypeDetail';
// Branches
import BranchList from './pages/branches/BranchList';
import BranchForm from './pages/branches/BranchForm';
import BranchDetail from './pages/branches/BranchDetail';
// Landing Pages
import WarehouseLanding from './pages/warehouse/WarehouseLanding';
import WarehouseList from './pages/warehouse/WarehouseList';
import WarehouseDetail from './pages/warehouse/WarehouseDetail';
import CorrectionLogPage from './pages/warehouse/CorrectionLogPage';
import RakListPage from './pages/warehouse/RakListPage';
import RakAvalonPage from './pages/warehouse/RakAvalonPage';
import SalesLanding from './pages/sales/SalesLanding';
import ServiceLanding from './pages/services/ServiceLanding';
import SmartRepairPage from './pages/services/SmartRepairPage';
import SmartRepairQueuePage from './pages/services/SmartRepairQueuePage';
import SmartRepairDetailPage from './pages/services/SmartRepairDetailPage';
import SmartRepairTopNav from './components/services/SmartRepairTopNav';
import ServiceCheckpointList from './pages/service-checkpoints/ServiceCheckpointList';
import DeviceTypeList from './pages/device-types/DeviceTypeList';
import FinanceLanding from './pages/finance/FinanceLanding';
import COAList from './pages/finance/coa/COAList';
import COADetail from './pages/finance/coa/COADetail';
import COAForm from './pages/finance/coa/COAForm';
import CoaMappingsPanel from './pages/finance/coa/CoaMappingsPanel';
import JournalEntriesList from './pages/finance/journal/JournalEntriesList';
import JournalEntryDetail from './pages/finance/journal/JournalEntryDetail';
import JournalEntryForm from './pages/finance/journal/JournalEntryForm';
import CashTransferList from './pages/finance/cash-transfer/CashTransferList';
import ExpensesList from './pages/finance/expenses/ExpensesList';
import ExpenseDetail from './pages/finance/expenses/ExpenseDetail';
import ExpenseForm from './pages/finance/expenses/ExpenseForm';
import PettyCashList from './pages/finance/petty-cash/PettyCashList';
import PettyCashDetail from './pages/finance/petty-cash/PettyCashDetail';
import PettyCashFundForm from './pages/finance/petty-cash/PettyCashFundForm';
import ARList from './pages/finance/ar/ARList';
import ARDetail from './pages/finance/ar/ARDetail';
import APList from './pages/finance/ap/APList';
import FinancialReports from './pages/finance/reports/FinancialReports';
import PurchasingLanding from './pages/purchasing/PurchasingLanding';
import PurchaseOrderList from './pages/purchasing/PurchaseOrderList';
import PurchaseOrderDetail from './pages/purchasing/PurchaseOrderDetail';
import PurchaseOrderForm from './pages/purchasing/PurchaseOrderForm';
import PurchaseReturnList from './pages/purchasing/PurchaseReturnList';
import PurchaseReturnForm from './pages/purchasing/PurchaseReturnForm';
import PurchaseReturnDetail from './pages/purchasing/PurchaseReturnDetail';
import LabelPrintSheet from './pages/purchasing/LabelPrintSheet';
import BarcodeSetting from './pages/admin/BarcodeSetting';
import NotificationSettings from './pages/admin/NotificationSettings';
import ServiceApprovalSettings from './pages/admin/ServiceApprovalSettings';
import GeneralSettings from './pages/admin/GeneralSettings';
import GoodsReceiptList from './pages/purchasing/GoodsReceiptList';
import GoodsReceiptDetail from './pages/purchasing/GoodsReceiptDetail';
import GoodsReceiptForm from './pages/purchasing/GoodsReceiptForm';
import ApprovalSettingsPage from './pages/purchasing/ApprovalSettings';
import EmployeeLanding from './pages/employees/EmployeeLanding';
// Report Service
import MonitoringTeknisiPage from './pages/reports/service/MonitoringTeknisiPage';
import PembukuanNotaPage from './pages/reports/service/PembukuanNotaPage';
import DetailNotaReportPage from './pages/reports/service/DetailNotaReportPage';
// Report Sales
import RekapPenjualanPage from './pages/reports/sales/RekapPenjualanPage';
import StatistikProdukPage from './pages/reports/sales/StatistikProdukPage';
import NotaPenjualanPage from './pages/reports/sales/NotaPenjualanPage';
import RincianLabaPage from './pages/reports/sales/RincianLabaPage';
import RincianTransaksiPage from './pages/reports/sales/RincianTransaksiPage';
import DataJurnalPage from './pages/reports/sales/DataJurnalPage';
// Report Outlet
import TargetOutletPage from './pages/reports/outlet/TargetOutletPage';
// HR
import AttendanceList from './pages/hr/attendance/AttendanceList';
import AttendanceDetail from './pages/hr/attendance/AttendanceDetail';
import EmployeeList from './pages/hr/employees/EmployeeList';
import EmployeeDetail from './pages/hr/employees/EmployeeDetail';
import EmployeeEditForm from './pages/hr/employees/EmployeeEditForm';
import DepartmentList from './pages/hr/departments/DepartmentList';
import ContractList from './pages/hr/contracts/ContractList';
import ApprovalCutiPage from './pages/hr/approval/ApprovalCutiPage';
import ApprovalLiburPage from './pages/hr/approval/ApprovalLiburPage';
import ApprovalPresensiPage from './pages/hr/approval/ApprovalPresensiPage';
import TukarShiftPage from './pages/hr/approval/TukarShiftPage';
import LemburPage from './pages/hr/approval/LemburPage';
import LiburQuotaPage from './pages/hr/libur/LiburQuotaPage';
import ShiftingPage from './pages/hr/shifting/ShiftingPage';
import AssignShiftPage from './pages/hr/shifting/AssignShiftPage';
import ShiftMasterPage from './pages/master-data/staff/ShiftMasterPage';
import KpiAspectMasterList from './pages/master-data/staff/KpiAspectMasterList';
import KpiAspectDivision from './pages/master-data/staff/KpiAspectDivision';
import PayrollList from './pages/hr/payroll/PayrollList';
import PayrollDetail from './pages/hr/payroll/PayrollDetail';
import MySlips from './pages/hr/payroll/MySlips';
import ApprovalsInbox from './pages/hr/approvals/ApprovalsInbox';
// IGDERP-276: leave pages are unmounted on desktop (ws-289) but live on under /m
import LeaveList from './pages/hr/leave/LeaveList';
import LeaveRequestForm from './pages/hr/leave/LeaveRequestForm';
import LeaveDetail from './pages/hr/leave/LeaveDetail';
import ShiftSwapList from './pages/hr/shift-swap/ShiftSwapList';
import ShiftSwapForm from './pages/hr/shift-swap/ShiftSwapForm';
import MobileShell from './pages/m/MobileShell';
import MLogin from './pages/m/MLogin';
import MHome from './pages/m/MHome';
import MHistory from './pages/m/MHistory';
import MSchedule from './pages/m/MSchedule';
import MEmployee from './pages/m/MEmployee';
import MEmployeeDetail from './pages/m/MEmployeeDetail';
import MRequest from './pages/m/MRequest';
import MSlip from './pages/m/MSlip';
import MAbsen from './pages/m/MAbsen';
import MActivities from './pages/m/MActivities';
import MRequestDetail from './pages/m/MRequestDetail';
import MApprovalDetail from './pages/m/MApprovalDetail';
import MApproval from './pages/m/MApproval';
import MLibur from './pages/m/MLibur';
import MProfile from './pages/m/MProfile';
import MInbox from './pages/m/MInbox';
import PayrollCalculationForm from './pages/hr/payroll/PayrollCalculationForm';
import PayslipView from './pages/hr/payroll/PayslipView';
import KPIDivisionList from './pages/hr/kpi/KPIDivisionList';
import KPIAssign from './pages/hr/kpi/KPIAssign';
import KPIDivisionEdit from './pages/hr/kpi/KPIDivisionEdit';
import KPIDetail from './pages/hr/kpi/KPIDetail';
// User & Role Management
import UserList from './pages/users/UserList';
import UserDetail from './pages/users/UserDetail';
import RoleList from './pages/roles/RoleList';
import RoleDetail from './pages/roles/RoleDetail';
import RolePermissionPage from './pages/roles/RolePermissionPage';
import ActivityLogPage from './pages/admin/ActivityLogPage';
import MandatoryRulesList from './pages/mandatory-rules/MandatoryRulesList';
import MandatoryRulesSetup from './pages/mandatory-rules/MandatoryRulesSetup';
import PasswordRequests from './pages/auth/PasswordRequests';
import './App.css';

// Create a client for React Query
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Opt-1 multi-host landing: subdomains boot into their module, landing hosts
// keep the public LandingPage, dashboard hosts boot into /admin.
// All routes stay reachable on every host — entry point differs, the app is the same.
// IGDERP-332: purchasing supplier copy redirects to the single /suppliers master.
function PurchasingSupplierRedirect({ suffix = '' }: { suffix?: string }) {
  const { id } = useParams();
  return <Navigate to={`/suppliers/${id}${suffix}`} replace />;
}

function HostLanding() {
  switch (getHostApp()) {
    case 'pos':
      return <Navigate to="/pos" replace />;
    case 'repair': {
      let user: any = null;
      try {
        const rawUser = localStorage.getItem('user');
        if (rawUser) user = JSON.parse(rawUser);
      } catch {
        // Ignore parse errors; fall back to default Smart Repair landing.
      }
      return <Navigate to={getSmartRepairLandingPath(user)} replace />;
    }
    case 'employee':
      return <Navigate to="/m" replace />;
    case 'admin':
      return <Navigate to="/admin" replace />;
    default:
      return <LandingPage />;
  }
}

function App() {
  const resolvedTheme = useThemeStore((s) => s.resolved);
  useEffect(() => {
    // Initialize Google Analytics if measurement ID is provided
    const gaId = import.meta.env.VITE_GA_MEASUREMENT_ID;
    if (gaId) {
      initAnalytics(gaId);
    }
  }, []);

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter
          future={{
            v7_startTransition: true,
            v7_relativeSplatPath: true,
          }}
        >
          <OfflineIndicator />
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<HostLanding />} />
            <Route path="/login" element={<Login />} />
            <Route path="/track" element={<ServiceTracking />} />
            {/* IGDERP-276d: mockup IA — Home / Employee / Request / Inbox / Profile.
                Sub-pages (absen, riwayat, slip, cuti, shift, jadwal) are reached
                from cards and hub buttons, not from tabs. */}
            <Route path="/m" element={<MobileShell />}>
              <Route path="login" element={<MLogin />} />
              <Route index element={<MHome />} />
              <Route path="absen" element={<MAbsen />} />
              <Route path="riwayat" element={<MHistory />} />
              <Route path="slip" element={<MSlip />} />
              <Route path="employee" element={<MEmployee />} />
              <Route path="employee/:id" element={<MEmployeeDetail />} />
              <Route path="request" element={<MRequest />} />
              <Route path="request/new" element={<MActivities />} />
              <Route path="request/:kind/:id" element={<MRequestDetail />} />
              <Route path="libur" element={<MLibur />} />
              <Route path="cuti" element={<LeaveList />} />
              <Route path="cuti/new" element={<LeaveRequestForm />} />
              <Route path="cuti/:id" element={<LeaveDetail />} />
              <Route path="shift" element={<ShiftSwapList />} />
              <Route path="shift/new" element={<ShiftSwapForm />} />
              <Route path="jadwal" element={<MSchedule />} />
              <Route path="inbox" element={<MInbox />} />
              <Route path="approvals" element={<MApproval />} />
              <Route path="approvals/:kind/:id" element={<MApprovalDetail />} />
              <Route path="profile" element={<MProfile />} />
            </Route>
            <Route path="/track/:serviceNumber" element={<ServiceTracking />} />
            {/* Short alias for nota print / WA share — same page, shorter URL */}
            <Route path="/s/:serviceNumber" element={<ServiceTracking />} />
            <Route path="/r/:token" element={<RequestIntakePage />} />
            <Route path="/c/:token" element={<CustomerIntakePage />} />
            
            {/* Protected Routes with DashboardLayout */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ExecutiveDashboard />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/executive"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ExecutiveDashboard />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sales"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SalesDashboard />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/inventory"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <InventoryDashboard />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/service"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceDashboard />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Sales Landing */}
            <Route
              path="/sales"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SalesLanding />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* POS Route — full page, no sidebar */}
            <Route
              path="/pos"
              element={
                <ProtectedRoute>
                  <POSLayout>
                    <POSTransaksi />
                  </POSLayout>
                </ProtectedRoute>
              }
            />
            {/* IGDERP-241 (D5): offline queue receipt — plain print sheet, no menu */}
            <Route
              path="/pos/offline-receipt/:key"
              element={<OfflineReceiptPrint />}
            />
            
            {/* Master Data - Products */}
            <Route
              path="/products"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ProductList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/products/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ProductForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/products/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ProductDetail mode="view" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/products/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ProductDetail mode="edit" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Master Data - Customers */}
            <Route
              path="/customers"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/customers/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/customers/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* IGDERP-375: /edit merged into the 3-tab detail page — keep the old URL working */}
            <Route
              path="/customers/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Master Data - Suppliers */}
            <Route
              path="/suppliers"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SupplierList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/suppliers/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SupplierForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/suppliers/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SupplierDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/suppliers/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SupplierForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Master Data - Categories */}
            <Route
              path="/categories"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CategoryList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/categories/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CategoryForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/categories/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CategoryDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/categories/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CategoryForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Master Data - Brands */}
            <Route
              path="/brands"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BrandList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/brands/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BrandForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/brands/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BrandDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/brands/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BrandForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Master Data - Colors */}
            <Route path="/colors" element={<ProtectedRoute><DashboardLayout><ColorList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/colors/new" element={<ProtectedRoute><DashboardLayout><ColorForm /></DashboardLayout></ProtectedRoute>} />
            <Route path="/colors/:id" element={<ProtectedRoute><DashboardLayout><ColorDetail /></DashboardLayout></ProtectedRoute>} />
            <Route path="/colors/:id/edit" element={<ProtectedRoute><DashboardLayout><ColorForm /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Units */}
            <Route path="/units" element={<ProtectedRoute><DashboardLayout><UnitList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/units/new" element={<ProtectedRoute><DashboardLayout><UnitForm /></DashboardLayout></ProtectedRoute>} />
            <Route path="/units/:id" element={<ProtectedRoute><DashboardLayout><UnitDetail /></DashboardLayout></ProtectedRoute>} />
            <Route path="/units/:id/edit" element={<ProtectedRoute><DashboardLayout><UnitForm /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Sizes */}
            <Route path="/sizes" element={<ProtectedRoute><DashboardLayout><SizeList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/sizes/new" element={<ProtectedRoute><DashboardLayout><SizeForm /></DashboardLayout></ProtectedRoute>} />
            <Route path="/sizes/:id" element={<ProtectedRoute><DashboardLayout><SizeDetail /></DashboardLayout></ProtectedRoute>} />
            <Route path="/sizes/:id/edit" element={<ProtectedRoute><DashboardLayout><SizeForm /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Product Grades (IGDERP-333, global) */}
            <Route path="/product-grades" element={<ProtectedRoute><DashboardLayout><ProductGradeList /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Expeditions */}
            <Route path="/expeditions" element={<ProtectedRoute><DashboardLayout><ExpeditionList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/expeditions/new" element={<ProtectedRoute><DashboardLayout><ExpeditionForm /></DashboardLayout></ProtectedRoute>} />
            <Route path="/expeditions/:id" element={<ProtectedRoute><DashboardLayout><ExpeditionDetail /></DashboardLayout></ProtectedRoute>} />
            <Route path="/expeditions/:id/edit" element={<ProtectedRoute><DashboardLayout><ExpeditionForm /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Sales Types */}
            <Route path="/customer-types" element={<ProtectedRoute><DashboardLayout><CustomerTypeList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/customer-types/new" element={<ProtectedRoute><DashboardLayout><CustomerTypeForm /></DashboardLayout></ProtectedRoute>} />
            <Route path="/customer-types/:id" element={<ProtectedRoute><DashboardLayout><CustomerTypeDetail /></DashboardLayout></ProtectedRoute>} />
            <Route path="/customer-types/:id/edit" element={<ProtectedRoute><DashboardLayout><CustomerTypeForm /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Staff (HR masters, under Staff > Master Data) + Libur/Shift */}
            <Route path="/hr/master-data/cuti" element={<ProtectedRoute><DashboardLayout><LeaveTypeList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/denda" element={<ProtectedRoute><DashboardLayout><PenaltyTypeList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/komponen-payroll" element={<ProtectedRoute><DashboardLayout><PayrollComponentList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/grade" element={<ProtectedRoute><DashboardLayout><GradeList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/jabatan" element={<ProtectedRoute><DashboardLayout><PositionList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/working-location" element={<Navigate to="/branches" replace />} />
            <Route path="/hr/master-data/shift" element={<ProtectedRoute><DashboardLayout><ShiftMasterPage /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/kpi" element={<ProtectedRoute><DashboardLayout><KpiAspectMasterList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/hr/master-data/kpi/:divisionId" element={<ProtectedRoute><DashboardLayout><KpiAspectDivision /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Payment Terms */}
            <Route path="/payment-terms" element={<ProtectedRoute><DashboardLayout><PaymentTermList /></DashboardLayout></ProtectedRoute>} />
            <Route path="/payment-terms/new" element={<ProtectedRoute><DashboardLayout><PaymentTermForm /></DashboardLayout></ProtectedRoute>} />
            <Route path="/payment-terms/:id" element={<ProtectedRoute><DashboardLayout><PaymentTermDetail /></DashboardLayout></ProtectedRoute>} />
            <Route path="/payment-terms/:id/edit" element={<ProtectedRoute><DashboardLayout><PaymentTermForm /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Payment Methods (IGDERP-388: CRUD + POS/SR toggles in-row) */}
            <Route path="/payment-methods" element={<ProtectedRoute><DashboardLayout><PaymentMethodList /></DashboardLayout></ProtectedRoute>} />

            {/* Master Data - Customer Tiers */}
            <Route
              path="/customer-tiers"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerTierList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/customer-tiers/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerTierDetail mode="view" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/customer-tiers/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CustomerTierDetail mode="edit" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />

            {/* Master Data - Service Types */}
            <Route
              path="/service-types"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceTypeList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-types/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceTypeForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-types/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceTypeDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-types/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceTypeForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Branches */}
            <Route
              path="/branches"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BranchList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/branches/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BranchForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/branches/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BranchDetail mode="view" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/branches/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BranchDetail mode="edit" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Sales */}
            <Route
              path="/sales/history"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SalesHistory />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/sales/transactions/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SalesTransactionDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/sales/transactions/:id/print"
              element={<SalesReceiptPrint />}
            />
            <Route
              path="/sales/returns"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ReturnsList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/sales/returns/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SalesReturnForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/sales/returns/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <SalesReturnDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />

            {/* Services Landing */}
            <Route
              path="/services"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceLanding />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Smart Repair (E-FE) — full-page like POS, no sidebar */}
            <Route
              path="/services/smart-repair"
              element={
                <ProtectedRoute>
                  <POSLayout headerNav={<SmartRepairTopNav />}>
                    <SmartRepairPage />
                  </POSLayout>
                </ProtectedRoute>
              }
            />
            {/* Smart Repair — Queue */}
            <Route
              path="/services/smart-repair/queue"
              element={
                <ProtectedRoute>
                  <POSLayout headerNav={<SmartRepairTopNav />}>
                    <SmartRepairQueuePage />
                  </POSLayout>
                </ProtectedRoute>
              }
            />
            {/* Smart Repair — Detail Service Order (IGDERP-133: lifecycle 6 + Cancel) */}
            <Route
              path="/services/smart-repair/:id"
              element={
                <ProtectedRoute>
                  <POSLayout headerNav={<SmartRepairTopNav />}>
                    <SmartRepairDetailPage />
                  </POSLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-orders/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceOrderDetailPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Kelengkapan CRUD (E-FE) */}
            <Route
              path="/service-checkpoints"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceCheckpointList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Tipe Perangkat master (IGDERP-169) */}
            <Route
              path="/device-types"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <DeviceTypeList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Service Orders */}
            <Route
              path="/service-orders"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceOrderList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-orders/my"
              element={<Navigate to="/services/smart-repair/queue" replace />}
            />
            <Route
              path="/service-orders/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceOrderForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-orders/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceOrderForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-orders/:id/print"
              element={<ServiceOrderPrint />}
            />
            
            {/* Service Returns */}
            <Route
              path="/service-returns"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceReturnsList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-returns/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceReturnForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-returns/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceReturnDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Warehouse Landing */}
            <Route
              path="/warehouse"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <WarehouseLanding />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Warehouse Management (D2/D3) */}
            <Route
              path="/warehouses"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <WarehouseList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Stock correction log (IGDERP-339) — static path before :id */}
            <Route
              path="/warehouses/corrections"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CorrectionLogPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/warehouses/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <WarehouseDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Rak list (IGDERP-345, Master Data > Product) */}
            <Route
              path="/racks"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RakListPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Rak avalon list (IGDERP-345 rev, opened from a Rak row) */}
            <Route
              path="/racks/:warehouseId/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RakAvalonPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Inventory */}
            <Route
              path="/inventory/stock"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/stock-in"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockIn />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/stock-out"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockOut />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/transfer"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockTransferList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/transfer/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockTransfer />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/transfer/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockTransferDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/mutasi"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <MutasiList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/mutasi/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <Mutasi />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/mutasi/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockTransferDetail backPath="/inventory/mutasi" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/mutasi/:id/checklist"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <MutasiChecklist />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/opname"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockOpnameList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/opname/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockOpnameDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/opname/:id/count"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockOpnameCount />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* IGDERP-177: signed result document (print/PDF) */}
            <Route
              path="/inventory/opname/:id/dokumen"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <OpnameResultDoc />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/adjustment"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockAdjustment />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/movements"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockMovementHistory />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/alerts"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <LowStockAlerts />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Finance Landing */}
            <Route
              path="/finance"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <FinanceLanding />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Finance */}
            <Route
              path="/finance/coa"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <COAList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/coa/mappings"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CoaMappingsPanel />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/coa/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <COAForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/coa/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <COAForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/coa/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <COADetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/journal"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <JournalEntriesList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/journal/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <JournalEntryForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/journal/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <JournalEntryDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/journal/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <JournalEntryForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/cash-transfer"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <CashTransferList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/expenses"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ExpensesList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/expenses/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ExpenseForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/expenses/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ExpenseDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/expenses/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ExpenseForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/petty-cash"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PettyCashList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/petty-cash/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PettyCashFundForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/petty-cash/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PettyCashDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/ar"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ARList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/ar/:customerId"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ARDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/reports"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <FinancialReports />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Employees Landing */}
            <Route
              path="/employees"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <EmployeeLanding />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* HR */}
            <Route
              path="/hr/employees"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <EmployeeList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/employees/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <EmployeeDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/employees/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <EmployeeEditForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/departments"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <DepartmentList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/attendance"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <AttendanceList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/attendance/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <AttendanceDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/approval/cuti"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ApprovalCutiPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/approval/pengajuan-libur"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ApprovalLiburPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/approval/presensi"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ApprovalPresensiPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/approval/tukar-shift"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <TukarShiftPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/approval/lembur"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <LemburPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/payroll"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PayrollList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/payroll/calculate"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PayrollCalculationForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/payroll/my-slips"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <MySlips />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/approvals"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ApprovalsInbox />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/shift-swap"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ShiftSwapList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/shift-swap/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ShiftSwapForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/payroll/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PayrollDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/payroll/:id/payslip"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PayslipView />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/kpi"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <KPIDivisionList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/kpi/assign"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <KPIAssign />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/kpi/division/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <KPIDivisionEdit />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/kpi/employee/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <KPIDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Purchasing Landing */}
            <Route
              path="/purchasing"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchasingLanding />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Purchasing */}
            {/* IGDERP-332: single supplier master at /suppliers — purchasing copy redirects */}
            <Route path="/purchasing/suppliers" element={<Navigate to="/suppliers" replace />} />
            <Route path="/purchasing/suppliers/new" element={<Navigate to="/suppliers/new" replace />} />
            <Route path="/purchasing/suppliers/:id" element={<PurchasingSupplierRedirect />} />
            <Route
              path="/purchasing/suppliers/:id/edit"
              element={<PurchasingSupplierRedirect suffix="/edit" />}
            />
            {/* Purchase Orders */}
            <Route
              path="/purchasing/po"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseOrderList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/po/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseOrderForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/po/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseOrderDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/po/:id/edit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseOrderForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Goods Receipts */}
            <Route
              path="/purchasing/goods-receipt"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/goods-receipt/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/goods-receipt/new/:poId"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/goods-receipt/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Legacy routes for backward compatibility */}
            <Route
              path="/purchasing/gr"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/gr/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/gr/new/:poId"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/gr/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GoodsReceiptDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* Users & Roles */}
            <Route
              path="/users"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <UserList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/users/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <UserDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/roles"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RoleList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/roles/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RoleDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/roles/:id/permissions"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RolePermissionPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/mandatory-rules"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <MandatoryRulesList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/mandatory-rules/:roleId"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <MandatoryRulesSetup />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/activity-logs"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ActivityLogPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />

            {/* New-module placeholder pages (sidebar restructure 2026-08-22) */}
            <Route
              path="/purchasing/invoices"
              element={<Navigate to="/purchasing/po" replace />}
            />
            <Route
              path="/purchasing/returns"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseReturnList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/returns/new"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseReturnForm />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/returns/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PurchaseReturnDetail />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/label-print/sheet"
              element={
                <ProtectedRoute>
                  <LabelPrintSheet />
                </ProtectedRoute>
              }
            />
            <Route
              path="/purchasing/approval"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ApprovalSettingsPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/inventory/requests"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StockRequestList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/ap"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <APList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/assets"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Aset" description="Kelola aset tetap perusahaan" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/finance/prive"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Prive" description="Kelola prive (pengambilan pemilik)" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/kasbon"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Kasbon" description="Kelola kasbon karyawan" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/divisions"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <DivisionList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/libur"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <LiburQuotaPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/shifting"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ShiftingPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/shifting/assign/:employeeId"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <AssignShiftPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/hr/contracts"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ContractList />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Report section placeholders */}
            <Route
              path="/reports/purchase"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Laporan Purchase" description="Rekap laporan pembelian" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route path="/reports/expense" element={<Navigate to="/reports/purchase" replace />} />
            <Route
              path="/reports/sales"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RekapPenjualanPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/sales/product-stats"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <StatistikProdukPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/sales/invoices/:id"
              element={
                <ProtectedRoute>
                  <NotaPenjualanPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/sales/invoices/:id/profit"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RincianLabaPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/sales/invoices/:id/transactions"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <RincianTransaksiPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/sales/journals/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <DataJurnalPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route path="/reports/quotation" element={<Navigate to="/reports/sales" replace />} />
            <Route
              path="/reports/service"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <MonitoringTeknisiPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/service/notes"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PembukuanNotaPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/service/notes/:id"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <DetailNotaReportPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/inventory"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Laporan Inventory" description="Rekap laporan persediaan" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/staff"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Laporan Staff" description="Rekap laporan karyawan" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/outlet"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <TargetOutletPage />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            {/* Administrator placeholders */}
            <Route
              path="/admin/approval"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <ServiceApprovalSettings />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/general"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <GeneralSettings />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/general/barcode"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <BarcodeSetting />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/general/notifications"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <NotificationSettings />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sync"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Sync" description="Pengaturan sinkronisasi integrasi" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sync/whatsapp"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Sync WhatsApp" description="Sinkronisasi dengan WhatsApp" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sync/marketplace"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Sync Marketplace" description="Sinkronisasi dengan marketplace" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sync/website"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Sync Website" description="Sinkronisasi dengan website" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sync/platform"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PlaceholderPage title="Sync Platform" description="Sinkronisasi dengan platform lain" />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />

            {/* Password Requests */}
            <Route
              path="/password-requests"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <PasswordRequests />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />

            {/* Unauthorized Page */}
            <Route
              path="/unauthorized"
              element={
                <DashboardLayout>
                  <Unauthorized />
                </DashboardLayout>
              }
            />
            
            {/* Profile & Settings */}
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <Profile />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <Settings />
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
            
            {/* 404 - redirect to home */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <InstallPrompt />
          <PwaUpdatePrompt />
        </BrowserRouter>
        <Toaster position="top-right" theme={resolvedTheme} />
      </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
