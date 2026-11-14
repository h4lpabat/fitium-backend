import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export abstract class UpdateMembershipPlanRequestDto {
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
  name: string;

  @IsOptional()
  @IsNumber({})
  durationDays: number;

  @IsOptional()
  @IsInt({
    message: 'El precio debe ser un número entero en pesos, sin centavos',
  })
  price: number;

  @IsOptional()
  description?: string;
}
