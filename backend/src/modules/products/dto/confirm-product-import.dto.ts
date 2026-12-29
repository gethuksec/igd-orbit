import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * One resolved warehouse opening-stock line.
 */
export class ConfirmProductStockDto {
  @IsUUID('4', { message: 'Warehouse ID must be a valid UUID' })
  @IsNotEmpty()
  warehouseId!: string;

  @IsNumber({}, { message: 'Quantity must be a number' })
  @Min(0, { message: 'Quantity must be >= 0' })
  quantity!: number;
}

/**
 * Duplicate handling for import confirm: `overwrite` updates the existing
 * product, `skip` leaves it untouched (counted as skipped).
 */
export enum ImportDuplicateMode {
  Overwrite = 'overwrite',
  Skip = 'skip',
}

/**
 * One preview-resolved product row sent back for confirmation.
 * categoryId/brandId come from preview resolution; categoryName/brandName
 * carry the auto-create path (preview is read-only, so unknown
 * category/brand names are created here at confirm time).
 */
export class ConfirmProductImportRowDto {
  @IsArray({ message: 'rowNumbers must be an array' })
  @IsNumber({}, { each: true })
  rowNumbers!: number[];

  @IsString()
  @IsOptional()
  barcode?: string;

  @IsString()
  @IsNotEmpty({ message: 'Product name is required' })
  name!: string;

  @IsString()
  @IsOptional()
  printedName?: string;

  @IsUUID('4', { message: 'Category ID must be a valid UUID' })
  @IsOptional()
  categoryId?: string;

  @IsString()
  @IsOptional()
  categoryName?: string;

  @IsUUID('4', { message: 'Brand ID must be a valid UUID' })
  @IsOptional()
  brandId?: string;

  @IsString()
  @IsOptional()
  brandName?: string;

  @IsUUID('4', { message: 'Unit ID must be a valid UUID' })
  @IsOptional()
  unitId?: string;

  @IsUUID('4', { message: 'Size ID must be a valid UUID' })
  @IsOptional()
  sizeId?: string;

  @IsUUID('4', { message: 'Color ID must be a valid UUID' })
  @IsOptional()
  colorId?: string;

  @IsString()
  @IsOptional()
  colorName?: string;

  @IsString()
  @IsOptional()
  grade?: string;

  @IsUUID('4', { message: 'Grade ID must be a valid UUID' })
  @IsOptional()
  gradeId?: string;

  @IsNumber({}, { message: 'Cost price must be a number' })
  @Min(0, { message: 'Cost price must be >= 0' })
  costPrice!: number;

  @IsBoolean()
  @IsOptional()
  isService?: boolean;

  @IsBoolean()
  @IsOptional()
  trackSerial?: boolean;

  @IsUUID('4', { message: 'Supplier ID must be a valid UUID' })
  @IsOptional()
  supplierId?: string;

  @IsObject({ message: 'Member pricing must be an object' })
  @IsOptional()
  memberPricing?: Record<string, any>;

  @IsObject({ message: 'Warranty by tier must be an object' })
  @IsOptional()
  warrantyByTier?: Record<string, number>; // IGDERP-359

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConfirmProductStockDto)
  @IsOptional()
  stocks?: ConfirmProductStockDto[];
}

export class ConfirmProductImportDto {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConfirmProductImportRowDto)
  rows!: ConfirmProductImportRowDto[];

  @IsOptional()
  @IsEnum(ImportDuplicateMode, { message: 'duplicateMode must be either overwrite or skip' })
  duplicateMode?: 'overwrite' | 'skip' = ImportDuplicateMode.Overwrite;
}
