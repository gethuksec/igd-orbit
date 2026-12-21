import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateCashTransferDto {
  @IsDateString()
  transfer_date!: string;

  @IsUUID()
  from_account_id!: string;

  @IsUUID()
  to_account_id!: string;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsNotEmpty()
  description!: string;

  @IsUUID()
  @IsOptional()
  branch_id?: string;

  @IsOptional()
  notes?: string;
}
