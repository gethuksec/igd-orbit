import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Completion of a purchase return: goods physically shipped back to the supplier. */
export class CompletePurchaseReturnDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsIn(['ap', 'cash', 'bank'])
  refund_method?: 'ap' | 'cash' | 'bank';

  @IsOptional()
  @IsUUID()
  refund_coa_id?: string;
}
