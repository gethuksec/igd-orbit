import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsString,
  ValidateNested,
} from 'class-validator';
import { MANDATORY_FIELDS_BY_MENU } from '../mandatory-fields.catalog';

export class MandatoryRuleItemDto {
  @IsString()
  fieldKey!: string;

  @IsBoolean()
  isRequired!: boolean;
}

export class UpdateMandatoryRulesDto {
  @IsString()
  roleId!: string;

  @IsIn(Object.keys(MANDATORY_FIELDS_BY_MENU))
  menuKey!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MandatoryRuleItemDto)
  items!: MandatoryRuleItemDto[];
}

export class ToggleMandatoryRuleDto {
  @IsString()
  roleId!: string;

  @IsIn(Object.keys(MANDATORY_FIELDS_BY_MENU))
  menuKey!: string;

  @IsString()
  fieldKey!: string;

  @IsBoolean()
  isRequired!: boolean;
}
