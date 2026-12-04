import { IsBoolean } from 'class-validator';

/**
 * Tandai-penuh toggle DTO (IGDERP-342).
 * Flips the manual full flag on an avalon; reversible.
 */
export class MarkRackFullDto {
  @IsBoolean({ message: 'isMarkedFull must be a boolean' })
  isMarkedFull!: boolean;
}
