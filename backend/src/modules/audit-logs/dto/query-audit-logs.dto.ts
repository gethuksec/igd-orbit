import {
  IsOptional,
  IsString,
  IsInt,
  Min,
  Max,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Query Audit Logs DTO
 * Validates query parameters for audit log listing
 */
export class QueryAuditLogsDto {
  @IsOptional()
  @IsString({ message: 'Search must be a string' })
  search?: string;

  @IsOptional()
  @IsString({ message: 'Actor ID must be a string' })
  actorId?: string;

  @IsOptional()
  @IsString({ message: 'Module must be a string' })
  module?: string;

  @IsOptional()
  @IsString({ message: 'Action must be a string' })
  action?: string;

  @IsOptional()
  @IsString({ message: 'Method must be a string' })
  method?: string;

  @IsOptional()
  @IsIn(['success', 'failed', 'denied'], {
    message: 'Status must be one of: success, failed, denied',
  })
  status?: 'success' | 'failed' | 'denied';

  @IsOptional()
  @IsString({ message: 'Date from must be a string' })
  dateFrom?: string;

  @IsOptional()
  @IsString({ message: 'Date to must be a string' })
  dateTo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Page must be an integer' })
  @Min(1, { message: 'Page must be at least 1' })
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit must be an integer' })
  @Min(1, { message: 'Limit must be at least 1' })
  @Max(100, { message: 'Limit cannot exceed 100' })
  limit?: number = 20;
}

export class ExportAuditLogsDto extends QueryAuditLogsDto {
  @IsOptional()
  @IsIn(['xlsx', 'csv'], {
    message: 'Format must be one of: xlsx, csv',
  })
  format?: 'xlsx' | 'csv' = 'xlsx';
}
