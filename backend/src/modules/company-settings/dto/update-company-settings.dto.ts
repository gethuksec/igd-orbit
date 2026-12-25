import { IsBoolean, IsOptional } from 'class-validator';

export class UpdateCompanySettingsDto {
  @IsOptional()
  @IsBoolean()
  posTransferOutletEnabled?: boolean;
}
