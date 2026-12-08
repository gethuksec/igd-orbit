import {
  IsOptional,
  IsNotEmpty,
  IsString,
} from 'class-validator';

/**
 * Create Customer Type DTO
 * Validates customer type creation request payload
 */
export class CreateCustomerTypeDto {
  @IsString({ message: 'Code must be a string' })
  @IsOptional()
  code?: string; // Auto-generate if not provided

  @IsString({ message: 'Name must be a string' })
  @IsNotEmpty({ message: 'Customer type name is required' })
  name!: string;

  @IsOptional()
  isActive?: boolean; // Defaults to true on creation
}
