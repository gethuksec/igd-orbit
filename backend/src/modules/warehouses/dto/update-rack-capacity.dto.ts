import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Update Rack Default Capacity DTO (IGDERP-324 R4)
 * Global default (pcs) for every auto-created rack. Existing racks keep theirs.
 * IGDERP-339: optionally carries the correction approval threshold.
 */
export class UpdateRackCapacityDto {
  @IsInt({ message: 'Capacity must be an integer' })
  @Min(1, { message: 'Capacity must be at least 1' })
  @Max(500, { message: 'Capacity must be at most 500' })
  defaultCapacity!: number;

  @IsOptional()
  @IsInt({ message: 'Correction threshold must be an integer' })
  @Min(0, { message: 'Correction threshold must be at least 0' })
  @Max(1000, { message: 'Correction threshold must be at most 1000' })
  correctionThreshold?: number;
}
