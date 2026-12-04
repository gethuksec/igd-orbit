import { IsInt, Max, Min } from 'class-validator';

/**
 * Avalon capacity DTO (IGDERP-344).
 * Per-avalon capacity is capped at 30 pcs (boleh kurang, tidak boleh lebih)
 * and can never drop below the current fill.
 */
export class AvalonCapacityDto {
  @IsInt({ message: 'Capacity must be an integer' })
  @Min(1, { message: 'Capacity must be at least 1' })
  @Max(30, { message: 'Capacity must be at most 30' })
  capacity!: number;
}
