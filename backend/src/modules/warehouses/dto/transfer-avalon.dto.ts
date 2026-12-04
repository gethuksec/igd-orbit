import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';

/**
 * Transfer stock DTO (IGDERP-344).
 * Moves `quantity` pcs of `productId` from one avalon to another inside the
 * same warehouse. Either `destRackId` (same kategori+grade, enforced) or
 * `createNew: true` (fresh avalon) must be given.
 */
export class TransferAvalonDto {
  @IsString({ message: 'productId must be a string' })
  @IsNotEmpty({ message: 'productId is required' })
  productId!: string;

  @IsNumber({}, { message: 'quantity must be a number' })
  @Min(0.001, { message: 'quantity must be positive' })
  quantity!: number;

  @IsString({ message: 'destRackId must be a string' })
  @IsOptional()
  destRackId?: string;

  @IsBoolean({ message: 'createNew must be a boolean' })
  @IsOptional()
  createNew?: boolean;
}
