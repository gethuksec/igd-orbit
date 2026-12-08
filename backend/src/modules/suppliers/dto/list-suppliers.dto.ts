import { IsOptional, IsString, IsInt, Min, IsIn, IsBoolean } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * List Suppliers DTO (IGDERP-381)
 * Same query shape as the old /suppliers endpoint (page/limit/search/
 * filter[status]/filter[isActive]/sort/order) minus customer-side filters
 * (filter[type], filter[tier], filter[branch], filter[blacklisted]).
 */
export class ListSuppliersDto {
  @Type(() => Number)
  @IsInt({ message: 'Page must be an integer' })
  @Min(1, { message: 'Page must be at least 1' })
  @IsOptional()
  page?: number = 1;

  @Type(() => Number)
  @IsInt({ message: 'Limit must be an integer' })
  @IsIn([10, 20, 50, 100], { message: 'Limit must be one of: 10, 20, 50, 100' })
  @IsOptional()
  limit?: number = 20;

  @IsString({ message: 'Search must be a string' })
  @IsOptional()
  search?: string; // Search by name, phone, email, supplier_code

  @IsString({ message: 'Filter status must be a string' })
  @IsIn(['active', 'inactive'], {
    message: 'Filter status must be one of: active, inactive',
  })
  @IsOptional()
  'filter[status]'?: string = 'active';

  @Type(() => Boolean)
  @IsBoolean({ message: 'Filter isActive must be a boolean' })
  @IsOptional()
  'filter[isActive]'?: boolean;

  @IsString({ message: 'Sort must be a string' })
  @IsIn(['name', 'createdAt'], {
    message: 'Sort must be one of: name, createdAt',
  })
  @IsOptional()
  sort?: string = 'createdAt';

  @IsString({ message: 'Order must be a string' })
  @IsIn(['asc', 'desc'], { message: 'Order must be either asc or desc' })
  @IsOptional()
  order?: 'asc' | 'desc' = 'asc';
}
