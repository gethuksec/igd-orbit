import { IsOptional, IsString } from 'class-validator';

/**
 * Review a pending correction (IGDERP-339 approve/reject).
 * Rejections should carry a note explaining why.
 */
export class ReviewStockCorrectionDto {
  @IsOptional()
  @IsString({ message: 'notes must be a string' })
  notes?: string;
}
