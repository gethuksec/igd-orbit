import {
  IsUUID,
  IsOptional,
  IsArray,
  ValidateNested,
  IsNumber,
  Min,
  Max,
  IsString,
  IsDateString,
  IsIn,
  IsBoolean,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class PosTransactionItemDto {
  @IsUUID('4', { message: 'Product ID must be a valid UUID' })
  productId!: string;

  @IsNumber({}, { message: 'Quantity must be a number' })
  @Min(0, { message: 'Quantity must be positive' })
  quantity!: number;

  @IsNumber({}, { message: 'Unit price must be a number' })
  @Min(0, { message: 'Unit price must be positive' })
  unitPrice!: number;

  @IsNumber({}, { message: 'Discount must be a number' })
  @Min(0)
  @IsOptional()
  discountAmount?: number;

  @IsString()
  @IsOptional()
  serialNumber?: string;

  @IsString()
  @IsOptional()
  batchNumber?: string;

  @IsBoolean()
  @IsOptional()
  isManualPrice?: boolean;
}

export class PosPaymentDto {
  // IGDERP-388: validated against the payment_methods master in
  // PosService (surface 'pos') — accepts legacy aliases, stores canonical.
  @IsString({ message: 'Invalid payment method' })
  method!: string;

  @IsNumber({}, { message: 'Amount must be a number' })
  @Min(0)
  amount!: number;

  @IsOptional()
  details?: Record<string, any>;
}

export class CreatePosTransactionDto {
  @IsUUID('4', { message: 'Branch ID must be a valid UUID' })
  branchId!: string;

  @IsUUID('4', { message: 'Customer ID must be a valid UUID' })
  @IsOptional()
  customerId?: string;

  @IsUUID('4', { message: 'Payment term ID must be a valid UUID' })
  @IsOptional()
  paymentTermId?: string;

  @IsUUID('4', { message: 'Sales person ID must be a valid UUID' })
  @IsOptional()
  salesPersonId?: string;

  @IsUUID('4', { message: 'Warehouse ID must be a valid UUID' })
  @IsOptional()
  warehouseId?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PosTransactionItemDto)
  items!: PosTransactionItemDto[];

  @IsNumber({})
  @Min(0)
  @Max(100)
  @IsOptional()
  discountPercentage?: number;

  @IsNumber({})
  @Min(0)
  @IsOptional()
  discountAmount?: number;

  @IsNumber({})
  @Min(0)
  @Max(100)
  @IsOptional()
  taxPercentage?: number;

  // T21: sales type (Tipe Customer) + draft status
  @IsString()
  @IsOptional()
  customerTypeId?: string;

  @IsIn(['pending', 'held', 'completed', 'draft'])
  @IsOptional()
  status?: string;

  @ValidateNested()
  @Type(() => PosPaymentDto)
  @IsOptional()
  payment?: PosPaymentDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PosPaymentDto)
  @IsOptional()
  payments?: PosPaymentDto[];

  @IsString()
  @IsOptional()
  receiptNotes?: string;

  @IsString()
  @IsOptional()
  internalNotes?: string;

  @IsString()
  @IsOptional()
  keterangan?: string;

  // IGDERP-334: capability-enforced dates (whitelist previously stripped them)
  @IsDateString({}, { message: 'Tanggal faktur must be a valid date' })
  @IsOptional()
  invoiceDate?: string;

  @IsDateString({}, { message: 'Tanggal jatuh tempo must be a valid date' })
  @IsOptional()
  dueDate?: string;

  // IGDERP-239: offline PoS sync idempotency key (FE-generated uuid v4)
  @IsUUID('4', { message: 'clientMutationId must be a valid UUID' })
  @IsOptional()
  clientMutationId?: string;

  @IsOptional()
  @IsBoolean()
  isShipped?: boolean;

  @IsOptional()
  @IsUUID('4')
  expeditionId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  shippingCost?: number;

  @IsOptional()
  @IsIn(['BUYER', 'NONE'])
  shippingBearer?: 'BUYER' | 'NONE';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  shippingAddress?: string;

  @IsOptional()
  @IsBoolean()
  isTransferOutlet?: boolean;

  @IsOptional()
  @IsUUID('4', { message: 'Target Warehouse ID must be a valid UUID' })
  targetWarehouseId?: string;

  @IsOptional()
  @IsBoolean()
  isManualNote?: boolean;
}
