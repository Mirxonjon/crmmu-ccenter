import {
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  full_name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  operator_number: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username: string;

  // Rol faqat ma'lum qiymatlardan bo'lishi mumkin — ilgari bu yerda
  // ixtiyoriy satr qabul qilinardi va `"role": "admin"` bemalol o'tardi.
  @IsString()
  @IsNotEmpty()
  @IsIn(['operator', 'admin'])
  role: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(10)
  @MaxLength(72)
  password: string;
}
