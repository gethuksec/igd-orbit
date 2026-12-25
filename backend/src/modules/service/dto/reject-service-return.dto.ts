import { Transform } from 'class-transformer';
import { IsString, IsNotEmpty } from 'class-validator';

const trimString = ({ value }: { value: any }) =>
  typeof value === 'string' ? value.trim() : value;

export class RejectServiceReturnDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Alasan penolakan wajib diisi' })
  rejectionReason!: string;
}
