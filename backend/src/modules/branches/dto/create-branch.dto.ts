import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsObject,
  IsIn,
  IsNumber,
  IsInt,
  Min,
  Max,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateBranchDto {
  @IsString({ message: 'Code must be a string' })
  @IsOptional()
  code?: string; // Optional, will be auto-generated if not provided

  @IsString({ message: 'Name must be a string' })
  @IsNotEmpty({ message: 'Name is required' })
  name!: string;

  @IsString({ message: 'Group must be a string' })
  @IsOptional()
  group?: string;

  @IsString({ message: 'Phone must be a string' })
  @IsOptional()
  phone?: string;

  @IsString({ message: 'Email must be a string' })
  @IsOptional()
  email?: string;

  @IsString({ message: 'Address must be a string' })
  @IsOptional()
  address?: string;

  @IsString({ message: 'Subdistrict must be a string' })
  @IsOptional()
  subdistrict?: string;

  @IsString({ message: 'City must be a string' })
  @IsOptional()
  city?: string;

  @IsString({ message: 'Province must be a string' })
  @IsOptional()
  province?: string;

  @IsString({ message: 'Director must be a string' })
  @IsOptional()
  director?: string;

  @IsString({ message: 'Contact person must be a string' })
  @IsOptional()
  contactPerson?: string;

  @IsString({ message: 'Mobile phone must be a string' })
  @IsOptional()
  mobilePhone?: string;

  @IsString({ message: 'Print header title must be a string' })
  @IsOptional()
  printHeaderTitle?: string | null;

  @IsString({ message: 'Print header subtitle must be a string' })
  @IsOptional()
  printHeaderSubtitle?: string | null;

  @IsString({ message: 'Head of Service ID must be a string' })
  @IsOptional()
  headOfServiceId?: string;

  @IsBoolean({ message: 'isActive must be a boolean' })
  @IsOptional()
  isActive?: boolean = true;

  @IsOptional()
  @IsIn(['SALES', 'NON_SALES'])
  type?: 'SALES' | 'NON_SALES';

  @ValidateIf((_, v) => v !== null)
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @ValidateIf((_, v) => v !== null)
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(50000)
  attendanceRadiusM?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  outletLevel?: number;

  @IsObject({ message: 'Operating hours must be an object' })
  @IsOptional()
  operatingHours?: Record<string, any>; // JSONB format
}

