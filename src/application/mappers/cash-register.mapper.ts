import { CashRegister } from 'src/domain/entities/cash-register.entity';
import { CreateCashRegisterOutput } from '../use-cases/cash-register/dtos/create-cash-register.output';
import { DetailsCashRegisterOutput } from '../use-cases/cash-register/dtos/details-cash-register.output';

export class CashRegisterMapper {
  static toResponseDTO(cashRegister: CashRegister): CreateCashRegisterOutput {
    if (!cashRegister.isPersisted()) {
      throw new Error('La caja no está persistida');
    }

    return {
      id: cashRegister.id as string,
      initialAmount: cashRegister.initialAmount,
      openedAt: cashRegister.openedAt,
      status: cashRegister.status,
      closedAt: cashRegister.closedAt,
      expectedAmount: cashRegister.expectedAmount,
      countedAmount: cashRegister.countedAmount,
    };
  }

  static toDetailsResponseDTO(
    cashRegister: CashRegister,
  ): DetailsCashRegisterOutput {
    if (!cashRegister.isPersisted()) {
      throw new Error('La caja no está persistida');
    }

    return {
      id: cashRegister.id as string,
      initialAmount: cashRegister.initialAmount,
      expectedAmount: cashRegister.expectedAmount,
      openedAt: cashRegister.openedAt,
      status: cashRegister.status,
      closedAt: cashRegister.closedAt,
      countedAmount: cashRegister.countedAmount,
    };
  }
}
