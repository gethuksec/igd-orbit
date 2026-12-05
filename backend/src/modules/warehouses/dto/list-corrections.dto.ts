import { IsDateString, IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Filters for the global correction log (IGDERP-339).
 * All fields optional; pagination defaults page=1, limit=20 (max 100).
 */
export class ListCorrectionsDto {
  @IsOptional()
  @IsUUID(undefined, { message: 'warehouseId must be a valid UUID' })
  warehouseId?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'rackId must be a valid UUID' })
  rackId?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'productId must be a valid UUID' })
  productId?: string;

  @IsOptional()
  @IsEnum(['PENDING', 'APPROVED', 'REJECTED'], { message: 'status must be PENDING, APPROVED or REJECTED' })
  status?: 'PENDING' | 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsEnum(['MISCOUNT', 'DAMAGE_FOUND'], { message: 'kind must be MISCOUNT or DAMAGE_FOUND' })
  kind?: 'MISCOUNT' | 'DAMAGE_FOUND';

  @IsOptional()
  @IsDateString({}, { message: 'from must be a date string' })
  from?: string;

  @IsOptional()
  @IsDateString({}, { message: 'to must be a date string' })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page must be an integer' })
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1)
  @Max(100)
  limit?: number;
}
