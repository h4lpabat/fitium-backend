import { PaymentMethodEnum } from '../entities/sale.entity';
import { DomainError } from './domain.error';

/** User-facing message when a new payment uses a non-accepted method. */
export const PAYMENT_METHOD_NOT_ACCEPTED_MESSAGE =
  'Solo se aceptan pagos en efectivo o transferencia';

/** Domain error catalog of the `Payment` entity. */
export const PaymentErrors = {
  /** A new payment used a method that is no longer accepted (e.g. CARD). */
  methodNotAccepted(
    received: PaymentMethodEnum,
    accepted: readonly PaymentMethodEnum[],
  ): DomainError {
    return new DomainError(
      PAYMENT_METHOD_NOT_ACCEPTED_MESSAGE,
      'PAYMENT_METHOD_NOT_ACCEPTED',
      { details: { field: 'method', received, accepted: [...accepted] } },
    );
  },
} as const;
