import {
  IsOptional,
  IsNotEmpty,
  IsString,
  IsNumber,
  IsBoolean,
  Min,
} from "class-validator";
import { Transform, Type } from "class-transformer";

/**
 * Create CustomerTier DTO
 * Validates customer tier creation request payload
 */
export class CreateCustomerTierDto {
  @IsString({ message: "Code must be a string" })
  @IsOptional()
  code?: string; // Auto-generate if not provided

  @IsString({ message: "Name must be a string" })
  @IsNotEmpty({ message: "Customer tier name is required" })
  name!: string;

  @IsString({ message: "Description must be a string" })
  @IsOptional()
  description?: string;

  @IsNumber({}, { message: "Level must be a number" })
  @Min(0, { message: "Level must be at least 0" })
  @IsOptional()
  @Type(() => Number)
  level?: number;

  @IsNumber({}, { message: "Credit limit must be a number" })
  @Min(0, { message: "Credit limit must be at least 0" })
  @IsOptional()
  @Type(() => Number)
  creditLimit?: number;

  @IsNumber({}, { message: "Minimum purchase amount must be a number" })
  @Min(0, { message: "Minimum purchase amount must be at least 0" })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    return Number(value);
  })
  minPurchaseAmount?: number | null;

  @IsBoolean({ message: "isActive must be a boolean" })
  @IsOptional()
  isActive?: boolean;
}
