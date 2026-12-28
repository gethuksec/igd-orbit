import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { BullModule } from '@nestjs/bullmq';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './shared/modules/prisma.module';
import { SchedulerModule } from './shared/modules/scheduler';
import { appConfig, databaseConfig, redisConfig, jwtConfig, notificationsConfig } from './config';
import { resolveRedisOptions } from './shared/modules/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ProductsModule } from './modules/products/products.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { ProductGradesModule } from './modules/product-grades/product-grades.module';
import { BrandsModule } from './modules/brands/brands.module';
import { ColorsModule } from './modules/colors/colors.module';
import { UnitsModule } from './modules/units/units.module';
import { SizesModule } from './modules/sizes/sizes.module';
import { ExpeditionsModule } from './modules/expeditions/expeditions.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';
import { CustomerTypesModule } from './modules/customer-types/customer-types.module';
import { WilayahModule } from './modules/wilayah/wilayah.module';
import { LeaveTypesModule } from './modules/leave-types/leave-types.module';
import { PenaltyTypesModule } from './modules/penalty-types/penalty-types.module';
import { LiburModule } from './modules/libur/libur.module';
import { ShiftsModule } from './modules/shifts/shifts.module';
import { ContractsModule } from './modules/contracts/contracts.module';
import { WorkingLocationsModule } from './modules/working-locations/working-locations.module';
import { CustomersModule } from './modules/customers/customers.module';
import { SalesModule } from './modules/sales/sales.module';
import { OutletTargetsModule } from './modules/outlet-targets/outlet-targets.module';
import { CostingModule } from './modules/costing/costing.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ServiceModule } from './modules/service/service.module';
import { BranchesModule } from './modules/branches/branches.module';
import { PublicModule } from './modules/public/public.module';
import { FinanceModule } from './modules/finance/finance.module';
import { HRModule } from './modules/hr/hr.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { WebSocketModule } from './modules/websocket/websocket.module';
import { NotificationsModule } from './modules/notifications';
import { RolesModule } from './modules/roles/roles.module';
import { MandatoryRulesModule } from './modules/mandatory-rules/mandatory-rules.module';
import { CustomerTiersModule } from './modules/customer-tiers/customer-tiers.module';
import { PaymentTermsModule } from './modules/payment-terms/payment-terms.module';
import { PaymentMethodsModule } from './modules/payment-methods/payment-methods.module';
import { ServiceCheckpointsModule } from './modules/service-checkpoints/service-checkpoints.module';
import { DeviceTypesModule } from './modules/device-types/device-types.module';
import { PosModule } from './modules/pos/pos.module';
import { StockRequestsModule } from './modules/stock-requests/stock-requests.module';
import { StockInModule } from './modules/stock-in/stock-in.module';
import { StockOutModule } from './modules/stock-out/stock-out.module';
import { TransferStockModule } from './modules/transfer-stock/transfer-stock.module';
import { MutasiModule } from './modules/mutasi/mutasi.module';
import { ApprovalSettingsModule } from './modules/approval-settings/approval-settings.module';
import { CompanySettingsModule } from './modules/company-settings/company-settings.module';
import { LabelPrintingModule } from './modules/label-printing/label-printing.module';
import { FileAccessModule } from './modules/file-access/file-access.module';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig, databaseConfig, redisConfig, jwtConfig, notificationsConfig],
      envFilePath: ['.env.local', '.env'],
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: resolveRedisOptions(configService.get('redis')),
      }),
    }),
    PrismaModule,
    SchedulerModule,
    AuthModule,
    UsersModule,
    ProductsModule,
    CategoriesModule,
    ProductGradesModule,
    BrandsModule,
    ColorsModule,
    UnitsModule,
    SizesModule,
    ExpeditionsModule,
    WarehousesModule,
    CustomerTypesModule,
    WilayahModule,
    LeaveTypesModule,
    PenaltyTypesModule,
    LiburModule,
    ShiftsModule,
    ContractsModule,
    WorkingLocationsModule,
    CustomersModule,
    SuppliersModule,
    SalesModule,
    OutletTargetsModule,
    InventoryModule,
    CostingModule,
    ServiceModule,
    BranchesModule,
    PublicModule,
    FinanceModule,
    HRModule,
    PurchasingModule,
    DashboardModule,
    WebSocketModule,
    RolesModule,
    MandatoryRulesModule,
    CustomerTiersModule,
    PaymentTermsModule,
    PaymentMethodsModule,
    ServiceCheckpointsModule,
    DeviceTypesModule,
    PosModule,
    StockRequestsModule,
    StockInModule,
    StockOutModule,
    TransferStockModule,
    MutasiModule,
    ApprovalSettingsModule,
    CompanySettingsModule,
    LabelPrintingModule,
    FileAccessModule,
    AuditLogsModule,
    NotificationsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
