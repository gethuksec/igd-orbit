import { Module, forwardRef } from '@nestjs/common';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { ApprovalSettingsModule } from '../approval-settings/approval-settings.module';
import { LabelPrintingModule } from '../label-printing/label-printing.module';
import { PurchaseOrdersService } from './services/purchase-orders.service';
import { GoodsReceiptsService } from './services/goods-receipts.service';
import { PurchaseAttachmentsService } from './services/purchase-attachments.service';
import { PurchaseReturnsService } from './services/purchase-returns.service';
import { ApService } from './services/ap.service';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { GoodsReceiptsController } from './goods-receipts.controller';
import { PurchaseAttachmentsController } from './purchase-attachments.controller';
import { PurchaseReturnsController } from './purchase-returns.controller';
import { ApController } from './ap.controller';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [
    forwardRef(() => FinanceModule), // For journal entries integration
    ApprovalSettingsModule,
    LabelPrintingModule,
  ],
  providers: [
    StorageService,
    FileTokenService,
    PurchaseOrdersService,
    GoodsReceiptsService,
    PurchaseAttachmentsService,
    PurchaseReturnsService,
    ApService,
  ],
  controllers: [
    PurchaseOrdersController,
    GoodsReceiptsController,
    PurchaseAttachmentsController,
    PurchaseReturnsController,
    ApController,
  ],
  exports: [
    PurchaseOrdersService,
    GoodsReceiptsService,
    PurchaseAttachmentsService,
    PurchaseReturnsService,
    ApService,
  ],
})
export class PurchasingModule {}
