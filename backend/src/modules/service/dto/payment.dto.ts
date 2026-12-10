import { IsString, IsNumber, IsOptional, Min, MaxLength } from 'class-validator';

/**
 * Canonical service payment codes (IGDERP-388d) — stored values come from the
 * `payment_methods` master and are validated against surface 'service':
 *   cash | transfer | e-wallet | card | credit | deposit
 *
 * History: the legacy enum (cash/transfer/qris/e_wallet/credit_card/
 * debit_card/credit) keeps working — aliases normalize to canonical codes in
 * the resolver, unknown values fail fast quoting the offender.
 */
export enum PaymentMethod {
  CASH = 'cash',
  TRANSFER = 'transfer',
  QRIS = 'qris', // legacy alias of e-wallet
  E_WALLET = 'e_wallet', // legacy alias of e-wallet
  CREDIT_CARD = 'credit_card', // legacy alias of card
  DEBIT_CARD = 'debit_card', // legacy alias of card
  CREDIT = 'credit', // termin non-Tunai (no cash received)
}

export class ProcessPaymentDto {
  @IsString({ message: 'Metode pembayaran wajib diisi' })
  @MaxLength(32)
  paymentMethod!: string;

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

