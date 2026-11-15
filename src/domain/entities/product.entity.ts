import { Result } from 'src/shared/result';
import { MAX_COP_AMOUNT, isIntegerAmount } from '../value-objects/money.vo';
import { DomainError } from '../errors/domain.error';

/**
 * Entidad de dominio `Product`.
 *
 * Invariantes que se garantizan en la construcción y en cada mutación:
 * - `categoryId`: UUID canónico no vacío (se normaliza a minúsculas).
 * - `name`: 2–120 caracteres (alineado con `VarChar(120)`), normalizado a NFC,
 *   sin caracteres de control ni invisibles, sin espacios repetidos y con un
 *   allowlist de caracteres seguros. Debe contener al menos una letra o dígito.
 * - `price`: entero positivo en pesos colombianos (COP), sin centavos, dentro
 *   del rango monetario permitido.
 * - `stock`: entero entre 0 y `MAX_STOCK` (nunca negativo ni fraccionario).
 * - `isActive`: siempre booleano; todo producto nace activo.
 *
 * La entidad es inmutable: cada mutación devuelve una nueva instancia, no
 * modifica la actual. No conoce Prisma, HTTP ni DTOs.
 */
export class Product {
  /** Longitud mínima del nombre (en code points, no en unidades UTF-16). */
  private static readonly MIN_NAME_LENGTH = 2;

  /** Longitud máxima del nombre. Coincide con `name VarChar(120)` del schema. */
  private static readonly MAX_NAME_LENGTH = 120;

  /** Precio mínimo permitido. Un producto gratuito debe modelarse como promoción. */
  private static readonly MIN_PRICE = 1;

  /** Máximo monetario permitido en COP. */
  private static readonly MAX_PRICE = MAX_COP_AMOUNT;

  /**
   * Tope de negocio para el stock. Prisma usa `Int` (máx. 2.147.483.647),
   * pero un inventario de tienda nunca debería acercarse a ese límite.
   */
  private static readonly MAX_STOCK = 1_000_000;

  /** Caracteres de control: evitan inyección de líneas en logs y datos corruptos. */
  private static readonly CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

  /** Zero-width y controles bidireccionales: se usan para suplantar texto. */
  private static readonly INVISIBLE_CHARS =
    /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

