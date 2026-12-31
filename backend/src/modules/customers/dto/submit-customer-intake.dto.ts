import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const CUSTOMER_GENDERS = ['L', 'P'] as const;

export const CUSTOMER_RELIGIONS = [
  'Islam',
  'Kristen',
  'Katolik',
  'Hindu',
  'Buddha',
  'Konghucu',
  'Lainnya',
] as const;

export const DEVICE_BRANDS = [
  'Apple (iPhone)',
  'Samsung',
  'Xiaomi',
  'Redmi',
  'POCO',
  'OPPO',
  'vivo',
  'realme',
  'Infinix',
  'TECNO',
  'Huawei',
  'HONOR',
  'ASUS',
  'Lenovo',
  'Nokia',
  'Sony',
  'Motorola',
  'Advan',
  'Lainnya',
] as const;

export const INFO_SOURCES = [
  'Facebook',
  'Google Maps',
  'Google Search',
  'Instagram',
  'Lewat Depan Toko',
  'Pernah Kesini Sebelumnya',
  'Rekomendasi teman atau keluarga',
  'Threads',
  'TikTok',
  'WhatsApp',
  'Youtube',
  'Lainnya',
] as const;

export const INDONESIA_PHONE_PATTERN = /^(\+62|62|0)[0-9]{8,13}$/;

const trimString = ({ value }: { value: any }) =>
  typeof value === 'string' ? value.trim() : value;

const trimToUndefined = ({ value }: { value: any }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

/**
 * Public per-outlet customer intake payload.
 * Empty optional strings are normalized to undefined so validation is skipped.
 */
export class SubmitCustomerIntakeDto {
  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  queueNumber?: string;

  @IsBoolean({ message: 'hasVisitedBefore wajib diisi.' })
  hasVisitedBefore!: boolean;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Nama wajib diisi.' })
  name!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Nama panggilan wajib diisi.' })
  nickname!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Nomor HP wajib diisi.' })
  phone!: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  alternatePhone?: string;

  @IsIn([...CUSTOMER_GENDERS], { message: 'Gender harus L atau P.' })
  gender!: 'L' | 'P';

  @Transform(trimToUndefined)
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsIn([...CUSTOMER_RELIGIONS])
  religion?: string;

  @Transform(trimString)
  @IsString()
  @IsIn([...DEVICE_BRANDS], { message: 'Merek perangkat tidak valid.' })
  deviceBrand!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Model perangkat wajib diisi.' })
  deviceModel!: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  deviceComplaint?: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Provinsi wajib diisi.' })
  province!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Kota/kabupaten wajib diisi.' })
  city!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Kecamatan wajib diisi.' })
  subdistrict!: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  address?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  postalCode?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsEmail({}, { message: 'Email tidak valid.' })
  email?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  occupation?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  instagram?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  tiktok?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  facebook?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  youtube?: string;

  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  threads?: string;

  @Transform(trimString)
  @IsString()
  @IsIn([...INFO_SOURCES], { message: 'Sumber informasi tidak valid.' })
  infoSource!: string;
}
