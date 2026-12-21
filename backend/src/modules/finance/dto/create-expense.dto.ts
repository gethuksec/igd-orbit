import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ExpenseItemDto {
  @IsUUID()
  gl_account_id!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class CreateExpenseDto {
  @IsDateString()
  expense_date!: string;

  @IsUUID()
  branch_id!: string;

  @IsUUID()
  bank_account_id!: string;

  @IsOptional()
  @IsIn(['cash', 'transfer', 'qris'])
  payment_method?: 'cash' | 'transfer' | 'qris';

  @IsOptional()
  @IsString()
  payment_ref?: string;

  @IsOptional()
  @IsIn([0, 0.11])
  ppn_rate?: number;

  @IsOptional()
  @IsIn([0, 0.02])
  pph23_rate?: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsUUID()
  department_id?: string;

  @IsOptional()
  @IsIn(['draft', 'pending'])
  status?: 'draft' | 'pending';

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExpenseItemDto)
  items!: ExpenseItemDto[];
}
