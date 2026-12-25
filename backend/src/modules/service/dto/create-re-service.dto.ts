import { Transform } from 'class-transformer';
import { IsString, IsOptional, IsEnum } from 'class-validator';

const trimString = ({ value }: { value: any }) =>
  typeof value === 'string' ? value.trim() : value;

export enum Priority {
  NORMAL = 'normal',
  URGENT = 'urgent',
}

export class CreateReServiceDto {
  @IsString()
  @IsOptional()
  serviceTypeId?: string;

  @IsEnum(Priority)
  @IsOptional()
  priority?: Priority;

  @Transform(trimString)
  @IsString()
  @IsOptional()
  notes?: string;
}
