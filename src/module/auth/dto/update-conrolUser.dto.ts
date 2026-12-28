import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * PATCH — barcha maydonlar ixtiyoriy. Ilgari hammasi majburiy edi va
 * yuborilmagan maydon serviceda `undefined.trim()` bo'lib qulardi.
 */
export class UpdateControlUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  full_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  operator_number?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  username?: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(72)
  password?: string;

  @IsOptional()
  @IsString()
  @IsIn(['operator', 'admin'])
  role?: string;
}
