import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export type OutletTargetStream = 'SERVICE' | 'SPAREPART';

export type OutletTargetMetric = 'OMZET' | 'TRANSAKSI' | 'CUSTOMER';

export class OutletTargetReportQueryDto {
  @Type(() => Number)
  @IsInt({ message: 'Year must be an integer' })
  @Min(2020, { message: 'Year must be at least 2020' })
  @Max(2100, { message: 'Year must be at most 2100' })
  @IsOptional()
  year?: number;

  @IsString({ message: 'Branch ID must be a string' })
  @IsOptional()
  branchId?: string;

  @Type(() => Number)
  @IsInt({ message: 'Shift month must be an integer' })
  @Min(1, { message: 'Shift month must be between 1 and 12' })
  @Max(12, { message: 'Shift month must be between 1 and 12' })
  @IsOptional()
  shiftMonth?: number;
}

export class OutletTargetConfigInputDto {
  @Type(() => Number)
  @IsNumber({}, { message: 'Shift count must be a number' })
  @Min(1, { message: 'Shift count must be at least 1' })
  @Max(10, { message: 'Shift count must be at most 10' })
  @IsOptional()
  shiftCount?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Days per month must be a number' })
  @Min(1, { message: 'Days per month must be at least 1' })
  @Max(31, { message: 'Days per month must be at most 31' })
  @IsOptional()
  daysPerMonth?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'CS omzet factor must be a number' })
  @Min(0, { message: 'CS omzet factor must be greater than or equal to 0' })
  @IsOptional()
  csOmzetFactor?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'CS transaction factor must be a number' })
  @Min(0, { message: 'CS transaction factor must be greater than or equal to 0' })
  @IsOptional()
  csTrxFactor?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'CS rating factor must be a number' })
  @Min(0, { message: 'CS rating factor must be greater than or equal to 0' })
  @IsOptional()
  csRatingFactor?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'SE omzet factor must be a number' })
  @Min(0, { message: 'SE omzet factor must be greater than or equal to 0' })
  @IsOptional()
  seOmzetFactor?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'SE transaction factor must be a number' })
  @Min(0, { message: 'SE transaction factor must be greater than or equal to 0' })
  @IsOptional()
  seTrxFactor?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Technician done factor must be a number' })
  @Min(0, { message: 'Technician done factor must be greater than or equal to 0' })
  @IsOptional()
  tcDoneFactor?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Expected service percentage must be a number' })
  @Min(0, { message: 'Expected service percentage must be greater than or equal to 0' })
  @IsOptional()
  expectedSrvPct?: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Expected sales percentage must be a number' })
  @Min(0, { message: 'Expected sales percentage must be greater than or equal to 0' })
  @IsOptional()
  expectedSlsPct?: number;
}

export class UpsertOutletTargetItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Month must be an integer' })
  @Min(1, { message: 'Month must be between 1 and 12' })
  @Max(12, { message: 'Month must be between 1 and 12' })
  month!: number;

  @IsIn(['SERVICE', 'SPAREPART'], { message: 'Stream must be SERVICE or SPAREPART' })
  stream!: OutletTargetStream;

  @IsIn(['OMZET', 'TRANSAKSI', 'CUSTOMER'], {
    message: 'Metric must be OMZET, TRANSAKSI, or CUSTOMER',
  })
  metric!: OutletTargetMetric;

  @Type(() => Number)
  @IsNumber({}, { message: 'Target must be a number' })
  @Min(0, { message: 'Target must be greater than or equal to 0' })
  target!: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Kontribusi must be a number' })
  @Min(0, { message: 'Kontribusi must be between 0 and 100' })
  @Max(100, { message: 'Kontribusi must be between 0 and 100' })
  kontribusi!: number;
}

export class UpsertOutletTargetsDto {
  @IsString({ message: 'Branch ID must be a string' })
  @IsNotEmpty({ message: 'Branch ID is required' })
  branchId!: string;

  @Type(() => Number)
  @IsInt({ message: 'Year must be an integer' })
  @Min(2020, { message: 'Year must be at least 2020' })
  @Max(2100, { message: 'Year must be at most 2100' })
  year!: number;

  @IsArray({ message: 'Targets must be an array' })
  @ValidateNested({ each: true })
  @Type(() => UpsertOutletTargetItemDto)
  targets!: UpsertOutletTargetItemDto[];

  @ValidateNested()
  @Type(() => OutletTargetConfigInputDto)
  @IsOptional()
  config?: OutletTargetConfigInputDto;
}

export class ImportTemplateQueryDto {
  @IsString({ message: 'Branch ID must be a string' })
  @IsNotEmpty({ message: 'Branch ID is required' })
  branchId!: string;

  @Type(() => Number)
  @IsInt({ message: 'Year must be an integer' })
  @Min(2020, { message: 'Year must be at least 2020' })
  @Max(2100, { message: 'Year must be at most 2100' })
  year!: number;
}

export class ImportConfirmDto {
  @IsString({ message: 'Branch ID must be a string' })
  @IsNotEmpty({ message: 'Branch ID is required' })
  branchId!: string;

  @Type(() => Number)
  @IsInt({ message: 'Year must be an integer' })
  @Min(2020, { message: 'Year must be at least 2020' })
  @Max(2100, { message: 'Year must be at most 2100' })
  year!: number;

  @IsArray({ message: 'Rows must be an array' })
  @ValidateNested({ each: true })
  @Type(() => UpsertOutletTargetItemDto)
  rows!: UpsertOutletTargetItemDto[];
}
