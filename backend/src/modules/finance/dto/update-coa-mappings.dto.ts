import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateCoaMappingItemDto {
  @IsString()
  @IsNotEmpty()
  mappingKey!: string;

  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @IsUUID()
  coaId!: string;
}

export class UpdateCoaMappingsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => UpdateCoaMappingItemDto)
  items!: UpdateCoaMappingItemDto[];
}
