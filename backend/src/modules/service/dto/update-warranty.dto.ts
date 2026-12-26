import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class UpdateOrderWarrantyDto {
  @IsInt()
  @Min(0)
  warrantyDays!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpdatePartWarrantyDto {
  @IsInt()
  @Min(0)
  warrantyDays!: number;
}