  /**
   * Allowlist para el nombre: letras Unicode, dígitos, espacio y símbolos
   * habituales en productos ("Whey 2 lb", "Creatina 300 g", "Guantes (M)",
   * "Leche 2%", "PRO®"). Se excluyen < > " ` \ { } [ ] | ; : = @ $ * ! ?
   * para no almacenar payloads que luego puedan interpretarse en otra capa
   * (HTML, SQL, logs).
   */
  private static readonly NAME_ALLOWED_PATTERN =
    /^[\p{L}\p{N} .,'()\/#%+&°®™_\-]+$/u;

  /** Impide nombres compuestos solo por símbolos ("---", "..."). */
  private static readonly HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

  /** UUID canónico, independiente de la versión. */
  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  private constructor(
    private readonly _id: string | null,
    private readonly _categoryId: string,
    private readonly _name: string,
    private readonly _price: number,
    private readonly _stock: number,
    private readonly _isActive: boolean,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones / normalización
  // ==========================================================================

  /**
   * Valida y normaliza el nombre.
   *
   * El chequeo de tipo va PRIMERO a propósito: llamar `.trim()` sobre un valor
   * que no es string lanza `TypeError` en runtime (bug presente en Customer).
   */
  private static normalizeName(name: unknown): Result<string, DomainError> {
    if (typeof name !== 'string') {
      return Result.fail(
        DomainError.validation(
          'El nombre del producto debe ser una cadena de texto',
          { field: 'name', receivedType: typeof name },
        ),
      );
    }

    if (Product.CONTROL_CHARS.test(name)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del producto contiene caracteres de control no permitidos',
          { field: 'name' },
        ),
      );
    }

    if (Product.INVISIBLE_CHARS.test(name)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del producto contiene caracteres invisibles no permitidos',
          { field: 'name' },
        ),
      );
    }

    // NFC evita duplicados por caracteres visualmente idénticos
    // (é precompuesta vs. e + acento combinado).
    // \s+ colapsa tabs, saltos y espacios repetidos en un único espacio.
    const normalized = name.normalize('NFC').replace(/\s+/g, ' ').trim();

    if (normalized.length === 0) {
      return Result.fail(
        DomainError.validation('El nombre del producto es obligatorio', {
          field: 'name',
        }),
      );
    }

    // Contar code points, no unidades UTF-16: un emoji no cuenta como 2.
    const length = [...normalized].length;

    if (length < Product.MIN_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El nombre del producto debe tener al menos ${Product.MIN_NAME_LENGTH} caracteres`,
          { field: 'name', min: Product.MIN_NAME_LENGTH, received: length },
        ),
      );
    }

    if (length > Product.MAX_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El nombre del producto no puede superar los ${Product.MAX_NAME_LENGTH} caracteres`,
          { field: 'name', max: Product.MAX_NAME_LENGTH, received: length },
        ),
      );
    }

    if (!Product.HAS_LETTER_OR_DIGIT.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del producto debe contener al menos una letra o un número',
          { field: 'name' },
        ),
      );
    }

    if (!Product.NAME_ALLOWED_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del producto contiene caracteres no permitidos',
          { field: 'name' },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateCategoryId(
    categoryId: unknown,
  ): Result<string, DomainError> {
    if (typeof categoryId !== 'string') {
      return Result.fail(
        DomainError.validation(
          'El identificador de la categoría debe ser una cadena de texto',
          { field: 'categoryId', receivedType: typeof categoryId },
        ),
      );
    }

    const normalized = categoryId.trim().toLowerCase();

    if (!Product.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El identificador de la categoría no es un UUID válido',
          { field: 'categoryId' },
        ),
      );
    }

    return Result.ok(normalized);
  }

  /**
   * Valida el precio como entero en pesos colombianos (COP).
   *
   * No se permiten centavos ni se redondea en silencio: un redondeo implícito
   * en dinero es una pérdida/ganancia invisible.
   */
  private static validatePrice(price: unknown): Result<number, DomainError> {
    if (typeof price !== 'number' || !Number.isFinite(price)) {
      return Result.fail(
        DomainError.invalidAmount('El precio debe ser un número válido', {
          field: 'price',
          receivedType: typeof price,
        }),
      );
    }

    if (price < Product.MIN_PRICE || price > Product.MAX_PRICE) {
      return Result.fail(
        DomainError.invalidAmount(
          `El precio debe estar entre ${Product.MIN_PRICE} y ${Product.MAX_PRICE}`,
          {
            field: 'price',
            min: Product.MIN_PRICE,
            max: Product.MAX_PRICE,
          },
        ),
      );
    }

    if (!isIntegerAmount(price)) {
      return Result.fail(
        DomainError.invalidAmount(
          'El precio debe ser un número entero en pesos, sin centavos',
          { field: 'price', received: price },
        ),
      );
    }

    return Result.ok(price);
  }

  private static validateStock(stock: unknown): Result<number, DomainError> {
    if (typeof stock !== 'number' || !Number.isFinite(stock)) {
      return Result.fail(
        DomainError.invalidAmount('El stock debe ser un número válido', {
          field: 'stock',
          receivedType: typeof stock,
        }),
      );
    }

    if (!Number.isInteger(stock)) {
      return Result.fail(
        DomainError.invalidAmount('El stock debe ser un número entero', {
          field: 'stock',
        }),
      );
    }

    if (stock < 0) {
      return Result.fail(
        DomainError.invalidAmount('El stock no puede ser negativo', {
          field: 'stock',
          received: stock,
        }),
      );
    }

    if (stock > Product.MAX_STOCK) {
      return Result.fail(
        DomainError.invalidAmount(
          `El stock no puede superar ${Product.MAX_STOCK} unidades`,
          { field: 'stock', max: Product.MAX_STOCK, received: stock },
        ),
      );
    }

    return Result.ok(stock);
  }

  /** Cantidad para incrementar/disminuir stock: entero positivo. */
  private static validateQuantity(
    quantity: unknown,
  ): Result<number, DomainError> {
    if (typeof quantity !== 'number' || !Number.isFinite(quantity)) {
      return Result.fail(
        DomainError.invalidAmount('La cantidad debe ser un número válido', {
          field: 'quantity',
          receivedType: typeof quantity,
        }),
      );
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
      return Result.fail(
        DomainError.invalidAmount(
          'La cantidad debe ser un número entero mayor que 0',
          { field: 'quantity', received: quantity },
        ),
      );
    }

    if (quantity > Product.MAX_STOCK) {
      return Result.fail(
        DomainError.invalidAmount(
          `La cantidad no puede superar ${Product.MAX_STOCK}`,
          { field: 'quantity', max: Product.MAX_STOCK },
        ),
      );
    }

    return Result.ok(quantity);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    categoryId: string;
    name: string;
    price: number;
    stock?: number;
  }): Result<Product, DomainError> {
    const categoryIdResult = Product.validateCategoryId(props.categoryId);
    if (categoryIdResult.isFailure()) {
      return Result.fail(categoryIdResult.getError());
    }

    const nameResult = Product.normalizeName(props.name);
    if (nameResult.isFailure()) {
      return Result.fail(nameResult.getError());
    }

    const priceResult = Product.validatePrice(props.price);
    if (priceResult.isFailure()) {
      return Result.fail(priceResult.getError());
    }

    // `undefined` significa "no enviado" y toma 0. Un `null` explícito es
    // inválido y debe fallar, no convertirse silenciosamente en 0.
    const stockInput = props.stock === undefined ? 0 : props.stock;
    const stockResult = Product.validateStock(stockInput);
    if (stockResult.isFailure()) {
      return Result.fail(stockResult.getError());
    }

    return Result.ok(
      new Product(
        null,
        categoryIdResult.getValue(),
        nameResult.getValue(),
        priceResult.getValue(),
        stockResult.getValue(),
        true,
        null,
        null,
      ),
    );
  }

  /**
   * Reconstruye la entidad desde la base de datos.
   *
   * Es una frontera de confianza: no revalida para no penalizar cada lectura.
   * Si la BD puede contener datos corruptos, replica las validaciones aquí o
   * corrige los datos con una migración antes de confiar en ellos.
   */
  static fromPersistence(props: {
    id: string;
    categoryId: string;
    name: string;
    price: number;
    stock: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): Product {
    return new Product(
      props.id,
      props.categoryId,
      props.name,
      props.price,
      props.stock,
      props.isActive,
      props.createdAt,
      props.updatedAt,
    );
  }

  // ==========================================================================
  // Mutaciones (inmutables)
  // ==========================================================================

  changeName(name: string): Result<Product, DomainError> {
    const result = Product.normalizeName(name);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ name: result.getValue(), updatedAt: new Date() }),
    );
  }

  changePrice(price: number): Result<Product, DomainError> {
    const result = Product.validatePrice(price);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ price: result.getValue(), updatedAt: new Date() }),
    );
  }

  changeCategory(categoryId: string): Result<Product, DomainError> {
    const result = Product.validateCategoryId(categoryId);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ categoryId: result.getValue(), updatedAt: new Date() }),
    );
  }

  /** Entrada de inventario (compra, devolución, ajuste positivo). */
  increaseStock(quantity: number): Result<Product, DomainError> {
    const quantityResult = Product.validateQuantity(quantity);
    if (quantityResult.isFailure()) {
      return Result.fail(quantityResult.getError());
    }

    const nextStock = this._stock + quantityResult.getValue();

    if (nextStock > Product.MAX_STOCK) {
      return Result.fail(
        DomainError.invalidAmount(
          `El stock resultante no puede superar ${Product.MAX_STOCK} unidades`,
          {
            field: 'stock',
            max: Product.MAX_STOCK,
            current: this._stock,
            requested: quantityResult.getValue(),
          },
        ),
      );
    }

    return Result.ok(
      this.copyWith({ stock: nextStock, updatedAt: new Date() }),
    );
  }

  /** Salida de inventario (venta). Falla si no hay unidades suficientes. */
  decreaseStock(quantity: number): Result<Product, DomainError> {
    const quantityResult = Product.validateQuantity(quantity);
    if (quantityResult.isFailure()) {
      return Result.fail(quantityResult.getError());
    }

    if (quantityResult.getValue() > this._stock) {
      return Result.fail(
        DomainError.invalidState('Stock insuficiente para el producto', {
          field: 'stock',
          available: this._stock,
          requested: quantityResult.getValue(),
        }),
      );
    }

    return Result.ok(
      this.copyWith({
        stock: this._stock - quantityResult.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  /**
   * Ajuste por conteo físico: fija el stock en un objetivo absoluto.
   *
   * No persiste por sí solo. El caso de uso de ajuste lo usa para validar el
   * objetivo y calcular el delta que se aplica de forma atómica al stock.
   */
  changeStock(targetStock: number): Result<Product, DomainError> {
    const stockResult = Product.validateStock(targetStock);
    if (stockResult.isFailure()) {
      return Result.fail(stockResult.getError());
    }

    return Result.ok(
      this.copyWith({
        stock: stockResult.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  deactivate(): Result<Product, DomainError> {
    if (!this._isActive) {
      return Result.fail(
        DomainError.alreadyInactive('El producto ya está desactivado'),
      );
    }

    return Result.ok(this.copyWith({ isActive: false, updatedAt: new Date() }));
  }

  activate(): Result<Product, DomainError> {
    if (this._isActive) {
      return Result.fail(
        DomainError.alreadyActive('El producto ya está activado'),
      );
    }

    return Result.ok(this.copyWith({ isActive: true, updatedAt: new Date() }));
  }

  // ==========================================================================
  // Consultas de estado
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  isOutOfStock(): boolean {
    return this._stock === 0;
  }

  /** `false` también para cantidades inválidas: el llamador no debe vender. */
  hasStock(quantity: number): boolean {
    return (
      typeof quantity === 'number' &&
      Number.isInteger(quantity) &&
      quantity > 0 &&
      this._stock >= quantity
    );
  }

  /** Igualdad por identidad de entidad persistida. */
  equals(other: Product | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Copia inmutable
  // ==========================================================================

  /**
   * Se usa `!== undefined` en lugar de `??` para no perder valores falsy
   * (`false`, `0`) y para que un `undefined` explícito no borre un campo.
   */
  private copyWith(
    props: Partial<{
      id: string;
      categoryId: string;
      name: string;
      price: number;
      stock: number;
      isActive: boolean;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): Product {
    return new Product(
      props.id !== undefined ? props.id : this._id,
      props.categoryId !== undefined ? props.categoryId : this._categoryId,
      props.name !== undefined ? props.name : this._name,
      props.price !== undefined ? props.price : this._price,
      props.stock !== undefined ? props.stock : this._stock,
      props.isActive !== undefined ? props.isActive : this._isActive,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
    );
  }

  // ==========================================================================
  // Getters (solo lectura)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get categoryId(): string {
    return this._categoryId;
  }

  get name(): string {
    return this._name;
  }

  get price(): number {
    return this._price;
  }

  get stock(): number {
    return this._stock;
  }

  get isActive(): boolean {
    return this._isActive;
  }

  get createdAt(): Date | null {
    return this._createdAt;
  }

  get updatedAt(): Date | null {
    return this._updatedAt;
  }
}
