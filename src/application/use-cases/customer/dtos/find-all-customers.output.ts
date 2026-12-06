export interface FindAllCustomersOutput {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: boolean;
}
