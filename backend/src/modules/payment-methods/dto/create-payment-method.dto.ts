import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Create Payment Method DTO (IGDERP-388)
 * `code` is the stored contract — auto-slugified from `name` when omitted.
 */
export class CreatePaymentMethodDto {
  @IsString({ message: 'Code must be a string' })
  @Matches(/^[a-z0-9-]+$/, {
    message: 'Code must be lowercase letters, numbers or dashes',
  })
  @IsOptional()
  code?: string;

  @IsString({ message: 'Name must be a string' })
  @IsNotEmpty({ message: 'Payment method name is required' })
  name!: string;

  @IsBoolean()
  @IsOptional()
  showInPos?: boolean;

  @IsBoolean()
  @IsOptional()
  showInSr?: boolean;

  @IsBoolean()
  @IsOptional()
  showInService?: boolean;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @Type(() => Number)
  @IsInt({ message: 'Sort order must be an integer' })
  @Min(0, { message: 'Sort order cannot be negative' })
  @IsOptional()
  sortOrder?: number;
}
