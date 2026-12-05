import {
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export abstract class UpdateCustomerRequestDto {
  @IsOptional()
  @IsString({
    message: 'El nombre debe ser una cadena',
  })
  @MinLength(3, {
    message: 'El nombre debe tener al menos 3 caracteres',
  })
  @MaxLength(50, {
    message: 'El nombre debe tener máximo 50 caracteres',
  })
  firstName?: string;

  @IsOptional()
  @IsString({
    message: 'El apellido debe ser una cadena',
  })
  @MinLength(3, {
    message: 'El apellido debe tener al menos 3 caracteres',
  })
  @MaxLength(50, {
    message: 'El apellido debe tener máximo 50 caracteres',
  })
  lastName?: string;

  @IsOptional()
  @IsString({
    message: 'El correo debe ser una cadena',
  })
  @MaxLength(150, {
    message: 'El correo debe tener máximo 150 caracteres',
  })
  email?: string;

  @IsOptional()
  @IsString({
    message: 'El teléfono debe ser una cadena',
  })
  @MaxLength(20, {
    message: 'El teléfono debe tener máximo 20 caracteres',
  })
  phone?: string;
}
