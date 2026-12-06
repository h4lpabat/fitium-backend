import { Injectable } from '@nestjs/common';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaCustomerRepository } from './prisma-customer.repository';
import { Result } from 'src/shared/result';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaMembershipPlanRepository } from './prisma-membership-plan.repository';
import { PrismaProductRepository } from './prisma-product.repository';
import { PrismaInventoryMovementRepository } from './prisma-inventory-movement.repository';
import { PrismaUserRepository } from './prisma-user.repository';
import { PrismaSaleRepository } from './prisma-sale.repository';
import { PrismaCashRegisterRepository } from './prisma-cash-register.repository';
import { PrismaPaymentRepository } from './prisma-payment.repository';
import { PrismaSaleItemRepository } from './prisma-sale-item.repository';
import { PrismaMembershipRepository } from './prisma-membership.repository';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { DomainError } from 'src/domain/errors/domain.error';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { mapPrismaError } from './prisma-error.mapper';

@Injectable()
export class PrismaUnitOfWork extends UnitOfWork {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prismaUserRepository: PrismaUserRepository,
    private readonly prismaCustomerRepository: PrismaCustomerRepository,
    private readonly prismaMembershipPlanRepository: PrismaMembershipPlanRepository,
    private readonly prismaProductRepository: PrismaProductRepository,
    private readonly prismaInventoryMovementRepository: PrismaInventoryMovementRepository,
    private readonly prismaSaleRepository: PrismaSaleRepository,
    private readonly prismaCashRegisterRepository: PrismaCashRegisterRepository,
    private readonly prismaPaymentRepository: PrismaPaymentRepository,
    private readonly prismaSaleItemRepository: PrismaSaleItemRepository,
    private readonly prismaMembershipRepository: PrismaMembershipRepository,
  ) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    try {
      const result = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const repos: UnitOfWorkRepositories = {
            userRepository: this.prismaUserRepository.withTransaction(tx),
            customerRepository:
              this.prismaCustomerRepository.withTransaction(tx),
            membershipPlanRepository:
              this.prismaMembershipPlanRepository.withTransaction(tx),
            productRepository: this.prismaProductRepository.withTransaction(tx),
            inventoryMovementRepository:
              this.prismaInventoryMovementRepository.withTransaction(tx),
            saleRepository: this.prismaSaleRepository.withTransaction(tx),
            cashRegisterRepository:
              this.prismaCashRegisterRepository.withTransaction(tx),
            paymentRepository: this.prismaPaymentRepository.withTransaction(tx),
            saleItemRepository:
              this.prismaSaleItemRepository.withTransaction(tx),
            membershipRepository:
              this.prismaMembershipRepository.withTransaction(tx),
          };

          return await work(repos);
        },
        {
          maxWait: 5000,
          timeout: 10000,
        },
      );

      return Result.ok(result);
    } catch (error) {
      return Result.fail(translateTransactionError(error));
    }
  }
}

/**
 * Clasifica lo que escapa de `$transaction`:
 * - `ApplicationError` lanzado a propósito por el trabajo (para forzar el
 *   rollback): se propaga intacto, con su kind/code original.
 * - `RepositoryError` / `DomainError` lanzados por el trabajo: se traducen con
 *   los mappers de aplicación, sin elegir el kind a mano.
 * - Errores de Prisma que lanza la propia transacción (P2028 timeout de la
 *   transacción interactiva, P2034 conflicto de escritura, conexión caída...):
 *   se clasifican con `mapPrismaError` (→ INFRASTRUCTURE, 503 reintentable).
 * - Cualquier otro error no reconocido (un bug) se devuelve tal cual para que
 *   el caso de uso aplique su propio código `*_FAILED` (500).
 */
export function translateTransactionError(error: unknown): Error {
  if (error instanceof ApplicationError) return error;
  if (error instanceof RepositoryError) return fromRepositoryError(error);
  if (error instanceof DomainError) return fromDomainError(error);

  // El runtime de Prisma 7 lanza P2028 como `TransactionManagerError`
  // (subclase de UserFacingError, no de PrismaClientKnownRequestError), así
  // que se reconoce también por su `code`.
  if (isTransactionApiError(error)) {
    return fromRepositoryError(
      RepositoryError.unavailable(
        'Conflicto o interrupción de transacción; reintente la operación',
        { cause: error, meta: { operation: 'transaction' } },
      ),
    );
  }

  const mapped = mapPrismaError(error, 'Error en la transacción', {
    operation: 'transaction',
  });
  const isInfrastructure =
    mapped.code === 'UNAVAILABLE' || mapped.code === 'TIMEOUT';
  // Fuera de Prisma solo se confía en la clasificación de red/conexión: un
  // ERR_INVALID_ARG_TYPE de nuestro propio código es un bug (500), no un 400.
  const isPrismaError =
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientValidationError;
  if (isInfrastructure || (isPrismaError && mapped.code !== 'UNKNOWN')) {
    return fromRepositoryError(mapped);
  }

  return error instanceof Error ? error : new Error('Error en la transacción');
}

const TRANSACTION_API_CODES = new Set(['P2028', 'P2034']);

function isTransactionApiError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && TRANSACTION_API_CODES.has(code);
}
