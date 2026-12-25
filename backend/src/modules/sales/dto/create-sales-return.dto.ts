import { Type, Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * Return line input for redesigned sales returns.
 */
export class CreateSalesReturnItemDto {
  @IsOptional()
  @IsUUID('4', { message: 'transactionItemId must be a valid UUID' })
  transactionItemId?: string;

  @IsUUID('4', { message: 'productId must be a valid UUID' })
  productId!: string;

  @IsNumber({}, { message: 'quantity must be a number' })
  @IsPositive({ message: 'quantity must be greater than 0' })
  quantity!: number;

  @IsOptional()
  @IsNumber({}, { message: 'unitPrice must be a number' })
  @Min(0, { message: 'unitPrice must be greater than or equal to 0' })
  unitPrice?: number;

  @IsOptional()
  @IsNumber({}, { message: 'discount must be a number' })
  @Min(0, { message: 'discount must be greater than or equal to 0' })
  discount?: number;
}

/**
 * Create Sales Return DTO — redesigned return workflow.
 *
 * Supports invoice-based partial/multiple returns and manual (Tanpa Faktur)
 * returns including consignment settlement.
 */
export class CreateSalesReturnDto {
  @IsOptional()
  @IsIn(['invoice', 'manual'], {
    message: 'mode must be one of: invoice, manual',
  })
  mode?: 'invoice' | 'manual' = 'invoice';

  @IsOptional()
  @IsUUID('4', { message: 'transactionId must be a valid UUID' })
  transactionId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'branchId must be a valid UUID' })
  branchId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'customerId must be a valid UUID' })
  customerId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'warehouseId must be a valid UUID' })
  warehouseId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'salesPersonId must be a valid UUID' })
  salesPersonId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'returnDate must be a valid date' })
  returnDate?: string;

  @IsOptional()
  @IsString({ message: 'reasonCategory must be a string' })
  @MaxLength(64, { message: 'reasonCategory maksimal 64 karakter' })
  reasonCategory?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Alasan retur harus berupa teks' })
  @IsNotEmpty({ message: 'Alasan retur wajib diisi' })
  @MaxLength(255, { message: 'Alasan retur maksimal 255 karakter' })
  reason!: string;

  @IsOptional()
  @IsString({ message: 'Catatan harus berupa teks' })
  notes?: string;

  @IsOptional()
  @IsBoolean({ message: 'isConsignment must be a boolean' })
  isConsignment?: boolean = false;

  @IsEnum(['cash', 'deposit', 'exchange', 'credit'], {
    message:
      'Penyelesaian harus salah satu dari: cash, deposit, exchange, credit',
  })
  settlementType!: 'cash' | 'deposit' | 'exchange' | 'credit';

  // Refund method for cash/deposit settlements — a payment_methods code.
  @IsOptional()
  @IsString({ message: 'Metode refund harus berupa teks' })
  @MaxLength(32, { message: 'Metode refund maksimal 32 karakter' })
  refundMethod?: string;

  @IsOptional()
  @IsUUID('4', { message: 'coaId must be a valid UUID' })
  coaId?: string;

  @IsOptional()
  @IsString({ message: 'referenceNumber must be a string' })
  @MaxLength(100, { message: 'referenceNumber maksimal 100 karakter' })
  referenceNumber?: string;

  @IsOptional()
  @IsNumber({}, { message: 'shippingRefund must be a number' })
  @Min(0, { message: 'shippingRefund must be greater than or equal to 0' })
  shippingRefund?: number = 0;

  @IsOptional()
  @IsNumber({}, { message: 'discountAdjustment must be a number' })
  @Min(0, {
    message: 'discountAdjustment must be greater than or equal to 0',
  })
  discountAdjustment?: number = 0;

  @IsOptional()
  @IsNumber({}, { message: 'roundingAdjustment must be a number' })
  roundingAdjustment?: number = 0;

  @IsOptional()
  @IsArray({ message: 'items must be an array' })
  @ValidateNested({ each: true })
  @Type(() => CreateSalesReturnItemDto)
  items?: CreateSalesReturnItemDto[];
}
