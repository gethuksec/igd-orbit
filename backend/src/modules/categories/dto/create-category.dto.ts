import {
  IsOptional,
  IsNotEmpty,
  IsString,
  IsUUID,
  IsNumber,
  IsObject,
  IsUrl,
  IsBoolean,
  Matches,
  MinLength,
} from 'class-validator';

/**
 * Create Category DTO
 * Validates category creation request payload
 */
export class CreateCategoryDto {
  @IsString({ message: 'Code must be a string' })
  @Matches(/^[A-Z0-9]{10}$/, {
    message: 'Code must be 10 uppercase alphanumeric characters (A-Z, 0-9)',
  })
  @IsOptional()
  code?: string; // Auto-generate (10-digit) if not provided

  @IsString({ message: 'Name must be a string' })
  @IsNotEmpty({ message: 'Category name is required' })
  @MinLength(5, { message: 'Category name must be at least 5 characters' })
  name!: string;

  @IsString({ message: 'Description must be a string' })
  @IsOptional()
  description?: string;

  @IsUUID('4', { message: 'Parent category ID must be a valid UUID' })
  @IsOptional()
  parentCategoryId?: string;

  @IsNumber({}, { message: 'Sort order must be a number' })
  @IsOptional()
  sortOrder?: number;

  @IsUrl({}, { message: 'Image URL must be a valid URL' })
  @IsOptional()
  imageUrl?: string;

  @IsObject({ message: 'Tier margins must be an object' })
  @IsOptional()
  tierMargins?: Record<string, number>;

  @IsString({ message: 'Rack prefix must be a string' })
  @Matches(/^[A-Z]{3}$/, {
    message: 'Rack prefix must be 3 uppercase letters (A-Z)',
  })
  @IsOptional()
  rackPrefix?: string; // IGDERP-324: frozen readable prefix, auto-suggested when omitted

  @IsBoolean({ message: 'Status must be a boolean' })
  @IsOptional()
  isActive?: boolean;
}

