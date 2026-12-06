export interface CreateProductInput {
  categoryId: string;
  name: string;
  price: number;
  /** Stock inicial; por defecto 0. Si es > 0 genera un movimiento IN. */
  stock?: number;
}
