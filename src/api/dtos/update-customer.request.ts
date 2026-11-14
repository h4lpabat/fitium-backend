import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DocumentTypeEnum } from 'src/domain/enums/document-type.enum';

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
}
