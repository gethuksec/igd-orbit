import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateIf,
} from 'class-validator';

/**
 * Create Warehouse DTO
 * Validates warehouse creation request payload. Scope/type combinations
 * are normalized and enforced by WarehousesService.
 */
export class CreateWarehouseDto {
  @IsString({ message: 'Code must be a string' })
  @IsOptional()
  code?: string; // Auto-generate (WH-XXXXXXXX) if not provided

  @IsString({ message: 'Name must be a string' })
  @IsNotEmpty({ message: 'Warehouse name is required' })
  name!: string;

  @IsString({ message: 'Warehouse type must be a string' })
  @IsOptional()
  type?: string; // GOOD or BAD (GOOD default; BAD allowed for OUTLET and SYSTEM)

  @IsString({ message: 'Warehouse scope must be a string' })
  @IsOptional()
  scope?: string; // OUTLET (default) or SYSTEM

  @IsUUID('4', { message: 'Outlet must be a valid UUID' })
  @IsOptional()
  outletId?: string | null; // Required for OUTLET scope, null for SYSTEM scope

  @IsString({ message: 'Subdistrict must be a string' })
  @IsOptional()
  subdistrict?: string;

  @IsString({ message: 'City must be a string' })
  @IsOptional()
  city?: string;

  @IsString({ message: 'Province must be a string' })
  @IsOptional()
  province?: string;

  @IsString({ message: 'Address must be a string' })
  @IsOptional()
  address?: string;

  @IsString({ message: 'Phone must be a string' })
  @IsOptional()
  phone?: string;

  @ValidateIf((o) => o.email !== undefined && o.email !== null && o.email !== '')
  @IsEmail({}, { message: 'Email must be a valid email address' })
  @IsOptional()
  email?: string;

  @IsString({ message: 'Contact person must be a string' })
  @IsOptional()
  contactPerson?: string;

  @IsString({ message: 'Mobile phone must be a string' })
  @IsOptional()
  mobilePhone?: string;

  @IsOptional()
  isActive?: boolean; // Defaults to true on creation

  @IsBoolean({ message: 'isMarketplace must be a boolean' })
  @IsOptional()
  isMarketplace?: boolean; // IGDERP-342: dedicated marketplace warehouse (SYSTEM, single active)

  // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
  @IsBoolean({ message: 'showOnPos must be a boolean' })
  @IsOptional()
  showOnPos?: boolean;

  @IsBoolean({ message: 'showOnSr must be a boolean' })
  @IsOptional()
  showOnSr?: boolean;

  @IsString({ message: 'sector must be a string' })
  @IsOptional()
  sector?: string; // SALES | SERVICE | GENERAL
}
