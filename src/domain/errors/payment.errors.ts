import { PaymentMethodEnum } from '../entities/sale.entity';
import { DomainError } from './domain.error';

/** Domain error catalog of the `Payment` entity. */
export const PaymentErrors = {
  /** A new payment used a method that is no longer accepted (e.g. CARD). */
  methodNotAccepted(
    received: PaymentMethodEnum,
    accepted: readonly PaymentMethodEnum[],
  ): DomainError {
    return new DomainError(
      'Solo se aceptan pagos en efectivo o transferencia',
      'PAYMENT_METHOD_NOT_ACCEPTED',
      { details: { field: 'method', received, accepted: [...accepted] } },
    );
  },
} as const;
