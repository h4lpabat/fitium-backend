import { DocumentTypeEnum } from 'src/domain/enums/document-type.enum';

export interface UpdateCustomerInput {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  email?: string | null;
  birthDate?: Date;
}
