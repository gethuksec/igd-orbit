import { IsString, IsEnum, IsNumber, IsOptional, Min } from 'class-validator';

export enum PaymentMethod {
  CASH = 'cash',
  TRANSFER = 'transfer',
  QRIS = 'qris', // IGDERP-171: QRIS quick-pick alongside tunai/transfer
  E_WALLET = 'e_wallet',
  CREDIT_CARD = 'credit_card',
  DEBIT_CARD = 'debit_card',
  CREDIT = 'credit', // IGDERP-387: termin non-Tunai (no cash received)
}

export class ProcessPaymentDto {
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsNumber()
  @Min(0)
  amount!: number;

  @IsString()
  @IsOptional()
  reference?: string; // For transfer/e-wallet reference number

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  pickedUpBy?: string; // Nama pengambil — diteruskan ke auto-done saat pembayaran melunasi

  /** IGDERP-387: term id; non-Tunai records an AR invoice instead of a payment. */
  @IsString()
  @IsOptional()
  paymentTermId?: string;
}

