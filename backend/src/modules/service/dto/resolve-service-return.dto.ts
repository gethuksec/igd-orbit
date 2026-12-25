import { IsArray, IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class ResolveServiceReturnDto {
  @IsBoolean()
  @IsOptional()
  restockParts?: boolean;

  @IsArray()
  @IsUUID('4', { each: true })
  @IsOptional()
  restockedPartIds?: string[];
}
