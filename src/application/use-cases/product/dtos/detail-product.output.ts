export interface DetailProductOutput {
  id: string;
  name: string;
  category: {
    id: string;
    name: string;
  };
  price: number;
  stock: number;
  isActive: boolean;
}
