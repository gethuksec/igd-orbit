import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class PayExpenseDto {
  @IsIn(['cash', 'transfer', 'qris'])
  @IsNotEmpty()
  payment_method!: 'cash' | 'transfer' | 'qris';

  @IsOptional()
  @IsUUID()
  bank_account_id?: string;

  @IsOptional()
  @IsString()
  payment_ref?: string;

  @IsOptional()
  @IsDateString()
  payment_date?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
