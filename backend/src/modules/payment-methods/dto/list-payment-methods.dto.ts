import { IsOptional, IsString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * List Payment Methods DTO (IGDERP-388)
 * Validates query parameters for payment method listing.
 */
export class ListPaymentMethodsDto {
  @Type(() => Number)
  @IsInt({ message: 'Page must be an integer' })
  @Min(1, { message: 'Page must be at least 1' })
  @IsOptional()
  page?: number = 1;

  @Type(() => Number)
  @IsInt({ message: 'Limit must be an integer' })
  @Min(1, { message: 'Limit must be at least 1' })
  @Max(100, { message: 'Limit cannot exceed 100' })
  @IsOptional()
  limit?: number = 20;

  @IsString({ message: 'Search must be a string' })
  @IsOptional()
  search?: string;

  @Type(() => Boolean)
  @IsOptional()
  includeInactive?: boolean;

  @IsString()
  @IsOptional()
  status?: 'all' | 'active' | 'inactive';
}
