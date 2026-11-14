import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';

export enum InventoryMovementTypeEnum {
  IN = 'IN',
  SALE = 'SALE',
  ADJUSTMENT = 'ADJUSTMENT',
  CANCELLATION = 'CANCELLATION',
}

/**
 * Entidad de dominio `InventoryMovement` (movimiento de inventario).
 *
 * Invariantes:
 * - `productId` y `userId`: UUID canónicos obligatorios.
 * - `saleId`: UUID opcional; obligatorio para `SALE` y `CANCELLATION`.
 * - `type`: siempre uno de los valores de `InventoryMovementTypeEnum`.
 * - `quantity`: entero distinto de cero. El signo representa el efecto sobre
 *   el stock: positivo suma y negativo resta.
 *   - `IN` y `CANCELLATION`: cantidad positiva.
 *   - `SALE`: cantidad negativa.
 *   - `ADJUSTMENT`: positiva o negativa.
 *
 * Es un registro de auditoría: no se muta. Las correcciones se representan
 * con un nuevo movimiento, no modificando el anterior.
 */
export class InventoryMovement {
  /** UUID canónico, independiente de la versión. */
  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /**
   * Tope de negocio para una cantidad. Coincide con el máximo de stock que
   * maneja `Product`, evitando movimientos que no podrían aplicarse.
   */
  private static readonly MAX_QUANTITY = 1_000_000;

  private constructor(
    private readonly _id: string | null,
    private readonly _productId: string,
    private readonly _userId: string,
    private readonly _saleId: string | null,
    private readonly _type: InventoryMovementTypeEnum,
    private readonly _quantity: number,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones / normalización
  // ==========================================================================

  private static validateUuid(
    value: unknown,
    field: 'productId' | 'userId',
    label: string,
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(`${label} debe ser una cadena de texto`, {
          field,
          receivedType: typeof value,
        }),
      );
    }

    const normalized = value.trim().toLowerCase();

