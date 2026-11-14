import { IsString } from 'class-validator';

export abstract class CreateMembershipRequestDto {
  @IsString({
    message: 'El nombre debe ser una cadena',
  })
  memberId: string;

  @IsString({
    message: 'El plan debe ser una cadena',
  })
  planId: string;

  @IsString({
    message: 'La fecha debe ser una fecha valida',
  })
  startDate: Date;
}
