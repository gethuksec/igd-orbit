import { Transform } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsNumber,
  IsBoolean,
  IsUUID,
  IsArray,
  MaxLength,
  Min,
} from 'class-validator';

const trimString = ({ value }: { value: any }) =>
  typeof value === 'string' ? value.trim() : value;

export enum ResolutionType {
  RE_SERVICE = 're-service',
  REFUND = 'refund',
  DISCOUNT = 'discount',
  REPLACEMENT = 'replacement',
}

export class ApproveServiceReturnDto {
  @IsEnum(ResolutionType)
  @IsNotEmpty()
  resolutionType!: ResolutionType;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Resolusi wajib diisi' })
  resolution!: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  refundAmount?: number;

  @Transform(trimString)
  @IsString()
  @IsOptional()
  @MaxLength(32)
  refundMethod?: string;

  @IsUUID('4')
  @IsOptional()
  coaId?: string;

  @IsBoolean()
  @IsOptional()
  restockParts?: boolean;

  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  restockedPartIds?: string[];
}
