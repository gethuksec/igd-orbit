import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateCoaAccountDto {
  @IsUUID()
  parent_id!: string;

  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;
}
