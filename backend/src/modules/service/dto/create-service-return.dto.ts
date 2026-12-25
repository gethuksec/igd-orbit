import { Transform } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsBoolean,
} from 'class-validator';

const trimString = ({ value }: { value: any }) =>
  typeof value === 'string' ? value.trim() : value;

export enum ReturnType {
  RE_SERVICE = 're-service',
  COMPLAINT = 'complaint',
  WARRANTY = 'warranty',
  COMBINATION = 'combination',
}

export class CreateServiceReturnDto {
  @IsString()
  @IsNotEmpty()
  serviceOrderId!: string;

  @IsEnum(ReturnType)
  @IsNotEmpty()
  returnType!: ReturnType;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Alasan retur wajib diisi' })
  returnReason!: string;

  @Transform(trimString)
  @IsString()
  @IsOptional()
  @IsNotEmpty({ message: 'Komplain pelanggan tidak boleh kosong' })
  customerComplaint?: string;

  @IsBoolean()
  @IsOptional()
  isWithinWarranty?: boolean;

  @IsBoolean()
  @IsOptional()
  isWithinReturnPeriod?: boolean;
}