    if (!InventoryMovement.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(`${label} no es un UUID válido`, { field }),
      );
    }

    return Result.ok(normalized);
  }

  private static validateOptionalSaleId(
    value: unknown,
  ): Result<string | null, DomainError> {
    if (value === null || value === undefined) {
      return Result.ok(null);
    }

    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          'El identificador de la venta debe ser una cadena de texto',
          { field: 'saleId', receivedType: typeof value },
        ),
      );
    }

    const normalized = value.trim().toLowerCase();

    // Un campo opcional vacío se interpreta como "sin venta asociada".
    if (normalized.length === 0) {
      return Result.ok(null);
    }

    if (!InventoryMovement.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El identificador de la venta no es un UUID válido',
          { field: 'saleId' },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateType(
    value: unknown,
  ): Result<InventoryMovementTypeEnum, DomainError> {
    if (
      typeof value !== 'string' ||
      !Object.values(InventoryMovementTypeEnum).includes(
        value as InventoryMovementTypeEnum,
      )
    ) {
      return Result.fail(
        DomainError.validation(
          'El tipo de movimiento de inventario no es válido',
          { field: 'type', received: value },
        ),
      );
    }

    return Result.ok(value as InventoryMovementTypeEnum);
  }

  private static validateQuantity(
    value: unknown,
    type: InventoryMovementTypeEnum,
  ): Result<number, DomainError> {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return Result.fail(
        DomainError.invalidAmount('La cantidad debe ser un número válido', {
          field: 'quantity',
          receivedType: typeof value,
        }),
      );
    }

    if (!Number.isInteger(value)) {
      return Result.fail(
        DomainError.invalidAmount('La cantidad debe ser un número entero', {
          field: 'quantity',
          received: value,
        }),
      );
    }

    if (value === 0) {
      return Result.fail(
        DomainError.invalidAmount('La cantidad no puede ser cero', {
          field: 'quantity',
        }),
      );
    }

    if (Math.abs(value) > InventoryMovement.MAX_QUANTITY) {
      return Result.fail(
        DomainError.invalidAmount(
          `La cantidad no puede superar ${InventoryMovement.MAX_QUANTITY} en valor absoluto`,
          {
            field: 'quantity',
            max: InventoryMovement.MAX_QUANTITY,
            received: value,
          },
        ),
      );
    }

    if (
      (type === InventoryMovementTypeEnum.IN ||
        type === InventoryMovementTypeEnum.CANCELLATION) &&
      value < 0
    ) {
      return Result.fail(
        DomainError.invalidAmount(
          `La cantidad de un movimiento ${type} debe ser positiva`,
          { field: 'quantity', type, received: value },
        ),
      );
    }

    if (type === InventoryMovementTypeEnum.SALE && value > 0) {
      return Result.fail(
        DomainError.invalidAmount(
          'La cantidad de una venta debe ser negativa',
          { field: 'quantity', type, received: value },
        ),
      );
    }

    return Result.ok(value);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    productId: string;
    userId: string;
    saleId?: string | null;
    type: InventoryMovementTypeEnum;
    quantity: number;
  }): Result<InventoryMovement, DomainError> {
    const typeResult = InventoryMovement.validateType(props.type);
    if (typeResult.isFailure()) {
      return Result.fail(typeResult.getError());
    }

    const productIdResult = InventoryMovement.validateUuid(
      props.productId,
      'productId',
      'El identificador del producto',
    );
    if (productIdResult.isFailure()) {
      return Result.fail(productIdResult.getError());
    }

    const userIdResult = InventoryMovement.validateUuid(
      props.userId,
      'userId',
      'El identificador del usuario',
    );
    if (userIdResult.isFailure()) {
      return Result.fail(userIdResult.getError());
    }

    const saleIdResult = InventoryMovement.validateOptionalSaleId(props.saleId);
    if (saleIdResult.isFailure()) {
      return Result.fail(saleIdResult.getError());
    }

    const type = typeResult.getValue();
    const saleId = saleIdResult.getValue();

    if (
      (type === InventoryMovementTypeEnum.SALE ||
        type === InventoryMovementTypeEnum.CANCELLATION) &&
      saleId === null
    ) {
      return Result.fail(
        DomainError.validation(
          `Un movimiento de tipo ${type} requiere una venta asociada`,
          { field: 'saleId', type },
        ),
      );
    }

    const quantityResult = InventoryMovement.validateQuantity(
      props.quantity,
      type,
    );
    if (quantityResult.isFailure()) {
      return Result.fail(quantityResult.getError());
    }

    return Result.ok(
      new InventoryMovement(
        null,
        productIdResult.getValue(),
        userIdResult.getValue(),
        saleId,
        type,
        quantityResult.getValue(),
        null,
        null,
      ),
    );
  }

  /** Frontera de confianza: reconstruye sin revalidar. */
  static fromPersistence(props: {
    id: string;
    productId: string;
    userId: string;
    saleId: string | null;
    type: InventoryMovementTypeEnum;
    quantity: number;
    createdAt: Date;
    updatedAt: Date;
  }): InventoryMovement {
    return new InventoryMovement(
      props.id,
      props.productId,
      props.userId,
      props.saleId,
      props.type,
      props.quantity,
      props.createdAt,
      props.updatedAt,
    );
  }

  // ==========================================================================
  // Consultas
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  /** El movimiento aumenta el stock. */
  isInbound(): boolean {
    return this._quantity > 0;
  }

  /** El movimiento disminuye el stock. */
  isOutbound(): boolean {
    return this._quantity < 0;
  }

  /** Igualdad por identidad de entidad persistida. */
  equals(other: InventoryMovement | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Getters (solo lectura)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get productId(): string {
    return this._productId;
  }

  get userId(): string {
    return this._userId;
  }

  get saleId(): string | null {
    return this._saleId;
  }

  get type(): InventoryMovementTypeEnum {
    return this._type;
  }

  get quantity(): number {
    return this._quantity;
  }

  get createdAt(): Date | null {
    return this._createdAt;
  }

  get updatedAt(): Date | null {
    return this._updatedAt;
  }
}
