import { IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';

/**
 * Request a per-avalon stock correction (IGDERP-339).
 * newQuantity is the counted actual qty; delta = new - old.
 * DAMAGE_FOUND only reduces (found-damaged units move to central-bad).
 */
export class RequestStockCorrectionDto {
  @IsUUID('4', { message: 'productId must be a valid UUID' })
  productId!: string;

  @IsNumber({}, { message: 'newQuantity must be a number' })
  @Min(0, { message: 'newQuantity must be at least 0' })
  newQuantity!: number;

  @IsEnum(['MISCOUNT', 'DAMAGE_FOUND'], { message: 'kind must be MISCOUNT or DAMAGE_FOUND' })
  kind!: 'MISCOUNT' | 'DAMAGE_FOUND';

  @IsString({ message: 'reason is required' })
  @IsNotEmpty({ message: 'reason is required' })
  reason!: string;

  @IsOptional()
  @IsString({ message: 'notes must be a string' })
  notes?: string;
}
