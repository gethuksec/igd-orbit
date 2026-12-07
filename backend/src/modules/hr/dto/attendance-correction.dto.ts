import { IsDateString, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** IGDERP-373: employee files a clock time correction (presensi). */
export class CreateAttendanceCorrectionDto {
  @IsDateString()
  date!: string;

  @IsUUID()
  @IsOptional()
  attendanceId?: string;

  @IsOptional()
  @IsDateString()
  correctClockIn?: string;

  @IsOptional()
  @IsDateString()
  correctClockOut?: string;

  @IsString()
  @MaxLength(2000)
  reason!: string;

  @IsOptional()
  @IsString()
  photoUrl?: string;
}

export class RejectAttendanceCorrectionDto {
  @IsString()
  @MaxLength(2000)
  reason!: string;
}
