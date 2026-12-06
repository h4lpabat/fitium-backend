import { IsBoolean, IsOptional } from 'class-validator';

export class ChangeCustomerStatusRequestDto {
  @IsOptional()
  @IsBoolean({
    message: 'El estado debe ser verdadero o falso',
  })
  status?: boolean;
}
