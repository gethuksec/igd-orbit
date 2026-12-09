import {
  IsString,
  IsNumber,
  Min,
  IsObject,
  IsOptional,
} from 'class-validator';

/**
 * Payment DTO
 * Method is validated against the payment_methods master in
 * SalesTransactionsService (IGDERP-388) — accepts legacy aliases.
 */
export class PaymentDto {
  @IsString({ message: 'Payment method must be a string' })
  method!: string;

  @IsNumber({}, { message: 'Amount must be a number' })
  @Min(0, { message: 'Amount must be greater than or equal to 0' })
  amount!: number;

  @IsObject({ message: 'Details must be an object' })
  @IsOptional()
  details?: Record<string, any>; // card last4, transfer ref, etc
}

