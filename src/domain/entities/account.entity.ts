import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';

export class Account {
  private constructor(
    private readonly _id: string | null,
    private readonly _memberId: string,
    private readonly _pendingBalance: number | null,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  static create(props: { memberId: string }): Result<Account, DomainError> {
    if (!props.memberId) {
      return Result.fail(new DomainError('El miembro es requerido'));
    }

    return Result.ok(new Account(null, props.memberId, null, null, null));
  }

  static fromPersistence(props: {
    id: string;
    memberId: string;
    pendingBalance: number;
    createdAt: Date;
    updatedAt: Date;
  }): Account {
    return new Account(
      props.id,
      props.memberId,
      props.pendingBalance,
      props.createdAt,
      props.updatedAt,
    );
  }

  isPersisted(): boolean {
    return this._id !== null;
  }

  get id(): string | null {
    return this._id;
  }

  get memberId(): string {
    return this._memberId;
  }

  get pendingBalance(): number | null {
    return this._pendingBalance;
  }

  get createdAt(): Date | null {
    return this._createdAt;
  }

  get updatedAt(): Date | null {
    return this._updatedAt;
  }
}
