import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';
import { MAX_COP_AMOUNT, isIntegerAmount } from '../value-objects/money.vo';

/** Datos de una línea de venta antes de persistirse. */
export interface SaleItemCreateProps {
  saleId: string;
  productId: string | null;
  planId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

/** Datos de una línea de venta tal como vienen de la base de datos. */
export interface SaleItemPersistenceProps extends SaleItemCreateProps {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

type UuidField = 'id' | 'saleId' | 'productId' | 'planId';

/**
 * Entidad de dominio `SaleItem` (línea de detalle de una venta). En
 * persistencia se llama `SaleDetail` (tabla `sale_details`).
 *
 * Las líneas se crean SOLO al registrar la venta (create anidado junto con la
 * cabecera, el descuento de stock y los pagos). Esta entidad es de solo
 * lectura: no expone mutaciones y no existe un caso de uso que la cree o la
 * edite por separado.
 *
 * Invariantes:
 * - `id` (persistida), `saleId`, `productId` / `planId`: UUID canónicos.
 * - Exactamente uno de `productId` o `planId` es no nulo (línea de producto
 *   O de plan). Ojo: las FK de `sale_details` son `ON DELETE SET NULL` y no
 *   hay CHECK en BD; si se borrara físicamente un producto/plan vendido, su
 *   línea quedaría sin referencias y `fromPersistence` la rechazaría.
 * - `description`: snapshot del nombre; sin caracteres de control ni
 *   invisibles, sin espacios en los extremos y entre 1 y 150 caracteres
 *   (puntos de código, como cuenta PostgreSQL en VARCHAR(150)). No se aplica
 *   la allowlist del nombre de producto: es un snapshot que puede venir de un
 *   plan y no debe volverse ilegible si las reglas de nombres cambian.
 * - `quantity`: entero entre 1 y `MAX_QUANTITY` (mismo tope que el stock de
 *   un producto: una línea nunca puede descontar más de lo que cabe en stock).
 * - `unitPrice`: entero en COP entre 0 y `MAX_COP_AMOUNT`. Se admite 0 a
 *   propósito: `register-sale` copia `product.price` sin mínimo por línea
 *   (solo exige total > 0), `Product.fromPersistence` no revalida el precio
 *   y la BD no tiene CHECK sobre `products.price`. Exigir >= 1 aquí haría que
 *   una línea ya guardada (p. ej. un obsequio a 0 dentro de una venta con
 *   total > 0) rompiera la consulta de toda la venta con un 500.
 * - `subtotal`: exactamente `quantity * unitPrice`, entre 0 y
 *   `MAX_COP_AMOUNT`.
 */
export class SaleItem {
  private static readonly MIN_QUANTITY = 1;

  /** Igual a `Product.MAX_STOCK`. */
  private static readonly MAX_QUANTITY = 1_000_000;

  private static readonly MIN_UNIT_PRICE = 0;

  private static readonly MAX_AMOUNT = MAX_COP_AMOUNT;

  /** Longitud de `sale_details.description` (VARCHAR(150)). */
  private static readonly MAX_DESCRIPTION_LENGTH = 150;

  /** Caracteres de control: evitan inyección de líneas en logs y datos corruptos. */
  private static readonly CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

  /** Zero-width y controles bidireccionales: se usan para suplantar texto. */
  private static readonly INVISIBLE_CHARS = /[​-‏‪-‮⁦-⁩﻿]/;

  /** UUID canónico, independiente de la versión. */
  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  private constructor(
    private readonly _id: string | null,
    private readonly _saleId: string,
    private readonly _productId: string | null,
    private readonly _planId: string | null,
    private readonly _description: string,
    private readonly _quantity: number,
    private readonly _unitPrice: number,
    private readonly _subtotal: number,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones / normalización
  // ==========================================================================

  private static validateUuid(
    value: unknown,
    field: UuidField,
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          `El identificador (${field}) debe ser una cadena de texto`,
          { field, receivedType: typeof value },
        ),
      );
    }

    const normalized = value.trim().toLowerCase();

