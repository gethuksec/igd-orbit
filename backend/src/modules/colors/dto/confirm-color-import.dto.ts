import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * Duplicate handling for color import confirm: `overwrite` updates the
 * existing color, `skip` leaves it untouched (counted as skipped).
 */
export enum ColorImportDuplicateMode {
  Overwrite = 'overwrite',
  Skip = 'skip',
}

export class ConfirmColorImportRowDto {
  @IsArray({ message: 'rowNumbers must be an array' })
  @IsInt({ each: true, message: 'Each row number must be an integer' })
  @Min(1, { each: true, message: 'Row number must be greater than zero' })
  rowNumbers!: number[];

  @IsString()
  @IsNotEmpty({ message: 'Nama Warna is required' })
  name!: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class ConfirmColorImportDto {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsOptional()
  @IsEnum(ColorImportDuplicateMode, {
    message: 'duplicateMode must be either overwrite or skip',
  })
  duplicateMode?: 'overwrite' | 'skip' = ColorImportDuplicateMode.Overwrite;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConfirmColorImportRowDto)
  rows!: ConfirmColorImportRowDto[];
}
