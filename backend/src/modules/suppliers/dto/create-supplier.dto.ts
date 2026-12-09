import {
  IsOptional,
  IsNotEmpty,
  IsString,
  IsEmail,
  IsBoolean,
  Matches,
} from 'class-validator';

/**
 * Create Supplier DTO (IGDERP-381)
 * Suppliers live in their own table — no customerType, no sell-side fields
 * (tier, credit, branch, blacklist). Supplier-only terminology throughout.
 */
export class CreateSupplierDto {
  @IsString({ message: 'Supplier code must be a string' })
  @IsOptional()
  supplierCode?: string; // Auto-generated (10-char) if not provided

  @IsBoolean({ message: 'isActive must be a boolean' })
  @IsOptional()
  isActive?: boolean;

  @IsString({ message: 'Name must be a string' })
  @IsNotEmpty({ message: 'Supplier name is required' })
  name!: string;

  /** IGDERP-387: termin pembayaran supplier (master payment_terms). */
  @IsString({ message: 'Payment term ID must be a string' })
  @IsOptional()
  paymentTermId?: string;

  @IsString({ message: 'Contact person must be a string' })
  @IsOptional()
  contactPerson?: string;

  @IsString({ message: 'Phone must be a string' })
  @IsNotEmpty({ message: 'Phone is required' })
  @Matches(/^(\+62|0)[0-9]{9,12}$/, {
    message: 'Phone must be in format: +62XXXXXXXXX or 0XXXXXXXXX (9-12 digits)',
  })
  phone!: string;

  @IsString({ message: 'Alternate phone must be a string' })
  @Matches(/^(\+62|0)[0-9]{9,12}$/, {
    message: 'Alternate phone must be in format: +62XXXXXXXXX or 0XXXXXXXXX (9-12 digits)',
  })
  @IsOptional()
  alternatePhone?: string;

  @IsEmail({}, { message: 'Email must be a valid email address' })
  @IsOptional()
  email?: string;

  @IsString({ message: 'Address must be a string' })
  @IsOptional()
  address?: string;

  @IsString({ message: 'Subdistrict must be a string' })
  @IsOptional()
  subdistrict?: string; // Kecamatan

  @IsString({ message: 'City must be a string' })
  @IsOptional()
  city?: string;

  @IsString({ message: 'Province must be a string' })
  @IsOptional()
  province?: string;

  @IsString({ message: 'Postal code must be a string' })
  @IsOptional()
  postalCode?: string;

  @IsString({ message: 'Country must be a string' })
  @IsOptional()
  country?: string;

  @IsString({ message: 'ID type must be a string' })
  @IsOptional()
  idType?: string; // Jenis Identitas (KTP, SIM, PASSPORT, KITAS, ...)

  @IsString({ message: 'ID number must be a string' })
  @IsOptional()
  idNumber?: string; // Nomor Identitas

  @IsString({ message: 'Tax ID must be a string' })
  @IsOptional()
  taxId?: string; // No NPWP/KTP

  @IsString({ message: 'Tax name must be a string' })
  @IsOptional()
  taxName?: string; // Nama (Pajak)

  @IsString({ message: 'Tax ID type must be a string' })
  @IsOptional()
  taxIdType?: string; // Jenis Identitas Pajak (NPWP/KTP)

  @IsString({ message: 'Tax address must be a string' })
  @IsOptional()
  taxAddress?: string; // Alamat (Pajak)

  @IsString({ message: 'IDTKU must be a string' })
  @IsOptional()
  idTKU?: string; // IDTKU

  @IsString({ message: 'Tax transaction detail must be a string' })
  @IsOptional()
  taxTransactionDetail?: string; // Detail Transaksi Pajak (01/02/03..dst)

  @IsString({ message: 'Notes must be a string' })
  @IsOptional()
  notes?: string;
}
