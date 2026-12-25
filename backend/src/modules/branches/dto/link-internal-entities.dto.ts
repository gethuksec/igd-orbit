import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class LinkInternalEntitiesDto {
  @IsOptional()
  @IsString()
  customerId?: string | null;

  @IsOptional()
  @IsString()
  supplierId?: string | null;

  @IsOptional()
  @IsBoolean()
  autoCreateCustomer?: boolean;

  @IsOptional()
  @IsBoolean()
  autoCreateSupplier?: boolean;
}
