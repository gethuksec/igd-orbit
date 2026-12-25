import { Transform } from 'class-transformer';
import { IsString, IsOptional, IsEnum, IsNotEmpty } from 'class-validator';
import { ReturnType } from './create-service-return.dto';

const trimString = ({ value }: { value: any }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateServiceReturnDto {
  @IsEnum(ReturnType)
  @IsOptional()
  returnType?: ReturnType;

  @Transform(trimString)
  @IsString()
  @IsOptional()
  @IsNotEmpty({ message: 'Alasan retur wajib diisi' })
  returnReason?: string;

  @Transform(trimString)
  @IsString()
  @IsOptional()
  @IsNotEmpty({ message: 'Komplain pelanggan tidak boleh kosong' })
  customerComplaint?: string;
}
