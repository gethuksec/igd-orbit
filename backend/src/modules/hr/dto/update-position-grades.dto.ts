import { IsArray, IsUUID } from 'class-validator';

/** Replace the allowed grade-rung set of a title (IGDERP-380 pivot). */
export class UpdatePositionGradesDto {
  @IsArray()
  @IsUUID('4', { each: true })
  gradeIds!: string[];
}