    if (!SaleItem.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          `El identificador (${field}) no es un UUID válido`,
          { field },
        ),
      );
    }

    return Result.ok(normalized);
  }

  /** `null`/`undefined` → `null`; cualquier otro valor debe ser un UUID. */
  private static validateOptionalUuid(
    value: unknown,
    field: 'productId' | 'planId',
  ): Result<string | null, DomainError> {
    if (value === null || value === undefined) {
      return Result.ok<string | null, DomainError>(null);
    }

    return SaleItem.validateUuid(value, field);
  }

  /** Exactamente una de las dos referencias debe estar presente. */
  private static validateLineTarget(
    productId: string | null,
    planId: string | null,
  ): Result<void, DomainError> {
    if (productId === null && planId === null) {
      return Result.fail(
        DomainError.validation(
          'La línea de venta debe referenciar un producto o un plan',
          { field: 'productId' },
        ),
      );
    }

    if (productId !== null && planId !== null) {
      return Result.fail(
        DomainError.validation(
          'La línea de venta no puede referenciar un producto y un plan a la vez',
          { field: 'productId' },
        ),
      );
    }

    return Result.ok<void, DomainError>(undefined);
  }

  /**
   * Valida y normaliza la descripción. El chequeo de tipo va primero: llamar
   * `.trim()` sobre algo que no es string lanzaría `TypeError`.
   */
  private static normalizeDescription(
    value: unknown,
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          'La descripción de la línea debe ser una cadena de texto',
          { field: 'description', receivedType: typeof value },
        ),
      );
    }

    if (SaleItem.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'La descripción de la línea contiene caracteres de control no permitidos',
          { field: 'description' },
        ),
      );
    }

    if (SaleItem.INVISIBLE_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'La descripción de la línea contiene caracteres invisibles no permitidos',
          { field: 'description' },
        ),
      );
    }

    // `register-sale` recorta el nombre a 150 puntos de código; el corte puede
    // dejar un espacio final, por eso se recorta aquí también.
    const normalized = value.trim();

    if (normalized.length === 0) {
      return Result.fail(
        DomainError.validation('La descripción de la línea es obligatoria', {
          field: 'description',
        }),
      );
    }

    // Puntos de código, no unidades UTF-16: un emoji cuenta como 1.
    const length = [...normalized].length;

    if (length > SaleItem.MAX_DESCRIPTION_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `La descripción de la línea no puede superar ${SaleItem.MAX_DESCRIPTION_LENGTH} caracteres`,
          {
            field: 'description',
            max: SaleItem.MAX_DESCRIPTION_LENGTH,
            received: length,
          },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateQuantity(value: unknown): Result<number, DomainError> {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      !Number.isInteger(value)
    ) {
      return Result.fail(
        DomainError.validation(
          'La cantidad de la línea debe ser un número entero',
          { field: 'quantity', received: value },
        ),
      );
    }

    if (value < SaleItem.MIN_QUANTITY || value > SaleItem.MAX_QUANTITY) {
      return Result.fail(
        DomainError.validation(
          `La cantidad de la línea debe estar entre ${SaleItem.MIN_QUANTITY} y ${SaleItem.MAX_QUANTITY}`,
          {
            field: 'quantity',
            min: SaleItem.MIN_QUANTITY,
            max: SaleItem.MAX_QUANTITY,
            received: value,
          },
        ),
      );
    }

    return Result.ok(value);
  }

  /**
   * Valida un monto entero en COP. No se redondea en silencio: un redondeo
   * implícito en dinero es una pérdida/ganancia invisible.
   */
  private static validateAmount(
    value: unknown,
    field: 'unitPrice' | 'subtotal',
    min: number,
  ): Result<number, DomainError> {
    const label = field === 'unitPrice' ? 'El precio unitario' : 'El subtotal';

    if (!isIntegerAmount(value)) {
      return Result.fail(
        DomainError.invalidAmount(
          `${label} debe ser un número entero en pesos, sin centavos`,
          { field, received: value },
        ),
      );
    }

    if (value < min || value > SaleItem.MAX_AMOUNT) {
      return Result.fail(
        DomainError.invalidAmount(
          `${label} debe estar entre ${min} y ${SaleItem.MAX_AMOUNT}`,
          { field, min, max: SaleItem.MAX_AMOUNT, received: value },
        ),
      );
    }

    return Result.ok(value);
  }

  private static validateDate(
    value: unknown,
    field: 'createdAt' | 'updatedAt',
  ): Result<Date, DomainError> {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      return Result.fail(
        DomainError.validation(`La fecha (${field}) no es válida`, { field }),
      );
    }

    return Result.ok(new Date(value));
  }

  /** Valida todos los campos comunes a `create` y `fromPersistence`. */
  private static validateProps(props: SaleItemCreateProps): Result<
    {
      saleId: string;
      productId: string | null;
      planId: string | null;
      description: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    },
    DomainError
  > {
    // El tipo estático no protege datos que llegan de la BD o de un cast.
    const raw = (props ?? {}) as Partial<
      Record<keyof SaleItemCreateProps, unknown>
    >;

    const saleIdResult = SaleItem.validateUuid(raw.saleId, 'saleId');
    if (saleIdResult.isFailure()) {
      return Result.fail(saleIdResult.getError());
    }

    const productIdResult = SaleItem.validateOptionalUuid(
      raw.productId,
      'productId',
    );
    if (productIdResult.isFailure()) {
      return Result.fail(productIdResult.getError());
    }

    const planIdResult = SaleItem.validateOptionalUuid(raw.planId, 'planId');
    if (planIdResult.isFailure()) {
      return Result.fail(planIdResult.getError());
    }

    const targetResult = SaleItem.validateLineTarget(
      productIdResult.getValue(),
      planIdResult.getValue(),
    );
    if (targetResult.isFailure()) {
      return Result.fail(targetResult.getError());
    }

    const descriptionResult = SaleItem.normalizeDescription(raw.description);
    if (descriptionResult.isFailure()) {
      return Result.fail(descriptionResult.getError());
    }

    const quantityResult = SaleItem.validateQuantity(raw.quantity);
    if (quantityResult.isFailure()) {
      return Result.fail(quantityResult.getError());
    }

    const unitPriceResult = SaleItem.validateAmount(
      raw.unitPrice,
      'unitPrice',
      SaleItem.MIN_UNIT_PRICE,
    );
    if (unitPriceResult.isFailure()) {
      return Result.fail(unitPriceResult.getError());
    }

    // Con quantity >= 1 y unitPrice >= 0, el subtotal coherente es >= 0.
    const subtotalResult = SaleItem.validateAmount(
      raw.subtotal,
      'subtotal',
      SaleItem.MIN_UNIT_PRICE,
    );
    if (subtotalResult.isFailure()) {
      return Result.fail(subtotalResult.getError());
    }

    const quantity = quantityResult.getValue();
    const unitPrice = unitPriceResult.getValue();
    const subtotal = subtotalResult.getValue();
    // quantity <= 1e6 y unitPrice <= ~1e8: el producto (<= ~1e14) es un
    // entero exacto en double, así que la comparación es fiable.
    const expected = quantity * unitPrice;

    if (subtotal !== expected) {
      return Result.fail(
        DomainError.invalidAmount(
          'El subtotal de la línea no coincide con cantidad × precio unitario',
          { field: 'subtotal', expected, received: subtotal },
        ),
      );
    }

    return Result.ok({
      saleId: saleIdResult.getValue(),
      productId: productIdResult.getValue(),
      planId: planIdResult.getValue(),
      description: descriptionResult.getValue(),
      quantity,
      unitPrice,
      subtotal,
    });
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: SaleItemCreateProps): Result<SaleItem, DomainError> {
    const validated = SaleItem.validateProps(props);
    if (validated.isFailure()) {
      return Result.fail(validated.getError());
    }

    const v = validated.getValue();

    return Result.ok(
      new SaleItem(
        null,
        v.saleId,
        v.productId,
        v.planId,
        v.description,
        v.quantity,
        v.unitPrice,
        v.subtotal,
        null,
        null,
      ),
    );
  }

  /**
   * Reconstruye desde la BD revalidando las invariantes: a diferencia de otras
   * entidades, una línea con montos incoherentes (p. ej. subtotal ≠ cantidad ×
   * precio) se rechaza en vez de mostrarse como si fuera correcta.
   */
  static fromPersistence(
    props: SaleItemPersistenceProps,
  ): Result<SaleItem, DomainError> {
    const raw = (props ?? {}) as Partial<
      Record<keyof SaleItemPersistenceProps, unknown>
    >;

    const idResult = SaleItem.validateUuid(raw.id, 'id');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    const validated = SaleItem.validateProps(props);
    if (validated.isFailure()) {
      return Result.fail(validated.getError());
    }

    const createdAtResult = SaleItem.validateDate(raw.createdAt, 'createdAt');
    if (createdAtResult.isFailure()) {
      return Result.fail(createdAtResult.getError());
    }

    const updatedAtResult = SaleItem.validateDate(raw.updatedAt, 'updatedAt');
    if (updatedAtResult.isFailure()) {
      return Result.fail(updatedAtResult.getError());
    }

    const v = validated.getValue();

    return Result.ok(
      new SaleItem(
        idResult.getValue(),
        v.saleId,
        v.productId,
        v.planId,
        v.description,
        v.quantity,
        v.unitPrice,
        v.subtotal,
        createdAtResult.getValue(),
        updatedAtResult.getValue(),
      ),
    );
  }

  // ==========================================================================
  // Consultas
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  isProductLine(): boolean {
    return this._productId !== null;
  }

  isPlanLine(): boolean {
    return this._planId !== null;
  }

  equals(other: SaleItem | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Getters (solo lectura; las fechas se devuelven como copia)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get saleId(): string {
    return this._saleId;
  }

  get productId(): string | null {
    return this._productId;
  }

  get planId(): string | null {
    return this._planId;
  }

  get description(): string {
    return this._description;
  }

  get quantity(): number {
    return this._quantity;
  }

  get unitPrice(): number {
    return this._unitPrice;
  }

  get subtotal(): number {
    return this._subtotal;
  }

  get createdAt(): Date | null {
    return this._createdAt ? new Date(this._createdAt) : null;
  }

  get updatedAt(): Date | null {
    return this._updatedAt ? new Date(this._updatedAt) : null;
  }
}
